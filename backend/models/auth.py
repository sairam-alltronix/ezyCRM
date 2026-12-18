"""Authentication and user administration request/response models."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

UserRole = Literal["admin", "staff", "manager", "coordinator"]
ManagerType = Literal["sales", "product"]


def normalize_email(value: str) -> str:
    return value.strip().casefold()


class LoginInput(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)
    recaptcha_token: str | None = Field(default=None, max_length=4096)

    @field_validator("email")
    @classmethod
    def normalize_login_email(cls, value: str) -> str:
        return normalize_email(value)


class WorkspaceLoginInput(LoginInput):
    workspace_id: str | None = Field(default=None, min_length=1, max_length=100)


class SignupRequestInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    recaptcha_token: str | None = Field(default=None, max_length=4096)

    @field_validator("name")
    @classmethod
    def trim_signup_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_signup_email(cls, value: str) -> str:
        return normalize_email(value)


class SignupApproval(BaseModel):
    role: Literal["manager", "coordinator", "staff"]
    manager_id: str | None = None


class PasswordActivation(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    password: str = Field(min_length=12, max_length=72)


class ForgotPasswordInput(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_forgot_email(cls, value: str) -> str:
        return normalize_email(value)


class SetupInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=12, max_length=72)
    recaptcha_token: str | None = Field(default=None, max_length=4096)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_setup_email(cls, value: str) -> str:
        return normalize_email(value)


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    role: UserRole = "staff"
    manager_type: ManagerType = "sales"
    manager_id: str | None = None
    temporary_password: str | None = Field(default=None, min_length=12, max_length=72)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_user_email(cls, value: str) -> str:
        return normalize_email(value)


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    email: EmailStr | None = None
    role: UserRole | None = None
    manager_type: ManagerType | None = None
    manager_id: str | None = None
    is_active: bool | None = None
    daily_focus_popup_enabled: bool | None = None

    @field_validator("name")
    @classmethod
    def trim_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_optional_email(cls, value: str | None) -> str | None:
        return normalize_email(value) if value is not None else None


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=12, max_length=72)


class FirstLoginPasswordChange(BaseModel):
    email: EmailStr
    temporary_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=12, max_length=72)

    @field_validator("email")
    @classmethod
    def normalize_first_login_email(cls, value: str) -> str:
        return normalize_email(value)


class ProfileUpdate(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    email: EmailStr | None = None
    new_password: str | None = Field(default=None, min_length=12, max_length=72)

    @field_validator("name")
    @classmethod
    def trim_profile_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_profile_email(cls, value: str | None) -> str | None:
        return normalize_email(value) if value is not None else None


class PasswordReset(BaseModel):
    password: str = Field(min_length=12, max_length=72)


class UserPublic(BaseModel):
    id: str
    name: str
    email: EmailStr
    role: UserRole
    manager_type: ManagerType = "sales"
    manager_id: str | None = None
    created_by_id: str | None = None
    created_by_name: str | None = None
    is_active: bool
    must_set_password: bool = False
    must_change_password: bool = False
    daily_focus_popup_enabled: bool = True
    tenant_id: str | None = None
    platform_admin: bool = False
    enabled_modules: list[str] = Field(default_factory=list)
    created_at: datetime
    last_login_at: datetime | None = None


class AuthSession(BaseModel):
    setup_required: bool
    user: UserPublic | None = None


class OkResult(BaseModel):
    ok: bool


class SignupRequestPublic(BaseModel):
    id: str
    name: str
    email: EmailStr
    created_at: datetime
