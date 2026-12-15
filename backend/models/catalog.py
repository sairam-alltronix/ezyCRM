"""Product catalog and brand models."""

import uuid
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator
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


class ProductInput(BaseModel):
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

    @field_validator("model_no", "part_no", "description", "unit")
    @classmethod
    def trim_required(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("hsn")
    @classmethod
    def trim_hsn(cls, value: str) -> str:
        return value.strip()


class Product(ProductInput):
    id: str = Field(default_factory=_id)
    brand_name: str
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class OkResult(BaseModel):
    ok: bool
