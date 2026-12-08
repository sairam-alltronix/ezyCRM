"""Authenticated brand list and product master endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.crud import audit_created, audit_updated, record_audit, scoped_query, stamp_owner
from models.catalog import Brand, BrandInput, OkResult, Product, ProductInput, normalized

router = APIRouter(tags=["product catalog"])


@router.post("/products/next-bom-part-number")
async def next_bom_part_number():
    """Reserve a globally unique Alltronix BOM part number."""
    counter = await db.counters.find_one_and_update(
        {"_id": "alltronix_bom_part_number"},
        {"$inc": {"value": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    sequence = int(counter["value"])
    return {"part_number": f"ALT-{(sequence - 1) // 999 + 1:03d}-{(sequence - 1) % 999 + 1:03d}"}


@router.get("/brands", response_model=list[Brand])
async def list_brands():
    docs = await db.brands.find(scoped_query(), {"_id": 0}).sort("name", 1).to_list(5000)
    return [Brand(**doc) for doc in docs]


@router.post("/brands", response_model=Brand, status_code=201)
async def create_brand(body: BrandInput):
    brand = Brand(**body.model_dump())
    doc = stamp_owner({**brand.model_dump(), "name_key": normalized(brand.name)})
    try:
        await db.brands.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A brand with this name already exists") from exc
    await audit_created("brands", doc)
    return brand


@router.put("/brands/{brand_id}", response_model=Brand)
async def update_brand(brand_id: str, body: BrandInput):
    doc = await db.brands.find_one(scoped_query({"id": brand_id}), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Brand not found")
    updated = Brand(id=brand_id, created_at=doc["created_at"], **body.model_dump())
    try:
        await db.brands.update_one(scoped_query({"id": brand_id}), {"$set": {**updated.model_dump(), "name_key": normalized(updated.name)}})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A brand with this name already exists") from exc
    await db.products.update_many(scoped_query({"brand_id": brand_id}), {"$set": {"brand_name": updated.name}})
    await audit_updated("brands", doc, {**updated.model_dump(), "owner_id": doc.get("owner_id")})
    return updated


@router.delete("/brands/{brand_id}", response_model=OkResult)
async def delete_brand(brand_id: str):
    before = await db.brands.find_one(scoped_query({"id": brand_id}), {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Brand not found")
    if await db.products.count_documents(scoped_query({"brand_id": brand_id})):
        raise HTTPException(status_code=409, detail="Move or delete this brand's products before deleting the brand")
    await db.brands.delete_one(scoped_query({"id": brand_id}))
    await record_audit("deleted", "brands", brand_id, before.get("name", brand_id), before=before, owner_id=before.get("owner_id"))
    return OkResult(ok=True)


@router.get("/products", response_model=list[Product])
async def list_products():
    docs = await db.products.find(scoped_query(), {"_id": 0}).sort([("brand_name", 1), ("part_no", 1)]).to_list(10000)
    return [Product(**doc) for doc in docs]


@router.post("/products", response_model=Product, status_code=201)
async def create_product(body: ProductInput):
    brand = await db.brands.find_one(scoped_query({"id": body.brand_id}), {"_id": 0})
    if not brand:
        raise HTTPException(status_code=422, detail="Select a valid brand")
    now = datetime.now(timezone.utc)
    product = Product(**body.model_dump(), brand_name=brand["name"], created_at=now, updated_at=now)
    doc = stamp_owner({**product.model_dump(), "part_no_key": normalized(product.part_no)})
    try:
        await db.products.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A product with this part number already exists") from exc
    await audit_created("products", doc)
    return product


@router.put("/products/{product_id}", response_model=Product)
async def update_product(product_id: str, body: ProductInput):
    current = await db.products.find_one(scoped_query({"id": product_id}), {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Product not found")
    brand = await db.brands.find_one(scoped_query({"id": body.brand_id}), {"_id": 0})
    if not brand:
        raise HTTPException(status_code=422, detail="Select a valid brand")
    product = Product(**body.model_dump(), id=product_id, brand_name=brand["name"],
                      created_at=current["created_at"], updated_at=datetime.now(timezone.utc))
    try:
        await db.products.update_one(scoped_query({"id": product_id}), {"$set": {**product.model_dump(), "part_no_key": normalized(product.part_no)}})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A product with this part number already exists") from exc
    await audit_updated("products", current, {**product.model_dump(), "owner_id": current.get("owner_id")})
    return product


@router.delete("/products/{product_id}", response_model=OkResult)
async def delete_product(product_id: str):
    product = await db.products.find_one(scoped_query({"id": product_id}), {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if await db.quotes.count_documents(scoped_query({"items.product_id": product_id})):
        raise HTTPException(status_code=409, detail="This product is used by a quote and cannot be deleted")
    await db.products.delete_one(scoped_query({"id": product_id}))
    await record_audit("deleted", "products", product_id, f"{product.get('part_no')} · {product.get('model_no')}", before=product, owner_id=product.get("owner_id"))
    return OkResult(ok=True)
