"""Customer master records used to prefill quotes and project details."""

import uuid
from datetime import datetime, timezone

from pydantic import BaseModel, Field


class CustomerInput(BaseModel):
    company: str = Field(min_length=1, max_length=200)
    segment: str = Field(default="", max_length=120)
    division_department: str = Field(default="", max_length=160)
    contact_name: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=254, pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str = Field(default="", max_length=60)
    gstin: str = Field(default="", max_length=30)
    billing_address: str = Field(default="", max_length=2000)
    notes: str = Field(default="", max_length=2000)


class Customer(CustomerInput):
    customer_number: str = ""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    created_by_id: str | None = None
    created_by_name: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CustomerResult(BaseModel):
    ok: bool
