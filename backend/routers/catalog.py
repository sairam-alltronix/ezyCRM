"""Authenticated brand list and product master endpoints."""

from datetime import datetime, timezone
import re

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.crud import audit_created, audit_updated, record_audit, stamp_owner
from models.catalog import Brand, BrandInput, OkResult, Product, ProductCategory, ProductCategoryInput, ProductInput, Vendor, VendorInput, normalized

router = APIRouter(tags=["product catalog"])


@router.get("/product-categories", response_model=list[ProductCategory])
async def list_product_categories():
    docs = await db.product_categories.find({}, {"_id": 0}).sort("name", 1).to_list(1000)
    return [ProductCategory(**doc) for doc in docs]


@router.post("/product-categories", response_model=ProductCategory, status_code=201)
async def create_product_category(body: ProductCategoryInput):
    name = body.name.strip()
    key = normalized(name)
    if await db.product_categories.find_one({"name_key": key}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="That product category already exists")
    category = ProductCategory(name=name)
    try:
        await db.product_categories.insert_one({**category.model_dump(), "name_key": key})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="That product category already exists") from exc
    await audit_created("product_categories", category.model_dump())
    return category


@router.get("/vendors", response_model=list[Vendor])
async def list_vendors():
    docs = await db.vendors.find({}, {"_id": 0}).sort("name", 1).to_list(5000)
    return [Vendor(**doc) for doc in docs]


@router.post("/vendors", response_model=Vendor, status_code=201)
async def create_vendor(body: VendorInput):
    short_name = body.short_name.upper()
    if await db.vendors.find_one({"$or": [{"name_key": normalized(body.name)}, {"short_name_key": normalized(short_name)}]}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="Vendor name and short name must be unique")
    vendor = Vendor(name=body.name, short_name=short_name)
    try:
        await db.vendors.insert_one({**vendor.model_dump(), "name_key": normalized(vendor.name), "short_name_key": normalized(vendor.short_name)})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="Vendor name and short name must be unique") from exc
    await audit_created("vendors", vendor.model_dump())
    return vendor


async def _next_internal_part_number(vendor_short_name: str, category: str, model_no: str) -> str:
    def slug(value: str, limit: int) -> str:
        return re.sub(r"-+", "-", re.sub(r"[^A-Za-z0-9]+", "-", value.upper())).strip("-")[:limit].rstrip("-")

    base = "-".join(part for part in ("ATX", slug(vendor_short_name, 16), slug(category, 24), slug(model_no, 64)) if part)
    counter = await db.counters.find_one_and_update(
        {"_id": f"internal_pn:{normalized(base)}"}, {"$inc": {"value": 1}}, upsert=True, return_document=ReturnDocument.AFTER,
    )
    sequence = int(counter["value"])
    candidate = base if sequence == 1 else f"{base}-{sequence:02d}"
    while await db.products.find_one({"part_no_key": normalized(candidate)}, {"_id": 0, "id": 1}):
        sequence += 1
        candidate = f"{base}-{sequence:02d}"
    return candidate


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
    values = body.model_dump()
    if body.is_internal_accessory:
        vendor = await db.vendors.find_one({"id": body.vendor_id}, {"_id": 0})
        if not vendor:
            raise HTTPException(status_code=422, detail="Select a saved vendor")
        values.update(vendor_name=vendor["name"], vendor_short_name=vendor["short_name"], cost_price=body.vendor_price)
        values["part_no"] = await _next_internal_part_number(vendor["short_name"], body.category, body.model_no)
    if await db.products.find_one({"part_no_key": normalized(values["part_no"])}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="A product with this part number already exists in the shared catalog")
    if body.replacement_product_id and not await db.products.find_one({"id": body.replacement_product_id}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=422, detail="Select a valid replacement product")
    now = datetime.now(timezone.utc)
    product = Product(**values, brand_name=brand["name"], created_at=now, updated_at=now)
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
    values = body.model_dump()
    if body.is_internal_accessory:
        vendor = await db.vendors.find_one({"id": body.vendor_id}, {"_id": 0})
        if not vendor:
            raise HTTPException(status_code=422, detail="Select a saved vendor")
        values.update(vendor_name=vendor["name"], vendor_short_name=vendor["short_name"], cost_price=body.vendor_price)
        same_identity = current.get("is_internal_accessory") and current.get("vendor_id") == body.vendor_id and current.get("category") == body.category and current.get("model_no") == body.model_no
        values["part_no"] = current["part_no"] if same_identity else await _next_internal_part_number(vendor["short_name"], body.category, body.model_no)
    else:
        values.update(vendor_name="", vendor_short_name="", vendor_id=None, vendor_part_no="", vendor_lead_time="", vendor_price=0, category="", moq=None, quote_validity="")
    duplicate = await db.products.find_one({"part_no_key": normalized(values["part_no"]), "id": {"$ne": product_id}}, {"_id": 0, "id": 1})
    if duplicate:
        raise HTTPException(status_code=409, detail="A product with this part number already exists in the shared catalog")
    brand = await db.brands.find_one({"id": body.brand_id}, {"_id": 0})
    if not brand:
        raise HTTPException(status_code=422, detail="Select a valid brand")
    product = Product(**values, id=product_id, brand_name=brand["name"],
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
