"""Authenticated brand list and product master endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.crud import audit_created, audit_updated, record_audit, stamp_owner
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
    # Brands and products form one company-wide catalog shared by every CRM user.
    docs = await db.brands.find({}, {"_id": 0}).sort("name", 1).to_list(5000)
    manager_ids = {doc.get("product_manager_id") for doc in docs if doc.get("product_manager_id")}
    managers = await db.users.find({"id": {"$in": list(manager_ids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(5000) if manager_ids else []
    manager_names = {manager["id"]: manager.get("name", "") for manager in managers}
    for doc in docs:
        doc["product_manager_name"] = manager_names.get(doc.get("product_manager_id"), doc.get("product_manager_name", ""))
    return [Brand(**doc) for doc in docs]


@router.post("/brands", response_model=Brand, status_code=201)
async def create_brand(body: BrandInput):
    if await db.brands.find_one({"name_key": normalized(body.name)}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="A brand with this name already exists in the shared catalog")
    product_manager = await _product_manager(body.product_manager_id)
    brand = Brand(**body.model_dump(), product_manager_name=product_manager.get("name", "") if product_manager else "")
    doc = stamp_owner({**brand.model_dump(), "name_key": normalized(brand.name)})
    try:
        await db.brands.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A brand with this name already exists") from exc
    await audit_created("brands", doc)
    return brand


@router.put("/brands/{brand_id}", response_model=Brand)
async def update_brand(brand_id: str, body: BrandInput):
    doc = await db.brands.find_one({"id": brand_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Brand not found")
    duplicate = await db.brands.find_one({"name_key": normalized(body.name), "id": {"$ne": brand_id}}, {"_id": 0, "id": 1})
    if duplicate:
        raise HTTPException(status_code=409, detail="A brand with this name already exists in the shared catalog")
    product_manager = await _product_manager(body.product_manager_id)
    updated = Brand(id=brand_id, created_at=doc["created_at"], product_manager_name=product_manager.get("name", "") if product_manager else "", **body.model_dump())
    try:
        await db.brands.update_one({"id": brand_id}, {"$set": {**updated.model_dump(), "name_key": normalized(updated.name)}})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A brand with this name already exists") from exc
    await db.products.update_many({"brand_id": brand_id}, {"$set": {"brand_name": updated.name}})
    await audit_updated("brands", doc, {**updated.model_dump(), "owner_id": doc.get("owner_id")})
    return updated


async def _product_manager(user_id: str | None) -> dict | None:
    if not user_id:
        return None
    user = await db.users.find_one({"id": user_id, "role": "manager", "manager_type": "product", "is_active": True}, {"_id": 0, "id": 1, "name": 1})
    if not user:
        raise HTTPException(status_code=422, detail="Select an active Product Manager")
    return user


@router.delete("/brands/{brand_id}", response_model=OkResult)
async def delete_brand(brand_id: str):
    before = await db.brands.find_one({"id": brand_id}, {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Brand not found")
    if await db.products.count_documents({"brand_id": brand_id}):
        raise HTTPException(status_code=409, detail="Move or delete this brand's products before deleting the brand")
    from lib.recycle_bin import move_to_recycle_bin
    return OkResult(**await move_to_recycle_bin("brands", brand_id, before=before, label=before.get("name", brand_id)))


@router.get("/products", response_model=list[Product])
async def list_products():
    docs = await db.products.find({}, {"_id": 0}).sort([("brand_name", 1), ("part_no", 1)]).to_list(10000)
    return [Product(**doc) for doc in docs]


@router.post("/products", response_model=Product, status_code=201)
async def create_product(body: ProductInput):
    brand = await db.brands.find_one({"id": body.brand_id}, {"_id": 0})
    if not brand:
        raise HTTPException(status_code=422, detail="Select a valid brand")
    if await db.products.find_one({"part_no_key": normalized(body.part_no)}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="A product with this part number already exists in the shared catalog")
    if body.replacement_product_id and not await db.products.find_one({"id": body.replacement_product_id}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=422, detail="Select a valid replacement product")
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
    current = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Product not found")
    if body.replacement_product_id and (body.replacement_product_id == product_id or not await db.products.find_one({"id": body.replacement_product_id}, {"_id": 0, "id": 1})):
        raise HTTPException(status_code=422, detail="Select a different, valid replacement product")
    duplicate = await db.products.find_one({"part_no_key": normalized(body.part_no), "id": {"$ne": product_id}}, {"_id": 0, "id": 1})
    if duplicate:
        raise HTTPException(status_code=409, detail="A product with this part number already exists in the shared catalog")
    brand = await db.brands.find_one({"id": body.brand_id}, {"_id": 0})
    if not brand:
        raise HTTPException(status_code=422, detail="Select a valid brand")
    product = Product(**body.model_dump(), id=product_id, brand_name=brand["name"],
                      created_at=current["created_at"], updated_at=datetime.now(timezone.utc))
    try:
        await db.products.update_one({"id": product_id}, {"$set": {**product.model_dump(), "part_no_key": normalized(product.part_no)}})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A product with this part number already exists") from exc
    await audit_updated("products", current, {**product.model_dump(), "owner_id": current.get("owner_id")})
    return product


@router.delete("/products/{product_id}", response_model=OkResult)
async def delete_product(product_id: str):
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if await db.quotes.count_documents({"items.product_id": product_id}) or await db.projects.count_documents({"items.product_id": product_id}) or await db.products.count_documents({"replacement_product_id": product_id}):
        raise HTTPException(status_code=409, detail="This shared product is used by a quote, project, or product replacement recommendation and cannot be deleted")
    from lib.recycle_bin import move_to_recycle_bin
    return OkResult(**await move_to_recycle_bin("products", product_id, before=product, label=f"{product.get('part_no')} · {product.get('model_no')}"))
