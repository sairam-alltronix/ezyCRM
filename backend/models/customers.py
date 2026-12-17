"""Customer master records used to prefill quotes and project details."""

import uuid
from datetime import datetime, timezone

from pydantic import BaseModel, Field, field_validator


class CompanyInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Company name cannot be blank")
        return value


class Company(CompanyInput):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    company_number: str = ""
    customer_count: int = 0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CustomerInput(BaseModel):
    company: str = Field(min_length=1, max_length=200)
    company_id: str | None = None
    branch_location: str = Field(default="", max_length=160)
    segment: str = Field(default="", max_length=120)
    division_department: str = Field(default="", max_length=160)
    contact_name: str = Field(default="", max_length=160)
    job_title: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=254, pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str = Field(default="", max_length=60)
    gstin: str = Field(default="", max_length=30)
    billing_address: str = Field(default="", max_length=2000)
    notes: str = Field(default="", max_length=2000)


class Customer(CustomerInput):
    customer_number: str = ""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    source_lead_id: str | None = None
    created_by_id: str | None = None
    created_by_name: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CustomerResult(BaseModel):
    ok: bool
