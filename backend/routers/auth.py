"""First-run setup, login sessions, and administrator user management."""

import asyncio
import html
import json
import logging
import os
import secrets
import uuid
import hashlib
from datetime import datetime, timedelta, timezone
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.auth import (
    COOKIE_SECURE,
    SESSION_COOKIE,
    SESSION_HOURS,
    as_public_user,
    crm_session_cookie_name,
    current_user,
    ensure_request_origin,
    hash_password,
    new_session_token,
    optional_user,
    session_expiry,
    token_hash,
    verify_password,
)
from lib.db import base_db, db, platform_db
from lib.tenancy import create_first_workspace_for_user
from lib.crud import record_audit
from lib.email import send_email
from models.auth import (
    AuthSession,
    FirstLoginPasswordChange,
    LoginInput,
    OkResult,
    PasswordChange,
    ProfileUpdate,
    PasswordActivation,
    ForgotPasswordInput,
    PasswordReset,
    SignupApproval,
    SignupRequestInput,
    SignupRequestPublic,
    SetupInput,
    UserCreate,
    UserPublic,
    UserUpdate,
    WorkspaceLoginInput,
)

router = APIRouter(tags=["authentication"])
RECAPTCHA_SECRET_KEY = os.environ.get("RECAPTCHA_SECRET_KEY", "").strip()
APP_PUBLIC_URL = os.environ.get("APP_PUBLIC_URL", "").strip().rstrip("/")
logger = logging.getLogger(__name__)


def _set_session_cookie(response: Response, token: str, tenant_id: str | None) -> None:
    response.set_cookie(
        crm_session_cookie_name(tenant_id),
        token,
        max_age=SESSION_HOURS * 60 * 60,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def _clear_session_cookie(response: Response, tenant_id: str | None = None) -> None:
    response.delete_cookie(
        crm_session_cookie_name(tenant_id),
        path="/",
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
    )


async def _start_session(user: dict, response: Response) -> UserPublic:
    token = new_session_token()
    await db.sessions.insert_one({
        "token_hash": token_hash(token),
        "user_id": user["id"],
        "created_at": datetime.now(timezone.utc),
        "expires_at": session_expiry(),
    })
    _set_session_cookie(response, token, user.get("tenant_id"))
    return UserPublic(**as_public_user(user))


async def _check_login_rate(request: Request, email: str) -> None:
    now = datetime.now(timezone.utc)
    bucket = int(now.timestamp()) // 300
    ip = request.client.host if request.client else "unknown"
    keys = (
        (hashlib.sha256(f"ip:{ip}:{bucket}".encode()).hexdigest(), 30),
        (hashlib.sha256(f"account:{ip}:{email}:{bucket}".encode()).hexdigest(), 8),
    )
    expires_at = datetime.fromtimestamp((bucket + 1) * 300 + 60, timezone.utc)
    for key, limit in keys:
        attempt = await db.login_attempts.find_one_and_update(
            {"_id": key},
            {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": expires_at}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        if attempt["count"] > limit:
            raise HTTPException(status_code=429, detail="Too many sign-in attempts. Wait five minutes and try again.")


def _siteverify_recaptcha(token: str) -> dict:
    payload = urlencode({"secret": RECAPTCHA_SECRET_KEY, "response": token}).encode("utf-8")
    request = UrlRequest(
        "https://www.google.com/recaptcha/api/siteverify",
        data=payload,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urlopen(request, timeout=5) as response:
        result = json.loads(response.read())
    return result if isinstance(result, dict) else {}


async def _verify_recaptcha(token: str | None, request: Request) -> None:
    if not RECAPTCHA_SECRET_KEY:
        if os.environ.get("APP_ENV", "development").strip().lower() == "production":
            raise HTTPException(status_code=503, detail="Sign-in protection is not configured")
        return
    if not token:
        raise HTTPException(status_code=400, detail="Complete the reCAPTCHA check and try again")
    try:
        result = await asyncio.to_thread(_siteverify_recaptcha, token)
    except (URLError, TimeoutError, ValueError, OSError) as exc:
        raise HTTPException(status_code=503, detail="Sign-in verification is temporarily unavailable") from exc
    expected_hostname = (request.url.hostname or "").casefold()
    response_hostname = str(result.get("hostname", "")).casefold() if isinstance(result, dict) else ""
    if not isinstance(result, dict) or not result.get("success") or response_hostname != expected_hostname:
        raise HTTPException(status_code=400, detail="reCAPTCHA verification failed. Please try again")


def _new_user(*, name: str, email: str, password: str, role: str, initial_admin: bool = False, manager_id: str | None = None, manager_type: str = "sales") -> dict:
    return {
        "id": str(uuid.uuid4()),
        "name": name,
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "manager_type": manager_type if role == "manager" else "sales",
        "manager_id": manager_id,
        "is_active": True,
        "must_set_password": False,
        "created_at": datetime.now(timezone.utc),
        "last_login_at": None,
        "_initial_admin": initial_admin,
    }


async def _send_activation_email(user: dict) -> None:
    if not APP_PUBLIC_URL.startswith("https://"):
        raise HTTPException(status_code=503, detail="Set APP_PUBLIC_URL to the HTTPS address of this CRM before sending invitations")
    raw_token = secrets.token_urlsafe(40)
    token_record = {
        "token_hash": token_hash(raw_token),
        "user_id": user["id"],
        "created_at": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=24),
    }
    await db.activation_tokens.insert_one(token_record)
    activation_query = urlencode({"token": raw_token, **({"workspace": user["tenant_id"]} if user.get("tenant_id") else {})})
    link = f"{APP_PUBLIC_URL}/activate?{activation_query}"
    name = html.escape(user["name"])
    message = (
        f"<p>Hello {name},</p><p>Your EzyCRM account is ready. Set a password using the secure, one-time link below. "
        "The link expires in 24 hours.</p>"
        f'<p><a href="{html.escape(link, quote=True)}">Set your password</a></p>'
        "<p>If you did not expect this invitation, contact your CRM administrator.</p>"
    )
    try:
        await send_email(to=user["email"], subject="Set up your EzyCRM account", html=message)
    except ValueError as exc:
        await db.activation_tokens.delete_one({"token_hash": token_record["token_hash"]})
        raise HTTPException(
            status_code=503,
            detail="Check the invitation email link and SMTP configuration; use a public HTTPS domain for APP_PUBLIC_URL",
        ) from exc
    except Exception:
        await db.activation_tokens.delete_one({"token_hash": token_record["token_hash"]})
        raise
    await db.activation_tokens.delete_many({"user_id": user["id"], "token_hash": {"$ne": token_record["token_hash"]}})


async def _create_invited_user(user: dict, actor: dict, owner_id: str | None) -> None:
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A user with this email already exists") from exc
    try:
        await _send_activation_email(user)
    except Exception:
        await db.activation_tokens.delete_many({"user_id": user["id"]})
        await db.users.delete_one({"id": user["id"]})
        raise
    await record_audit(
        "created", "users", user["id"], user["name"],
        after={key: user.get(key) for key in ("name", "email", "role", "manager_type", "manager_id", "is_active")},
        owner_id=owner_id, actor=actor,
    )


@router.get("/session", response_model=AuthSession)
async def get_session(request: Request):
    user = await optional_user(request)
    return AuthSession(
        setup_required=await db.users.count_documents({}) == 0,
        user=UserPublic(**as_public_user(user)) if user else None,
    )


@router.get("/branding")
async def get_public_branding():
    """Return platform branding; customer workspace branding stays tenant-specific."""
    return {
        "company_name": os.environ.get("PLATFORM_BRAND_NAME", "EzyCRM").strip() or "EzyCRM",
        "logo_data_url": "",
        "logo_theme_enabled": False,
    }


@router.get("/workspace/{workspace_id}")
async def get_public_workspace(workspace_id: str):
    """Resolve a shareable workspace login link without exposing private tenant data."""
    tenant = await platform_db.tenants.find_one(
        {"id": workspace_id, "status": {"$in": ["active", "trial"]}},
        {"_id": 0, "id": 1, "name": 1},
    )
    if not tenant:
        raise HTTPException(status_code=404, detail="This company workspace is unavailable")
    return tenant


@router.post("/setup", response_model=UserPublic)
async def initial_setup(body: SetupInput, request: Request, response: Response):
    ensure_request_origin(request)
    await _check_login_rate(request, body.email)
    await _verify_recaptcha(body.recaptcha_token, request)
    if await db.users.count_documents({}):
        raise HTTPException(status_code=409, detail="The administrator account is already set up")
    user = _new_user(name=body.name, email=body.email, password=body.password, role="admin", initial_admin=True)
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError as exc:
        # The partial unique index closes the race between simultaneous first-run requests.
        raise HTTPException(status_code=409, detail="The administrator account is already set up") from exc
    await create_first_workspace_for_user(user)
    await record_audit(
        "created", "users", user["id"], user["name"],
        after={key: user.get(key) for key in ("name", "email", "role", "is_active")}, actor=user,
    )
    return await _start_session(user, response)


@router.post("/signup-requests", response_model=OkResult, status_code=202)
async def request_signup(body: SignupRequestInput, request: Request):
    ensure_request_origin(request)
    await _check_login_rate(request, body.email)
    await _verify_recaptcha(body.recaptcha_token, request)
    # Return the same response for existing/pending emails to avoid account enumeration.
    if await db.users.find_one({"email": body.email}, {"_id": 1}):
        return OkResult(ok=True)
    signup = {
        "id": str(uuid.uuid4()),
        "name": body.name,
        "email": body.email,
        "status": "pending",
        "created_at": datetime.now(timezone.utc),
    }
    try:
        await db.signup_requests.insert_one(signup)
    except DuplicateKeyError:
        pass
    return OkResult(ok=True)


@router.post("/activate", response_model=OkResult)
async def activate_account(body: PasswordActivation, request: Request):
    ensure_request_origin(request)
    await _check_login_rate(request, "account-activation")
    token_digest = token_hash(body.token)
    now = datetime.now(timezone.utc)
    invitation = await db.activation_tokens.find_one(
        {"token_hash": token_digest, "expires_at": {"$gt": now}}, {"_id": 0}
    )
    if not invitation:
        raise HTTPException(status_code=400, detail="This password setup link is invalid or expired. Ask your Director for a new invitation.")
    user = await db.users.find_one({"id": invitation["user_id"], "must_set_password": True}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=400, detail="This password setup link is no longer valid")
    result = await db.users.update_one(
        {"id": user["id"], "must_set_password": True},
        {"$set": {"password_hash": hash_password(body.password), "must_set_password": False, "is_active": True}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=400, detail="This password setup link has already been used")
    await db.activation_tokens.delete_many({"user_id": user["id"]})
    await db.sessions.delete_many({"user_id": user["id"]})
    await record_audit("account_activated", "users", user["id"], user["name"], actor=user)
    return OkResult(ok=True)


@router.post("/password/forgot", response_model=OkResult, status_code=202)
async def request_password_reset(body: ForgotPasswordInput, request: Request):
    """Send a one-time password reset link without revealing whether an email exists."""
    ensure_request_origin(request)
    await _check_login_rate(request, f"password-reset:{body.email}")
    user = await db.users.find_one({"email": body.email, "is_active": True, "must_set_password": {"$ne": True}}, {"_id": 0})
    if user:
        if not APP_PUBLIC_URL.startswith("https://"):
            logger.warning("Password reset requested but APP_PUBLIC_URL is not a public HTTPS URL")
            return OkResult(ok=True)
        raw_token = secrets.token_urlsafe(40)
        token_record = {
            "token_hash": token_hash(raw_token),
            "user_id": user["id"],
            "created_at": datetime.now(timezone.utc),
            "expires_at": datetime.now(timezone.utc) + timedelta(minutes=30),
        }
        await db.password_reset_tokens.delete_many({"user_id": user["id"]})
        await db.password_reset_tokens.insert_one(token_record)
        reset_query = urlencode({"token": raw_token, **({"workspace": user["tenant_id"]} if user.get("tenant_id") else {})})
        link = f"{APP_PUBLIC_URL}/reset-password?{reset_query}"
        name = html.escape(user.get("name", "there"))
        message = (
            f"<p>Hello {name},</p><p>A password reset was requested for your EzyCRM account. "
            "This one-time link expires in 30 minutes.</p>"
            f'<p><a href="{html.escape(link, quote=True)}">Reset your password</a></p>'
            "<p>If you did not request this, you can ignore this email. Your password will not change.</p>"
        )
        try:
            await send_email(to=user["email"], subject="Reset your EzyCRM password", html=message)
        except Exception:
            await db.password_reset_tokens.delete_one({"token_hash": token_record["token_hash"]})
            logger.exception("Could not send a password reset email")
    return OkResult(ok=True)


@router.post("/password/reset", response_model=OkResult)
async def reset_password(body: PasswordActivation, request: Request, response: Response):
    ensure_request_origin(request)
    await _check_login_rate(request, "password-reset-completion")
    now = datetime.now(timezone.utc)
    token_digest = token_hash(body.token)
    reset = await db.password_reset_tokens.find_one(
        {"token_hash": token_digest, "expires_at": {"$gt": now}}, {"_id": 0}
    )
    if not reset:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired. Request a new link.")
    result = await db.users.update_one(
        {"id": reset["user_id"], "is_active": True, "must_set_password": {"$ne": True}},
        {"$set": {"password_hash": hash_password(body.password), "must_change_password": False}},
    )
    if result.matched_count == 0:
        await db.password_reset_tokens.delete_one({"token_hash": token_digest})
        raise HTTPException(status_code=400, detail="This password reset link is no longer valid")
    await db.password_reset_tokens.delete_many({"user_id": reset["user_id"]})
    await db.sessions.delete_many({"user_id": reset["user_id"]})
    reset_user = await base_db.users.find_one({"id": reset["user_id"]}, {"_id": 0, "tenant_id": 1})
    await record_audit("password_reset_by_email", "users", reset["user_id"], "User", details={"password": "reset"})
    _clear_session_cookie(response, (reset_user or {}).get("tenant_id"))
    return OkResult(ok=True)


@router.post("/login", response_model=UserPublic)
async def login(body: WorkspaceLoginInput, request: Request, response: Response):
    ensure_request_origin(request)
    await _check_login_rate(request, body.email)
    await _verify_recaptcha(body.recaptcha_token, request)
    query_workspace_id = request.query_params.get("workspace")
    if body.workspace_id and query_workspace_id and body.workspace_id != query_workspace_id:
        raise HTTPException(status_code=400, detail="Workspace link changed. Refresh and try again.")
    workspace_id = body.workspace_id or query_workspace_id
    if workspace_id:
        tenant = await platform_db.tenants.find_one(
            {"id": workspace_id, "status": {"$in": ["active", "trial"]}}, {"_id": 0, "id": 1}
        )
        if not tenant:
            raise HTTPException(status_code=403, detail="This company workspace is unavailable")
        user = await base_db.users.find_one({"email": body.email, "tenant_id": workspace_id}, {"_id": 0})
    else:
        user = await base_db.users.find_one({"email": body.email}, {"_id": 0})
    if not verify_password(body.password, user.get("password_hash") if user else None):
        message = "Email or password is incorrect for this company workspace" if workspace_id else "Email or password is incorrect"
        raise HTTPException(status_code=401, detail=message)
    if not user.get("is_active", False) or user.get("must_set_password", False):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    now = datetime.now(timezone.utc)
    await base_db.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": now}})
    user["last_login_at"] = now
    return await _start_session(user, response)


@router.post("/logout", response_model=OkResult)
async def logout(request: Request, response: Response):
    ensure_request_origin(request)
    workspace_id = request.query_params.get("workspace")
    token_cookie = crm_session_cookie_name(workspace_id)
    token = request.cookies.get(token_cookie)
    used_legacy_cookie = False
    if not token and workspace_id:
        legacy_user = await optional_user(request)
        if legacy_user and legacy_user.get("tenant_id") == workspace_id:
            token = request.cookies.get(SESSION_COOKIE)
            used_legacy_cookie = bool(token)
    if token:
        await db.sessions.delete_one({"token_hash": token_hash(token)})
    _clear_session_cookie(response, workspace_id)
    if used_legacy_cookie:
        _clear_session_cookie(response)
    return OkResult(ok=True)


@router.post("/password", response_model=OkResult)
async def change_password(body: PasswordChange, request: Request, response: Response, user: dict = Depends(current_user)):
    current = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1})
    if not current or not verify_password(body.current_password, current.get("password_hash")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(body.new_password), "must_change_password": False}})
    await record_audit("password_changed", "users", user["id"], user["name"], details={"password": "changed"}, actor=user)
    await db.sessions.delete_many({"user_id": user["id"]})
    _clear_session_cookie(response, user.get("tenant_id"))
    return OkResult(ok=True)


@router.post("/password/first-login", response_model=OkResult)
async def first_login_password_change(body: FirstLoginPasswordChange, request: Request, response: Response):
    """Complete a forced password change using the temporary credential when cookie auth is unavailable."""
    ensure_request_origin(request)
    await _check_login_rate(request, f"first-login-password:{body.email}")
    user = await db.users.find_one({"email": body.email, "is_active": True, "must_change_password": True}, {"_id": 0})
    if not user or not verify_password(body.temporary_password, user.get("password_hash")):
        raise HTTPException(status_code=401, detail="Temporary password is incorrect or has expired")
    await db.users.update_one(
        {"id": user["id"], "must_change_password": True},
        {"$set": {"password_hash": hash_password(body.new_password), "must_change_password": False}},
    )
    await db.sessions.delete_many({"user_id": user["id"]})
    await record_audit("password_changed", "users", user["id"], user["name"], details={"password": "changed"}, actor=user)
    _clear_session_cookie(response, user.get("tenant_id"))
    return OkResult(ok=True)


@router.patch("/profile", response_model=UserPublic)
async def update_my_profile(body: ProfileUpdate, request: Request, user: dict = Depends(current_user)):
    """Let a signed-in platform administrator update their own login identity."""
    if not user.get("platform_admin"):
        raise HTTPException(status_code=403, detail="Platform administrator access required")
    updates = body.model_dump(exclude_unset=True, exclude={"current_password"})
    if not updates:
        raise HTTPException(status_code=422, detail="Update your name, email, or password")
    current = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1, "name": 1, "email": 1})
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
        raise HTTPException(status_code=422, detail="The submitted profile details are unchanged")
    try:
        await db.users.update_one({"id": user["id"]}, {"$set": updates})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A CRM account already uses this email") from exc
    if new_password:
        token = request.cookies.get(crm_session_cookie_name(user.get("tenant_id")))
        current_session_hash = token_hash(token) if token else ""
        await db.sessions.delete_many({"user_id": user["id"], "token_hash": {"$ne": current_session_hash}})
        await db.password_reset_tokens.delete_many({"user_id": user["id"]})
    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    await record_audit(
        "profile_updated", "users", user["id"], updated["name"],
        before={"name": current.get("name"), "email": current.get("email")},
        after={"name": updated.get("name"), "email": updated.get("email")}, actor=user,
    )
    return UserPublic(**as_public_user(updated))


@router.get("/users", response_model=list[UserPublic])
async def list_users(user: dict = Depends(current_user)):
    if user["role"] == "admin":
        query = {"tenant_id": user.get("tenant_id")}
    elif user["role"] == "manager":
        query = {"tenant_id": user.get("tenant_id"), "manager_id": user["id"], "role": "coordinator"}
    else:
        raise HTTPException(status_code=403, detail="Only directors and Sales or Product Managers can manage team access")
    docs = await db.users.find(query, {"_id": 0}).sort("created_at", 1).to_list(1000)
    if user["role"] == "admin" and docs:
        account_ids = [doc["id"] for doc in docs]
        creation_events = await db.audit_logs.find(
            {"entity_type": "users", "entity_id": {"$in": account_ids}, "action": "created"},
            {"_id": 0, "entity_id": 1, "actor_id": 1, "actor_name": 1},
        ).sort("created_at", 1).to_list(len(account_ids) * 20)
        creators: dict[str, dict] = {}
        for event in creation_events:
            creators.setdefault(event["entity_id"], event)
        for doc in docs:
            event = creators.get(doc["id"])
            if event and not doc.get("created_by_name"):
                doc["created_by_id"] = event.get("actor_id")
                doc["created_by_name"] = event.get("actor_name")
                await db.users.update_one(
                    {"id": doc["id"], "created_by_name": {"$exists": False}},
                    {"$set": {"created_by_id": event.get("actor_id"), "created_by_name": event.get("actor_name")}},
                )
    return [UserPublic(**as_public_user(doc)) for doc in docs]


@router.get("/signup-requests", response_model=list[SignupRequestPublic])
async def list_signup_requests(user: dict = Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Director access required")
    docs = await db.signup_requests.find({"status": "pending"}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return [SignupRequestPublic(**doc) for doc in docs]


@router.post("/signup-requests/{request_id}/approve", response_model=UserPublic)
async def approve_signup_request(request_id: str, body: SignupApproval, actor: dict = Depends(current_user)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Director access required")
    signup = await db.signup_requests.find_one({"id": request_id, "status": "pending"}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Pending sign-up request not found")
    if await db.users.find_one({"email": signup["email"]}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="An account already exists for this email")
    manager_id = None
    if body.role == "coordinator":
        manager_id = body.manager_id
        manager = await db.users.find_one({"id": manager_id, "tenant_id": actor.get("tenant_id"), "role": "manager", "is_active": True}, {"_id": 0, "id": 1}) if manager_id else None
        if not manager:
            raise HTTPException(status_code=422, detail="Select an active Sales or Product Manager for this coordinator")
    elif body.manager_id:
        raise HTTPException(status_code=422, detail="Only coordinators can be assigned to a manager")
    user = _new_user(name=signup["name"], email=signup["email"], password=secrets.token_urlsafe(32), role=body.role, manager_id=manager_id)
    user.update({"is_active": False, "must_set_password": True, "created_by_id": actor["id"], "created_by_name": actor["name"], "tenant_id": actor.get("tenant_id"), "enabled_modules": actor.get("enabled_modules", [])})
    await _create_invited_user(user, actor, manager_id or None)
    await db.signup_requests.update_one(
        {"id": request_id, "status": "pending"},
        {"$set": {"status": "approved", "reviewed_at": datetime.now(timezone.utc), "reviewed_by_id": actor["id"]}},
    )
    return UserPublic(**as_public_user(user))


@router.post("/signup-requests/{request_id}/reject", response_model=OkResult)
async def reject_signup_request(request_id: str, actor: dict = Depends(current_user)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Director access required")
    result = await db.signup_requests.update_one(
        {"id": request_id, "status": "pending"},
        {"$set": {"status": "rejected", "reviewed_at": datetime.now(timezone.utc), "reviewed_by_id": actor["id"]}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Pending sign-up request not found")
    return OkResult(ok=True)


@router.get("/salespeople", response_model=list[UserPublic])
async def list_salespeople(user: dict = Depends(current_user)):
    """Return only active accounts this user may assign as a project salesperson."""
    if user["role"] == "admin":
        query = {"tenant_id": user.get("tenant_id"), "is_active": True}
    elif user["role"] == "manager":
        query = {
            "tenant_id": user.get("tenant_id"),
            "is_active": True,
            "$or": [
                {"id": user["id"]},
                {"manager_id": user["id"], "role": "coordinator"},
            ],
        }
    elif user["role"] == "manager":
        query = {"id": user["id"], "tenant_id": user.get("tenant_id"), "is_active": True}
    else:
        query = {"id": user["id"], "tenant_id": user.get("tenant_id"), "is_active": True}
    docs = await db.users.find(query, {"_id": 0}).sort("name", 1).to_list(1000)
    return [UserPublic(**as_public_user(doc)) for doc in docs]


@router.get("/reporting-manager")
async def reporting_manager(user: dict = Depends(current_user)):
    """Return the manager whose workspace is represented on printable reports."""
    if user["role"] == "manager":
        return {"name": user.get("name", "")}
    if user["role"] == "coordinator" and user.get("manager_id"):
        manager = await db.users.find_one(
            {"id": user["manager_id"], "role": "manager"},
            {"_id": 0, "name": 1},
        )
        return {"name": manager.get("name", "") if manager else ""}
    return {"name": ""}


@router.post("/users", response_model=UserPublic, status_code=201)
async def create_user(body: UserCreate, creator: dict = Depends(current_user)):
    if creator["role"] == "admin" and body.role == "coordinator":
        manager = await db.users.find_one({"id": body.manager_id, "tenant_id": creator.get("tenant_id"), "role": "manager", "is_active": True}, {"_id": 0, "id": 1})
        if not manager:
            raise HTTPException(status_code=422, detail="Select an active Sales or Product Manager for this coordinator")
        manager_id = body.manager_id
    elif creator["role"] == "admin" and body.role in {"admin", "manager", "staff"}:
        manager_id = None
    elif creator["role"] == "manager" and body.role == "coordinator":
        manager_id = creator["id"]
    else:
        raise HTTPException(status_code=403, detail="Directors create Sales/Product Managers; managers create coordinators")
    initial_password = body.temporary_password
    user = _new_user(name=body.name, email=body.email, password=initial_password or secrets.token_urlsafe(32), role=body.role, manager_id=manager_id, manager_type=body.manager_type)
    user.update({"tenant_id": creator.get("tenant_id"), "enabled_modules": creator.get("enabled_modules", [])})
    user.update({"is_active": bool(initial_password), "must_set_password": not bool(initial_password), "must_change_password": bool(initial_password), "tenant_id": creator.get("tenant_id"), "enabled_modules": creator.get("enabled_modules", [])})
    user["created_by_id"] = creator["id"]
    user["created_by_name"] = creator["name"]
    owner_id = manager_id or (creator["id"] if creator["role"] == "manager" else None)
    if initial_password:
        try:
            await db.users.insert_one(user)
        except DuplicateKeyError as exc:
            raise HTTPException(status_code=409, detail="A user with this email already exists") from exc
        await record_audit(
            "created", "users", user["id"], user["name"],
            after={key: user.get(key) for key in ("name", "email", "role", "manager_type", "manager_id", "is_active")},
            owner_id=owner_id, actor=creator,
        )
    else:
        await _create_invited_user(user, creator, owner_id)
    return UserPublic(**as_public_user(user))


@router.post("/users/{user_id}/invite", response_model=OkResult)
async def resend_user_invitation(user_id: str, actor: dict = Depends(current_user)):
    target = await db.users.find_one({"id": user_id, "tenant_id": actor.get("tenant_id")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] != "admin" and not (actor["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == actor["id"]):
        raise HTTPException(status_code=403, detail="You cannot invite this user")
    if not target.get("must_set_password"):
        raise HTTPException(status_code=409, detail="This account has already set its password")
    await _send_activation_email(target)
    return OkResult(ok=True)


@router.patch("/users/{user_id}", response_model=UserPublic)
async def update_user(user_id: str, body: UserUpdate, actor: dict = Depends(current_user)):
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")
    target = await db.users.find_one({"id": user_id, "tenant_id": actor.get("tenant_id")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    self_focus_preference = actor["id"] == user_id and set(updates).issubset({"daily_focus_popup_enabled"})
    if self_focus_preference:
        if updates.get("daily_focus_popup_enabled") is None:
            raise HTTPException(status_code=422, detail="Focus popup preference must be enabled or disabled")
    elif actor["role"] == "manager":
        if target.get("manager_id") != actor["id"] or target.get("role") != "coordinator" or "role" in updates or "manager_id" in updates:
            raise HTTPException(status_code=403, detail="Managers can only update their own coordinators")
    elif actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Director or manager access required")
    if "role" in updates and updates["role"] is None:
        raise HTTPException(status_code=422, detail="Role cannot be empty")
    if actor["role"] == "admin" and target["id"] == actor["id"] and updates.get("role", target["role"]) != "admin":
        raise HTTPException(status_code=409, detail="You cannot change your own Director role")
    if target.get("must_set_password") and updates.get("is_active") is True:
        raise HTTPException(status_code=409, detail="The user must set their password from the emailed invitation first")

    next_role = updates.get("role", target["role"])
    next_manager_type = updates.get("manager_type", target.get("manager_type", "sales")) if next_role == "manager" else "sales"
    if next_role == "coordinator":
        manager_id = updates.get("manager_id", target.get("manager_id"))
        if not manager_id:
            raise HTTPException(status_code=422, detail="Assign a Sales Manager to this coordinator")
        manager = await db.users.find_one({"id": manager_id, "tenant_id": actor.get("tenant_id"), "role": "manager", "is_active": True}, {"_id": 0, "id": 1})
        if not manager:
            raise HTTPException(status_code=422, detail="Select an active Sales or Product Manager")
        updates["manager_id"] = manager_id
    else:
        if target.get("role") == "manager":
            reports = await db.users.count_documents({"tenant_id": actor.get("tenant_id"), "role": "coordinator", "manager_id": target["id"]})
            if reports and next_role != "manager":
                raise HTTPException(status_code=409, detail="Reassign this manager's coordinators before changing their role")
        if "role" in updates:
            updates["manager_id"] = None
        if next_role != "manager":
            updates["manager_type"] = "sales"

    will_be_admin = updates.get("role", target["role"]) == "admin"
    will_be_active = updates.get("is_active", target["is_active"])
    if target["role"] == "admin" and target["is_active"] and not (will_be_admin and will_be_active):
        remaining = await db.users.count_documents({"tenant_id": actor.get("tenant_id"), "role": "admin", "is_active": True})
        if remaining <= 1:
            raise HTTPException(status_code=409, detail="At least one active administrator must remain")

    try:
        if updates:
            await db.users.update_one({"id": user_id, "tenant_id": actor.get("tenant_id")}, {"$set": updates})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A user with this email already exists") from exc
    updated = await db.users.find_one({"id": user_id, "tenant_id": actor.get("tenant_id")}, {"_id": 0})
    if not updated["is_active"]:
        await db.sessions.delete_many({"user_id": user_id})
    await record_audit(
        "updated", "users", user_id, updated["name"],
        before={key: target.get(key) for key in ("name", "email", "role", "manager_type", "manager_id", "is_active")},
        after={key: updated.get(key) for key in ("name", "email", "role", "manager_type", "manager_id", "is_active")},
        owner_id=target.get("manager_id"), actor=actor,
    )
    return UserPublic(**as_public_user(updated))


@router.post("/users/{user_id}/password", response_model=OkResult)
async def reset_user_password(user_id: str, body: PasswordReset, actor: dict = Depends(current_user)):
    target = await db.users.find_one({"id": user_id, "tenant_id": actor.get("tenant_id")}, {"_id": 0, "role": 1, "manager_id": 1})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] != "admin" and not (actor["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == actor["id"]):
        raise HTTPException(status_code=403, detail="You cannot reset this user's password")
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {
            "password_hash": hash_password(body.password),
            "is_active": True,
            "must_set_password": False,
            "must_change_password": True,
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    await db.sessions.delete_many({"user_id": user_id})
    await db.activation_tokens.delete_many({"user_id": user_id})
    await record_audit("password_reset", "users", user_id, target.get("name", user_id), details={"password": "reset"}, owner_id=target.get("manager_id"), actor=actor)
    return OkResult(ok=True)


@router.delete("/users/{user_id}", response_model=OkResult)
async def delete_user(user_id: str, user: dict = Depends(current_user)):
    if user_id == user["id"]:
        raise HTTPException(status_code=409, detail="You cannot delete your own account")
    target = await db.users.find_one({"id": user_id, "tenant_id": user.get("tenant_id")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if user["role"] != "admin" and not (user["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == user["id"]):
        raise HTTPException(status_code=403, detail="You cannot delete this user")
    if user["role"] != "admin" and not (user["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == user["id"]):
        raise HTTPException(status_code=403, detail="You cannot delete this user")
    if target["role"] == "admin":
        remaining = await db.users.count_documents({"tenant_id": user.get("tenant_id"), "role": "admin", "is_active": True, "id": {"$ne": user_id}})
        if remaining < 1:
            raise HTTPException(status_code=409, detail="At least one active administrator must remain")
    from lib.recycle_bin import move_to_recycle_bin
    await move_to_recycle_bin("users", user_id, before=target, label=f"{target.get('name', user_id)} · {target.get('email', '')}", actor=user)
    await db.sessions.delete_many({"user_id": user_id})
    await db.activation_tokens.delete_many({"user_id": user_id})
    await db.password_reset_tokens.delete_many({"user_id": user_id})
    return OkResult(ok=True)
