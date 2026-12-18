"""Product catalog and brand models."""

import uuid
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator
from models.crm import BOMComponent


def _id() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


def normalized(value: str) -> str:
    return " ".join(value.strip().casefold().split())


class BrandInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    product_manager_id: str | None = None

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Brand name cannot be blank")
        return value


class Brand(BrandInput):
    id: str = Field(default_factory=_id)
    product_manager_name: str = ""
    created_at: datetime = Field(default_factory=_now)


class VendorInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    short_name: str = Field(min_length=2, max_length=16, pattern=r"^[A-Za-z0-9]+$")

    @field_validator("name", "short_name")
    @classmethod
    def trim_vendor_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Vendor name and short name are required")
        return value


class Vendor(VendorInput):
    id: str = Field(default_factory=_id)
    created_at: datetime = Field(default_factory=_now)


class ProductCategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def trim_category_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Product category cannot be blank")
        return value


class ProductCategory(ProductCategoryInput):
    id: str = Field(default_factory=_id)
    created_at: datetime = Field(default_factory=_now)


class ProductInput(BaseModel):
    is_internal_accessory: bool = False
    category: str = Field(default="", max_length=80)
    brand_id: str = Field(min_length=1)
    model_no: str = Field(min_length=1, max_length=120)
    part_no: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=2000)
    hsn: str = Field(default="", max_length=30)
    unit: str = Field(default="Nos", min_length=1, max_length=40)
    cost_currency: Literal["INR", "USD", "EUR"] = "INR"
    cost_price: float = Field(default=0, ge=0)
    bom_components: list[BOMComponent] = Field(default_factory=list)
    lifecycle_status: Literal["active", "eol_announced", "discontinued"] = "active"
    lifecycle_note: str = Field(default="", max_length=1000)
    eol_date: str = Field(default="", max_length=10)
    replacement_product_id: str | None = None
    vendor_name: str = Field(default="", max_length=200)
    vendor_id: str | None = None
    vendor_short_name: str = Field(default="", max_length=16)
    vendor_price: float = Field(default=0, ge=0)
    vendor_lead_time: str = Field(default="", max_length=120)
    vendor_part_no: str = Field(default="", max_length=120)
    moq: float | None = Field(default=None, gt=0)
    quote_validity: str = Field(default="", max_length=10)

    @field_validator("model_no", "part_no", "description", "unit")
    @classmethod
    def trim_required(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("category")
    @classmethod
    def trim_category(cls, value: str) -> str:
        return value.strip()

    @field_validator("hsn")
    @classmethod
    def trim_hsn(cls, value: str) -> str:
        return value.strip()

    @field_validator("vendor_name", "vendor_part_no", "vendor_lead_time", "quote_validity")
    @classmethod
    def trim_vendor_details(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def validate_internal_accessory(self):
        if self.is_internal_accessory:
            if not self.vendor_id:
                raise ValueError("Select a vendor for an internal PN accessory")
            if not self.category.strip():
                raise ValueError("Product category is required for an internal PN accessory")
            if not self.vendor_part_no:
                raise ValueError("Vendor part number is required for an internal PN accessory")
            if self.vendor_price <= 0:
                raise ValueError("Enter a vendor price greater than zero")
            self.cost_price = self.vendor_price
        return self


class Product(ProductInput):
    id: str = Field(default_factory=_id)
    brand_name: str
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class OkResult(BaseModel):
    ok: bool
