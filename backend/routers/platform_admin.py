"""Cross-customer workspace administration for the SaaS operator."""

import hashlib
import hmac
import json
import os
import re
import secrets
import tempfile
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from bson import json_util
from pymongo.errors import DuplicateKeyError
from starlette.background import BackgroundTask

from lib.auth import (
    COOKIE_SECURE, PLATFORM_SESSION_COOKIE, SESSION_HOURS, as_public_user,
    current_platform_admin, ensure_request_origin, hash_password,
    new_session_token, session_expiry, token_hash, verify_password,
)
from lib.db import base_db, client, ensure_indexes, platform_db, tenant_database_name
from lib.tenancy import provision_tenant
from models.auth import AuthSession, LoginInput, OkResult, PasswordChange, PasswordReset, ProfileUpdate, UserPublic
from models.tenancy import (
    CRM_MODULES, PublicInterestInput, PublicInterestStatusUpdate, PublicWebsiteSettingsUpdate, TenantAdminTransfer,
    TenantCreate, TenantDeleteConfirmation, TenantUpdate,
)
from routers.auth import _check_login_rate, _new_user, _send_activation_email, _verify_recaptcha

router = APIRouter(prefix="/platform", tags=["platform administration"])


def _require_platform_admin(user: dict) -> None:
    if not user.get("platform_admin"):
        raise HTTPException(status_code=403, detail="Platform administrator access required")


def _set_platform_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        PLATFORM_SESSION_COOKIE, token, max_age=SESSION_HOURS * 60 * 60,
        httponly=True, secure=COOKIE_SECURE, samesite="strict", path="/",
    )


def _clear_platform_cookie(response: Response) -> None:
    response.delete_cookie(PLATFORM_SESSION_COOKIE, httponly=True, secure=COOKIE_SECURE, samesite="strict", path="/")


@router.get("/auth/session", response_model=AuthSession)
async def platform_session(request: Request):
    token = request.cookies.get(PLATFORM_SESSION_COOKIE)
    session = await platform_db.platform_sessions.find_one(
        {"token_hash": token_hash(token), "expires_at": {"$gt": datetime.now(timezone.utc)}}, {"_id": 0}
    ) if token else None
    user = await platform_db.platform_admins.find_one(
        {"id": session["user_id"], "is_active": True}, {"_id": 0}
    ) if session else None
    return AuthSession(setup_required=False, user=UserPublic(**as_public_user(user)) if user else None)


@router.post("/auth/login", response_model=UserPublic)
async def platform_login(body: LoginInput, request: Request, response: Response):
    ensure_request_origin(request)
    await _check_login_rate(request, f"platform:{body.email}")
    await _verify_recaptcha(body.recaptcha_token, request)
    user = await platform_db.platform_admins.find_one({"email": body.email}, {"_id": 0})
    if not user or not user.get("is_active") or not verify_password(body.password, user.get("password_hash")):
        raise HTTPException(status_code=401, detail="Platform admin email or password is incorrect")
    now = datetime.now(timezone.utc)
    await platform_db.platform_admins.update_one({"id": user["id"]}, {"$set": {"last_login_at": now}})
    user["last_login_at"] = now
    token = new_session_token()
    await platform_db.platform_sessions.insert_one({
        "token_hash": token_hash(token), "user_id": user["id"],
        "created_at": now, "expires_at": session_expiry(),
    })
    _set_platform_cookie(response, token)
    return UserPublic(**as_public_user(user))


@router.post("/auth/logout", response_model=OkResult)
async def platform_logout(request: Request, response: Response):
    ensure_request_origin(request)
    token = request.cookies.get(PLATFORM_SESSION_COOKIE)
    if token:
        await platform_db.platform_sessions.delete_one({"token_hash": token_hash(token)})
    _clear_platform_cookie(response)
    return OkResult(ok=True)


@router.post("/auth/password", response_model=OkResult)
async def platform_change_password(body: PasswordChange, response: Response, user: dict = Depends(current_platform_admin)):
    current = await platform_db.platform_admins.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1})
    if not current or not verify_password(body.current_password, current.get("password_hash")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    await platform_db.platform_admins.update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": hash_password(body.new_password), "must_change_password": False}},
    )
    await platform_db.platform_sessions.delete_many({"user_id": user["id"]})
    _clear_platform_cookie(response)
    return OkResult(ok=True)


@router.patch("/auth/profile", response_model=UserPublic)
async def update_platform_profile(body: ProfileUpdate, request: Request, user: dict = Depends(current_platform_admin)):
    updates = body.model_dump(exclude_unset=True, exclude={"current_password"})
    current = await platform_db.platform_admins.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1, "name": 1, "email": 1})
    if not current or not verify_password(body.current_password, current.get("password_hash")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    new_password = updates.pop("new_password", None)
    if new_password:
        updates["password_hash"] = hash_password(new_password)
        updates["must_change_password"] = False
    if updates.get("email") == current.get("email"):
        updates.pop("email")
    if updates.get("name") == current.get("name"):
        updates.pop("name")
    if not updates:
        raise HTTPException(status_code=422, detail="Update your name, email, or password")
    try:
        await platform_db.platform_admins.update_one({"id": user["id"]}, {"$set": updates})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A Platform Admin account already uses this email") from exc
    if new_password:
        token = request.cookies.get(PLATFORM_SESSION_COOKIE)
        keep_hash = token_hash(token) if token else ""
        await platform_db.platform_sessions.delete_many({"user_id": user["id"], "token_hash": {"$ne": keep_hash}})
    updated = await platform_db.platform_admins.find_one({"id": user["id"]}, {"_id": 0})
    return UserPublic(**as_public_user(updated))


async def _public_tenant(tenant: dict) -> dict:
    users = base_db.users
    admin_query = {"tenant_id": tenant["id"], "role": "admin", "is_active": True}
    admin = await users.find_one({**admin_query, "id": tenant.get("admin_user_id")}, {"_id": 0, "id": 1, "name": 1, "email": 1}) if tenant.get("admin_user_id") else None
    if not admin:
        admin = await users.find_one(admin_query, {"_id": 0, "id": 1, "name": 1, "email": 1}, sort=[("created_at", 1)])
    return {
        "id": tenant["id"], "name": tenant["name"], "plan_name": tenant.get("plan_name", "Standard"),
        "status": tenant.get("status", "active"), "modules": tenant.get("modules", list(CRM_MODULES)),
        "admin_name": admin.get("name", "") if admin else "", "admin_email": admin.get("email", "") if admin else "",
        "admin_user_id": admin.get("id") if admin else None,
        "user_count": await users.count_documents({"tenant_id": tenant["id"]}),
        "created_at": tenant["created_at"], "updated_at": tenant.get("updated_at", tenant["created_at"]),
    }


@router.get("/module-catalog")
async def module_catalog(user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    titles = {
        "overview": "Overview", "analytics": "Business & Project Analytics", "ai": "AI Intelligence",
        "leads": "Leads", "contacts": "Contacts", "projects": "Projects", "tenders": "Bid / Tenders",
        "quotes": "Quotes", "product_master": "Product Master", "customer_pi": "Customer PI & Sales Orders",
        "oem_po": "OEM Purchase Orders", "rma": "RMA", "deliveries": "Deliveries", "reminders": "Reminders",
        "reports": "Reports", "settings": "Settings", "users": "User Management",
        "business_card_scanning": "Business Card Scanning",
    }
    return [{"id": module, "name": titles[module]} for module in CRM_MODULES]


@router.get("/tenants/{tenant_id}/manifest", include_in_schema=False)
async def tenant_app_manifest(tenant_id: str):
    """Return a tenant-specific install manifest so an installed Edge app opens its workspace."""
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0, "id": 1, "name": 1, "status": 1})
    if not tenant or tenant.get("status") in {"suspended", "cancelled"}:
        raise HTTPException(status_code=404, detail="Active company workspace not found")
    launch_url = f"/?{urlencode({'workspace': tenant_id})}"
    company_name = tenant.get("name", "EzyCRM")
    return JSONResponse({
        "id": launch_url,
        "name": f"{company_name} | EzyCRM",
        "short_name": company_name[:24],
        "description": f"{company_name} company workspace",
        "start_url": launch_url,
        "scope": "/",
        "display": "standalone",
        "background_color": "#f8fafc",
        "theme_color": "#ed1c2e",
        "icons": [{"src": "/favicon.svg?v=2", "sizes": "any", "type": "image/svg+xml", "purpose": "any"}],
    }, media_type="application/manifest+json", headers={"Cache-Control": "no-store"})


@router.get("/public-settings")
async def get_public_website_settings():
    settings = await platform_db.platform_settings.find_one({"_id": "public_website"}, {"_id": 0})
    return {"website_enquiries_enabled": settings.get("website_enquiries_enabled", True) if settings else True}


@router.patch("/settings/website-enquiries")
async def update_website_enquiries(body: PublicWebsiteSettingsUpdate, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    await platform_db.platform_settings.update_one(
        {"_id": "public_website"},
        {"$set": {
            "website_enquiries_enabled": body.website_enquiries_enabled,
            "updated_at": datetime.now(timezone.utc),
            "updated_by_id": user["id"],
        }},
        upsert=True,
    )
    return {"website_enquiries_enabled": body.website_enquiries_enabled}


@router.post("/public-interest", status_code=201)
async def create_public_interest(body: PublicInterestInput, request: Request):
    """Collect a public EzyCRM enquiry without creating a CRM workspace yet."""
    ensure_request_origin(request)
    settings = await platform_db.platform_settings.find_one({"_id": "public_website"}, {"_id": 0, "website_enquiries_enabled": 1})
    if settings and settings.get("website_enquiries_enabled") is False:
        raise HTTPException(status_code=403, detail="Website enquiries are currently disabled")
    await _check_login_rate(request, str(body.email))
    # Hidden honeypot: accept silently, but discard submissions from simple bots.
    if body.website:
        return {"ok": True}
    inquiry = {
        "id": str(uuid.uuid4()),
        "name": body.name,
        "company": body.company,
        "email": str(body.email),
        "phone": body.phone,
        "team_size": body.team_size,
        "modules": body.modules,
        "message": body.message,
        "status": "new",
        "source": "public_website",
        "created_at": datetime.now(timezone.utc),
    }
    await platform_db.sales_inquiries.insert_one(inquiry)
    return {"ok": True}


@router.get("/inquiries")
async def list_public_inquiries(user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    return await platform_db.sales_inquiries.find({}, {"_id": 0}).sort("created_at", -1).to_list(5000)


@router.patch("/inquiries/{inquiry_id}")
async def update_public_inquiry(inquiry_id: str, body: PublicInterestStatusUpdate, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    result = await platform_db.sales_inquiries.update_one(
        {"id": inquiry_id}, {"$set": {"status": body.status, "updated_at": datetime.now(timezone.utc)}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Website enquiry not found")
    return {"ok": True}


@router.get("/tenants")
async def list_tenants(user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    rows = await platform_db.tenants.find({}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return [await _public_tenant(row) for row in rows]


@router.get("/tenants/{tenant_id}/admin-candidates")
async def list_admin_candidates(tenant_id: str, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    if not await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Company workspace not found")
    return await base_db.users.find(
        {"tenant_id": tenant_id, "is_active": True},
        {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "manager_type": 1},
    ).sort([("name", 1), ("email", 1)]).to_list(2000)


@router.post("/tenants/{tenant_id}/admin-password", response_model=OkResult)
async def reset_tenant_admin_password(tenant_id: str, body: PasswordReset, user: dict = Depends(current_platform_admin)):
    """Set a workspace Customer Admin password directly when email recovery is unavailable."""
    _require_platform_admin(user)
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0, "id": 1, "name": 1, "admin_user_id": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    admin_filter = {"tenant_id": tenant_id, "role": "admin"}
    admin = await base_db.users.find_one(
        {**admin_filter, "id": tenant.get("admin_user_id")},
        {"_id": 0, "id": 1, "name": 1, "email": 1},
    ) if tenant.get("admin_user_id") else None
    if not admin:
        admin = await base_db.users.find_one(admin_filter, {"_id": 0, "id": 1, "name": 1, "email": 1}, sort=[("created_at", 1)])
    if not admin:
        raise HTTPException(status_code=404, detail="No Customer Admin account exists for this workspace")

    now = datetime.now(timezone.utc)
    await base_db.users.update_one(
        {"id": admin["id"], "tenant_id": tenant_id, "role": "admin"},
        {"$set": {
            "password_hash": hash_password(body.password),
            "is_active": True,
            "must_set_password": False,
            "must_change_password": False,
            "updated_at": now,
        }},
    )
    await base_db.sessions.delete_many({"user_id": admin["id"]})
    await base_db.activation_tokens.delete_many({"user_id": admin["id"]})
    await base_db.password_reset_tokens.delete_many({"user_id": admin["id"]})
    await platform_db.platform_audit_logs.insert_one({
        "id": str(uuid.uuid4()), "created_at": now, "action": "customer_admin_password_reset",
        "tenant_id": tenant_id, "tenant_name": tenant.get("name", ""),
        "target_user_id": admin["id"], "target_email": admin["email"],
        "actor_id": user["id"], "actor_email": user.get("email", ""),
    })
    return OkResult(ok=True)


@router.post("/tenants/{tenant_id}/admin-transfer")
async def transfer_tenant_admin(tenant_id: str, body: TenantAdminTransfer, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    target = await base_db.users.find_one(
        {"id": body.user_id, "tenant_id": tenant_id, "is_active": True},
        {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "manager_type": 1},
    )
    if not target:
        raise HTTPException(status_code=404, detail="Select an active user from this company")
    current_admin_id = tenant.get("admin_user_id")
    current_admin = await base_db.users.find_one(
        {"id": current_admin_id, "tenant_id": tenant_id, "role": "admin"},
        {"_id": 0, "id": 1, "name": 1, "email": 1, "manager_type": 1},
    ) if current_admin_id else None
    if not current_admin:
        current_admin = await base_db.users.find_one(
            {"tenant_id": tenant_id, "role": "admin"},
            {"_id": 0, "id": 1, "name": 1, "email": 1, "manager_type": 1},
            sort=[("created_at", 1)],
        )
    if current_admin and current_admin["id"] == target["id"]:
        raise HTTPException(status_code=409, detail="This user is already the Customer Admin")

    now = datetime.now(timezone.utc)
    promoted = await base_db.users.update_one(
        {"id": target["id"], "tenant_id": tenant_id, "is_active": True},
        {"$set": {"role": "admin", "manager_id": None, "updated_at": now}},
    )
    if promoted.matched_count != 1:
        raise HTTPException(status_code=409, detail="The selected user changed. Refresh and try again")
    if current_admin:
        await base_db.users.update_one(
            {"id": current_admin["id"], "tenant_id": tenant_id, "role": "admin"},
            {"$set": {"role": "manager", "manager_type": current_admin.get("manager_type", "sales"), "manager_id": None, "updated_at": now}},
        )
    await platform_db.tenants.update_one(
        {"id": tenant_id},
        {
            "$set": {"admin_user_id": target["id"], "updated_at": now},
            "$push": {"admin_transfer_history": {
                "from_user_id": current_admin["id"] if current_admin else None,
                "from_name": current_admin["name"] if current_admin else None,
                "to_user_id": target["id"], "to_name": target["name"],
                "changed_by_id": user["id"], "changed_by_name": user["name"], "changed_at": now,
            }},
        },
    )
    updated = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    return await _public_tenant(updated)


@router.post("/tenants", status_code=201)
async def create_tenant(body: TenantCreate, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    name_key = re.sub(r"\s+", " ", body.name).strip().casefold()
    if await platform_db.tenants.find_one({"name_key": name_key}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="A company workspace with this name already exists")
    if await base_db.users.find_one({"email": str(body.admin_email).casefold()}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="A CRM account already exists for this administrator email")
    tenant = await provision_tenant(body.name, status=body.status, plan_name=body.plan_name, modules=body.modules)
    try:
        await platform_db.tenants.insert_one(tenant)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A company workspace with this name already exists") from exc

    target_db = client[tenant["database_name"]]
    await ensure_indexes(target_db)
    await target_db.settings.replace_one({"_id": "company"}, {"_id": "company", "company_name": body.name}, upsert=True)
    await target_db.settings.replace_one({"_id": "integrations"}, {"_id": "integrations", "values": {}}, upsert=True)

    has_temporary_password = bool(body.temporary_password)
    account = _new_user(
        name=body.admin_name,
        email=body.admin_email,
        password=body.temporary_password or (uuid.uuid4().hex + "Aa1!"),
        role="admin",
    )
    account.update({
        "tenant_id": tenant["id"], "enabled_modules": tenant["modules"], "is_active": has_temporary_password,
        "must_set_password": not has_temporary_password, "must_change_password": has_temporary_password,
        "created_by_id": user["id"], "created_by_name": user["name"],
    })
    try:
        await base_db.users.insert_one(account)
        if not has_temporary_password:
            await _send_activation_email(account)
        await platform_db.tenants.update_one({"id": tenant["id"]}, {"$set": {"admin_user_id": account["id"]}})
        tenant["admin_user_id"] = account["id"]
    except Exception as exc:
        # Keep the workspace and any partial setup records for safe retry/recovery.
        # Never drop a tenant database as part of an invitation failure path.
        await platform_db.tenants.update_one(
            {"id": tenant["id"]},
            {"$set": {"status": "suspended", "setup_error": "Administrator invitation could not be sent", "updated_at": datetime.now(timezone.utc)}},
        )
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=503, detail="Could not create the workspace administrator invitation") from exc
    return await _public_tenant(tenant)


@router.patch("/tenants/{tenant_id}")
async def update_tenant(tenant_id: str, body: TenantUpdate, user: dict = Depends(current_platform_admin)):
    _require_platform_admin(user)
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    updates = body.model_dump(exclude_unset=True, exclude_none=True)
    if "name" in updates:
        updates["name"] = re.sub(r"\s+", " ", updates["name"]).strip()
        updates["name_key"] = updates["name"].casefold()
    if not updates:
        raise HTTPException(status_code=422, detail="Choose a workspace setting to update")
    updates["updated_at"] = datetime.now(timezone.utc)
    try:
        await platform_db.tenants.update_one({"id": tenant_id}, {"$set": updates})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A company workspace with this name already exists") from exc
    updated = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if "modules" in updates:
        await base_db.users.update_many({"tenant_id": tenant_id}, {"$set": {"enabled_modules": updates["modules"]}})
    return await _public_tenant(updated)


@router.get("/tenants/{tenant_id}/deletion-backup")
async def download_tenant_deletion_backup(tenant_id: str, user: dict = Depends(current_platform_admin)):
    """Build a full workspace archive and issue a short-lived, one-use deletion token."""
    _require_platform_admin(user)
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    expected_db_name = tenant_database_name(tenant_id)
    if tenant.get("database_name") != expected_db_name:
        raise HTTPException(status_code=409, detail="Workspace database mapping is not canonical; backup and deletion are blocked for safety")

    users = await base_db.users.find({"tenant_id": tenant_id}, {"_id": 0, "id": 1}).to_list(None)
    user_ids = [row["id"] for row in users]
    now = datetime.now(timezone.utc)
    backup_token = secrets.token_urlsafe(48)
    backup_sha = hashlib.sha256(backup_token.encode("utf-8")).hexdigest()
    backup_record_id = str(uuid.uuid4())
    await platform_db.platform_audit_logs.insert_one({
        "id": str(uuid.uuid4()), "created_at": now, "action": "workspace_deletion_backup_created",
        "tenant_id": tenant_id, "tenant_name": tenant.get("name", ""),
        "actor_id": user["id"], "actor_email": user.get("email", ""),
    })

    fd, archive_path = tempfile.mkstemp(prefix="ezycrm-workspace-backup-", suffix=".zip")
    os.close(fd)
    try:
        with zipfile.ZipFile(archive_path, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            tenant_db = client[expected_db_name]
            tenant_collection_names = sorted(
                name for name in await tenant_db.list_collection_names()
                if not name.startswith("system.")
            )
            manifest = {
                "format": "ezycrm-workspace-backup-v1",
                "created_at": now.isoformat(),
                "company": tenant.get("name", ""),
                "tenant_id": tenant_id,
                "tenant_database": expected_db_name,
                "contents": [
                    "All collections and documents in the isolated workspace database, including GridFS files and chunks.",
                    "Tenant users, sessions, activation/reset tokens, and tenant-scoped Google OAuth states from the central database.",
                    "Tenant registry and retained platform audit history.",
                ],
                "security": "This archive contains sensitive customer data and authentication records. Store it securely and restrict access.",
                "format_note": "MongoDB documents use MongoDB Extended JSON. Each .ndjson file contains one document per line.",
                "workspace_collections": tenant_collection_names,
            }
            archive.writestr("manifest.json", json.dumps(manifest, indent=2))

            collection_catalog = []
            for collection_name in tenant_collection_names:
                collection_catalog.append({
                    "name": collection_name,
                    "indexes": await tenant_db[collection_name].index_information(),
                })
            archive.writestr("workspace/collection_catalog.json", json_util.dumps(collection_catalog, indent=2))

            async def add_collection(database, collection_name: str, query: dict, archive_name: str):
                collection = database[collection_name]
                entry = archive.open(archive_name, mode="w")
                try:
                    cursor = collection.find(query)
                    async for document in cursor:
                        entry.write((json_util.dumps(document, separators=(",", ":")) + "\n").encode("utf-8"))
                finally:
                    entry.close()

            for index, collection_name in enumerate(tenant_collection_names, start=1):
                await add_collection(
                    tenant_db, collection_name, {},
                    f"workspace/{index:03d}_{quote(collection_name, safe='')}.ndjson",
                )
            await add_collection(platform_db, "tenants", {"id": tenant_id}, "platform/tenant_registry.ndjson")
            await add_collection(base_db, "tenants", {"id": tenant_id}, "platform/legacy_tenant_registry.ndjson")
            await add_collection(platform_db, "platform_audit_logs", {"tenant_id": tenant_id}, "platform/audit_history.ndjson")
            await add_collection(base_db, "platform_audit_logs", {"tenant_id": tenant_id}, "platform/legacy_audit_history.ndjson")
            await add_collection(base_db, "users", {"tenant_id": tenant_id}, "identity/users.ndjson")
            if user_ids:
                await add_collection(base_db, "sessions", {"user_id": {"$in": user_ids}}, "identity/sessions.ndjson")
                await add_collection(base_db, "activation_tokens", {"user_id": {"$in": user_ids}}, "identity/activation_tokens.ndjson")
                await add_collection(base_db, "password_reset_tokens", {"user_id": {"$in": user_ids}}, "identity/password_reset_tokens.ndjson")
                await add_collection(base_db, "google_oauth_states", {"$or": [{"tenant_id": tenant_id}, {"user_id": {"$in": user_ids}}]}, "identity/google_oauth_states.ndjson")
            else:
                await add_collection(base_db, "google_oauth_states", {"tenant_id": tenant_id}, "identity/google_oauth_states.ndjson")

        file_size = os.path.getsize(archive_path)
        await platform_db.tenant_deletion_backups.insert_one({
            "id": backup_record_id, "tenant_id": tenant_id, "token_hash": backup_sha,
            "archive_size": file_size, "created_at": now, "expires_at": now + timedelta(minutes=30),
        })
    except Exception:
        try:
            os.remove(archive_path)
        except OSError:
            pass
        raise

    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", tenant.get("name", "workspace")).strip("._") or "workspace"
    return FileResponse(
        archive_path,
        media_type="application/zip",
        filename=f"{safe_name}-complete-backup-{now.strftime('%Y%m%d-%H%M%S')}.zip",
        headers={"X-Deletion-Backup-Token": backup_token, "Cache-Control": "no-store"},
        background=BackgroundTask(os.remove, archive_path),
    )


@router.delete("/tenants/{tenant_id}", response_model=OkResult)
async def permanently_delete_tenant(
    tenant_id: str,
    body: TenantDeleteConfirmation,
    user: dict = Depends(current_platform_admin),
):
    """Permanently delete a tenant only after a complete backup and exact-name confirmation."""
    _require_platform_admin(user)
    tenant = await platform_db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Company workspace not found")
    if not hmac.compare_digest(body.confirm_name.strip(), tenant.get("name", "")):
        raise HTTPException(status_code=422, detail="Type the company name exactly as shown to confirm deletion")
    expected_db_name = tenant_database_name(tenant_id)
    if tenant.get("database_name") != expected_db_name:
        raise HTTPException(status_code=409, detail="Workspace database mapping is not canonical; deletion is blocked for safety")

    supplied_hash = hashlib.sha256(body.backup_token.encode("utf-8")).hexdigest()
    backup = await platform_db.tenant_deletion_backups.find_one({
        "tenant_id": tenant_id,
        "token_hash": supplied_hash,
        "expires_at": {"$gt": datetime.now(timezone.utc)},
    }, {"_id": 0})
    if not backup:
        raise HTTPException(status_code=409, detail="Download a fresh complete backup before deleting this workspace")

    now = datetime.now(timezone.utc)
    user_ids = await base_db.users.distinct("id", {"tenant_id": tenant_id})
    await platform_db.platform_audit_logs.insert_one({
        "id": str(uuid.uuid4()), "created_at": now, "action": "workspace_deletion_started",
        "tenant_id": tenant_id, "tenant_name": tenant.get("name", ""),
        "backup_record_id": backup["id"], "backup_archive_size": backup.get("archive_size", 0),
        "actor_id": user["id"], "actor_email": user.get("email", ""),
    })
    # Mark access unavailable before removing data. If a later database operation fails,
    # the workspace stays suspended for a safe operator retry instead of accepting logins.
    await platform_db.tenants.update_one({"id": tenant_id}, {"$set": {"status": "suspended", "deletion_in_progress": True, "updated_at": now}})
    if user_ids:
        for collection_name in ("sessions", "activation_tokens", "password_reset_tokens"):
            await base_db[collection_name].delete_many({"user_id": {"$in": user_ids}})
        await base_db.google_oauth_states.delete_many({"$or": [{"tenant_id": tenant_id}, {"user_id": {"$in": user_ids}}]})
    else:
        await base_db.google_oauth_states.delete_many({"tenant_id": tenant_id})
    await client.drop_database(expected_db_name)
    await base_db.users.delete_many({"tenant_id": tenant_id})
    await base_db.tenants.delete_many({"id": tenant_id})
    await platform_db.tenants.delete_one({"id": tenant_id})
    await platform_db.tenant_deletion_backups.delete_many({"tenant_id": tenant_id})
    await platform_db.platform_audit_logs.insert_one({
        "id": str(uuid.uuid4()), "created_at": datetime.now(timezone.utc), "action": "workspace_permanently_deleted",
        "tenant_id": tenant_id, "tenant_name": tenant.get("name", ""),
        "backup_record_id": backup["id"], "backup_archive_size": backup.get("archive_size", 0),
        "actor_id": user["id"], "actor_email": user.get("email", ""),
    })
    return OkResult(ok=True)

