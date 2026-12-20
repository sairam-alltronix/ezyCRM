"""Platform workspace and module entitlement schemas."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

CRM_MODULES = (
    "overview", "analytics", "ai", "leads", "contacts", "projects", "tenders",
    "quotes", "product_master", "customer_pi", "oem_po", "rma", "deliveries",
    "reminders", "reports", "settings", "users", "business_card_scanning",
)
TenantStatus = Literal["active", "trial", "suspended", "cancelled"]
InterestStatus = Literal["new", "contacted", "qualified", "closed"]


class PublicInterestInput(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    company: str = Field(min_length=2, max_length=160)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=40)
    team_size: str | None = Field(default=None, max_length=40)
    modules: list[str] = Field(default_factory=list, max_length=20)
    message: str | None = Field(default=None, max_length=2000)
    website: str = Field(default="", max_length=200)

    @field_validator("name", "company")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_interest_email(cls, value: str) -> str:
        return value.strip().casefold()

    @field_validator("phone", "message", mode="before")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        return value.strip() or None if isinstance(value, str) else value

    @field_validator("modules")
    @classmethod
    def valid_interest_modules(cls, value: list[str]) -> list[str]:
        unknown = sorted(set(value) - set(CRM_MODULES))
        if unknown:
            raise ValueError(f"Unknown CRM modules: {', '.join(unknown)}")
        return list(dict.fromkeys(value))


class PublicInterestStatusUpdate(BaseModel):
    status: InterestStatus


class PublicWebsiteSettingsUpdate(BaseModel):
    website_enquiries_enabled: bool


class TenantCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    plan_name: str = Field(default="Standard", min_length=2, max_length=80)
    status: TenantStatus = "trial"
    modules: list[str] = Field(default_factory=lambda: list(CRM_MODULES))
    admin_name: str = Field(min_length=1, max_length=100)
    admin_email: EmailStr
    temporary_password: str | None = Field(default=None, min_length=12, max_length=72)

    @field_validator("name", "plan_name", "admin_name")
    @classmethod
    def trim_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank")
        return value

    @field_validator("admin_email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().casefold()

    @field_validator("modules")
    @classmethod
    def valid_modules(cls, value: list[str]) -> list[str]:
        unknown = sorted(set(value) - set(CRM_MODULES))
        if unknown:
            raise ValueError(f"Unknown CRM modules: {', '.join(unknown)}")
        return list(dict.fromkeys(value))


class TenantUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    plan_name: str | None = Field(default=None, min_length=2, max_length=80)
    status: TenantStatus | None = None
    modules: list[str] | None = None

    @field_validator("modules")
    @classmethod
    def valid_modules(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return value
        unknown = sorted(set(value) - set(CRM_MODULES))
        if unknown:
            raise ValueError(f"Unknown CRM modules: {', '.join(unknown)}")
        return list(dict.fromkeys(value))


class TenantAdminTransfer(BaseModel):
    user_id: str = Field(min_length=1, max_length=100)


class TenantDeleteConfirmation(BaseModel):
    confirm_name: str = Field(min_length=1, max_length=160)
    backup_token: str = Field(min_length=32, max_length=200)


class TenantPublic(BaseModel):
    id: str
    name: str
    plan_name: str
    status: TenantStatus
    modules: list[str]
    admin_name: str = ""
    admin_email: str = ""
    admin_user_id: str | None = None
    user_count: int = 0
    created_at: datetime
    updated_at: datetime

