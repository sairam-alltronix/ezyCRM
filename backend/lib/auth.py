"""Cookie-backed, revocable CRM sessions and password helpers."""

import hashlib
import ipaddress
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, status
from passlib.context import CryptContext

from lib.db import base_db, db, platform_db

SESSION_HOURS = 12
COOKIE_SECURE = os.environ.get(
    "COOKIE_SECURE", "true" if os.environ.get("APP_ENV", "development").lower() == "production" else "false"
).strip().lower() in {"1", "true", "yes"}
SESSION_COOKIE = "__Host-ezycrm_crm_session_v2" if COOKIE_SECURE else "ezycrm_crm_session_v2"
PLATFORM_SESSION_COOKIE = "__Host-ezycrm_platform_session" if COOKIE_SECURE else "ezycrm_platform_session"
PASSWORDS = CryptContext(schemes=["bcrypt"], deprecated="auto")
DUMMY_PASSWORD_HASH = PASSWORDS.hash("not-a-real-password")


def origin_is_allowed(origin: str, allowed_origins: set[str]) -> bool:
    normalized = origin.rstrip("/")
    if normalized in allowed_origins:
        return True
    if os.environ.get("APP_ENV", "development").strip().lower() == "production":
        return False
    try:
        parsed = urlsplit(normalized)
        address = ipaddress.ip_address(parsed.hostname or "")
        return parsed.scheme == "http" and parsed.port == 5173 and address.version == 4 and address.is_private
    except ValueError:
        return False


def hash_password(password: str) -> str:
    if len(password.encode("utf-8")) > 72:
        raise HTTPException(status_code=422, detail="Password must be at most 72 UTF-8 bytes")
    return PASSWORDS.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if len(password.encode("utf-8")) > 72:
        return False
    return PASSWORDS.verify(password, password_hash or DUMMY_PASSWORD_HASH)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def crm_session_cookie_name(tenant_id: str | None) -> str:
    """Use a separate browser cookie for each tenant on the shared CRM origin."""
    if not tenant_id:
        return SESSION_COOKIE
    suffix = hashlib.sha256(str(tenant_id).encode("utf-8")).hexdigest()[:24]
    prefix = "__Host-ezycrm_crm_session_v2_" if COOKIE_SECURE else "ezycrm_crm_session_v2_"
    return f"{prefix}{suffix}"


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def session_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=SESSION_HOURS)


def as_public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "manager_type": user.get("manager_type", "sales"),
        "manager_id": user.get("manager_id"),
        "created_by_id": user.get("created_by_id"),
        "created_by_name": user.get("created_by_name"),
        "is_active": user["is_active"],
        "must_set_password": bool(user.get("must_set_password", False)),
        "must_change_password": bool(user.get("must_change_password", False)),
        "daily_focus_popup_enabled": bool(user.get("daily_focus_popup_enabled", True)),
        "tenant_id": user.get("tenant_id"),
        "platform_admin": bool(user.get("platform_admin", False)),
        "enabled_modules": user.get("enabled_modules", []),
        "created_at": user["created_at"],
        "last_login_at": user.get("last_login_at"),
    }


async def user_for_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    now = datetime.now(timezone.utc)
    session = await db.sessions.find_one(
        {"token_hash": token_hash(token), "expires_at": {"$gt": now}}, {"_id": 0}
    )
    if not session:
        return None
    user = await db.users.find_one({"id": session["user_id"], "is_active": True}, {"_id": 0})
    return user


async def optional_user(request: Request) -> dict[str, Any] | None:
    workspace_id = request.query_params.get("workspace")
    if not workspace_id:
        return await user_for_token(request.cookies.get(SESSION_COOKIE))

    scoped_user = await user_for_token(request.cookies.get(crm_session_cookie_name(workspace_id)))
    if scoped_user and scoped_user.get("tenant_id") == workspace_id:
        return scoped_user

    # Allow an existing pre-tenant-cookie session to keep working only when it
    # belongs to the workspace explicitly requested by this URL.
    legacy_user = await user_for_token(request.cookies.get(SESSION_COOKIE))
    if legacy_user and legacy_user.get("tenant_id") == workspace_id:
        return legacy_user
    return None


async def current_user(request: Request) -> dict[str, Any]:
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        ensure_request_origin(request)
    user = await optional_user(request)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to continue",
            headers={"WWW-Authenticate": "Cookie"},
        )
    return user


async def current_platform_admin(request: Request) -> dict[str, Any]:
    """Authenticate the platform console with its separate, non-workspace cookie."""
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        ensure_request_origin(request)
    token = request.cookies.get(PLATFORM_SESSION_COOKIE)
    if token:
        session = await platform_db.platform_sessions.find_one(
            {"token_hash": token_hash(token), "expires_at": {"$gt": datetime.now(timezone.utc)}},
            {"_id": 0},
        )
        user = await platform_db.platform_admins.find_one(
            {"id": session["user_id"], "is_active": True}, {"_id": 0}
        ) if session else None
        if user:
            return user
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Sign in to the platform console to continue",
        headers={"WWW-Authenticate": "Cookie"},
    )


def ensure_request_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    allowed_origins = {
        value.strip().rstrip("/")
        for value in os.environ.get("CORS_ORIGINS", "").split(",")
        if value.strip()
    }
    if origin and not origin_is_allowed(origin, allowed_origins):
        raise HTTPException(status_code=403, detail="Request origin is not allowed")


async def admin_user(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Director access required")
    return user


async def director_or_manager(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if user.get("role") not in {"admin", "manager"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Director or manager access required")
    return user


def record_owner_id(user: dict[str, Any]) -> str:
    """Coordinators create records in their manager's private workspace."""
    return user.get("manager_id") if user.get("role") == "coordinator" else user["id"]


def owner_filter(user: dict[str, Any]) -> dict[str, Any]:
    """Legacy records without owner_id are the Director's records."""
    if user.get("role") == "admin":
        return {}
    owner_id = record_owner_id(user)
    return {"owner_id": owner_id}
