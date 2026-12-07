"""First-run setup, login sessions, and administrator user management."""

import uuid
import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.auth import (
    COOKIE_SECURE,
    SESSION_COOKIE,
    SESSION_HOURS,
    as_public_user,
    current_user,
    hash_password,
    new_session_token,
    optional_user,
    session_expiry,
    token_hash,
    verify_password,
)
from lib.db import db
from lib.crud import record_audit
from models.auth import (
    AuthSession,
    LoginInput,
    OkResult,
    PasswordChange,
    PasswordReset,
    SetupInput,
    UserCreate,
    UserPublic,
    UserUpdate,
)

router = APIRouter(tags=["authentication"])


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_HOURS * 60 * 60,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="strict",
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE,
        path="/",
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="strict",
    )


async def _start_session(user: dict, response: Response) -> UserPublic:
    token = new_session_token()
    await db.sessions.insert_one({
        "token_hash": token_hash(token),
        "user_id": user["id"],
        "created_at": datetime.now(timezone.utc),
        "expires_at": session_expiry(),
    })
    _set_session_cookie(response, token)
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


def _new_user(*, name: str, email: str, password: str, role: str, initial_admin: bool = False, manager_id: str | None = None) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "name": name,
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "manager_id": manager_id,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
        "last_login_at": None,
        "_initial_admin": initial_admin,
    }


@router.get("/session", response_model=AuthSession)
async def get_session(request: Request):
    user = await optional_user(request)
    return AuthSession(
        setup_required=await db.users.count_documents({}) == 0,
        user=UserPublic(**as_public_user(user)) if user else None,
    )


@router.get("/branding")
async def get_public_branding():
    """Return only the company identity needed to render the sign-in screen."""
    settings = await db.settings.find_one(
        {"_id": "company"}, {"_id": 0, "company_name": 1, "logo_data_url": 1, "logo_theme_enabled": 1}
    ) or {}
    return {
        "company_name": settings.get("company_name") or "Your company",
        "logo_data_url": settings.get("logo_data_url") or "",
        "logo_theme_enabled": bool(settings.get("logo_theme_enabled", False)),
    }


@router.post("/setup", response_model=UserPublic)
async def initial_setup(body: SetupInput, response: Response):
    if await db.users.count_documents({}):
        raise HTTPException(status_code=409, detail="The administrator account is already set up")
    user = _new_user(name=body.name, email=body.email, password=body.password, role="admin", initial_admin=True)
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError as exc:
        # The partial unique index closes the race between simultaneous first-run requests.
        raise HTTPException(status_code=409, detail="The administrator account is already set up") from exc
    await record_audit(
        "created", "users", user["id"], user["name"],
        after={key: user.get(key) for key in ("name", "email", "role", "is_active")}, actor=user,
    )
    return await _start_session(user, response)


@router.post("/login", response_model=UserPublic)
async def login(body: LoginInput, request: Request, response: Response):
    await _check_login_rate(request, body.email)
    user = await db.users.find_one({"email": body.email}, {"_id": 0})
    if not verify_password(body.password, user.get("password_hash") if user else None):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    if not user.get("is_active", False):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    now = datetime.now(timezone.utc)
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": now}})
    user["last_login_at"] = now
    return await _start_session(user, response)


@router.post("/logout", response_model=OkResult)
async def logout(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        await db.sessions.delete_one({"token_hash": token_hash(token)})
    _clear_session_cookie(response)
    return OkResult(ok=True)


@router.post("/password", response_model=OkResult)
async def change_password(body: PasswordChange, request: Request, response: Response, user: dict = Depends(current_user)):
    current = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 1})
    if not current or not verify_password(body.current_password, current.get("password_hash")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(body.new_password)}})
    await record_audit("password_changed", "users", user["id"], user["name"], details={"password": "changed"}, actor=user)
    await db.sessions.delete_many({"user_id": user["id"]})
    _clear_session_cookie(response)
    return OkResult(ok=True)


@router.get("/users", response_model=list[UserPublic])
async def list_users(user: dict = Depends(current_user)):
    if user["role"] == "admin":
        query = {}
    elif user["role"] == "manager":
        query = {"manager_id": user["id"], "role": "coordinator"}
    else:
        raise HTTPException(status_code=403, detail="Only directors and managers can manage team access")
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


@router.post("/users", response_model=UserPublic, status_code=201)
async def create_user(body: UserCreate, creator: dict = Depends(current_user)):
    if creator["role"] == "admin" and body.role == "coordinator":
        manager = await db.users.find_one({"id": body.manager_id, "role": "manager", "is_active": True}, {"_id": 0, "id": 1})
        if not manager:
            raise HTTPException(status_code=422, detail="Select an active Sales / Product Manager for this coordinator")
        manager_id = body.manager_id
    elif creator["role"] == "admin" and body.role in {"admin", "manager", "staff"}:
        manager_id = None
    elif creator["role"] == "manager" and body.role == "coordinator":
        manager_id = creator["id"]
    else:
        raise HTTPException(status_code=403, detail="Directors create Sales/Product Managers; managers create coordinators")
    user = _new_user(name=body.name, email=body.email, password=body.password, role=body.role, manager_id=manager_id)
    user["created_by_id"] = creator["id"]
    user["created_by_name"] = creator["name"]
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A user with this email already exists") from exc
    owner_id = manager_id or (creator["id"] if creator["role"] == "manager" else None)
    await record_audit(
        "created", "users", user["id"], user["name"],
        after={key: user.get(key) for key in ("name", "email", "role", "manager_id", "is_active")},
        owner_id=owner_id, actor=creator,
    )
    return UserPublic(**as_public_user(user))


@router.patch("/users/{user_id}", response_model=UserPublic)
async def update_user(user_id: str, body: UserUpdate, actor: dict = Depends(current_user)):
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=422, detail="Provide at least one field to update")
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] == "manager":
        if target.get("manager_id") != actor["id"] or target.get("role") != "coordinator" or "role" in updates or "manager_id" in updates:
            raise HTTPException(status_code=403, detail="Managers can only update their own coordinators")
    elif actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Director or manager access required")
    if "role" in updates and updates["role"] is None:
        raise HTTPException(status_code=422, detail="Role cannot be empty")
    if actor["role"] == "admin" and target["id"] == actor["id"] and updates.get("role", target["role"]) != "admin":
        raise HTTPException(status_code=409, detail="You cannot change your own Director role")

    next_role = updates.get("role", target["role"])
    if next_role == "coordinator":
        manager_id = updates.get("manager_id", target.get("manager_id"))
        if not manager_id:
            raise HTTPException(status_code=422, detail="Assign a Sales / Product Manager to this coordinator")
        manager = await db.users.find_one({"id": manager_id, "role": "manager", "is_active": True}, {"_id": 0, "id": 1})
        if not manager:
            raise HTTPException(status_code=422, detail="Select an active Sales / Product Manager")
        updates["manager_id"] = manager_id
    else:
        if target.get("role") == "manager":
            reports = await db.users.count_documents({"role": "coordinator", "manager_id": target["id"]})
            if reports and next_role != "manager":
                raise HTTPException(status_code=409, detail="Reassign this manager's coordinators before changing their role")
        if "role" in updates:
            updates["manager_id"] = None

    will_be_admin = updates.get("role", target["role"]) == "admin"
    will_be_active = updates.get("is_active", target["is_active"])
    if target["role"] == "admin" and target["is_active"] and not (will_be_admin and will_be_active):
        remaining = await db.users.count_documents({"role": "admin", "is_active": True})
        if remaining <= 1:
            raise HTTPException(status_code=409, detail="At least one active administrator must remain")

    try:
        if updates:
            await db.users.update_one({"id": user_id}, {"$set": updates})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A user with this email already exists") from exc
    updated = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not updated["is_active"]:
        await db.sessions.delete_many({"user_id": user_id})
    await record_audit(
        "updated", "users", user_id, updated["name"],
        before={key: target.get(key) for key in ("name", "email", "role", "manager_id", "is_active")},
        after={key: updated.get(key) for key in ("name", "email", "role", "manager_id", "is_active")},
        owner_id=target.get("manager_id"), actor=actor,
    )
    return UserPublic(**as_public_user(updated))


@router.post("/users/{user_id}/password", response_model=OkResult)
async def reset_user_password(user_id: str, body: PasswordReset, actor: dict = Depends(current_user)):
    target = await db.users.find_one({"id": user_id}, {"_id": 0, "role": 1, "manager_id": 1})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] != "admin" and not (actor["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == actor["id"]):
        raise HTTPException(status_code=403, detail="You cannot reset this user's password")
    result = await db.users.update_one({"id": user_id}, {"$set": {"password_hash": hash_password(body.password)}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    await db.sessions.delete_many({"user_id": user_id})
    await record_audit("password_reset", "users", user_id, target.get("name", user_id), details={"password": "reset"}, owner_id=target.get("manager_id"), actor=actor)
    return OkResult(ok=True)


@router.delete("/users/{user_id}", response_model=OkResult)
async def delete_user(user_id: str, user: dict = Depends(current_user)):
    if user_id == user["id"]:
        raise HTTPException(status_code=409, detail="You cannot delete your own account")
    target = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "manager_id": 1, "is_active": 1})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if user["role"] != "admin" and not (user["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == user["id"]):
        raise HTTPException(status_code=403, detail="You cannot delete this user")
    if user["role"] != "admin" and not (user["role"] == "manager" and target.get("role") == "coordinator" and target.get("manager_id") == user["id"]):
        raise HTTPException(status_code=403, detail="You cannot delete this user")
    if target["role"] == "admin":
        remaining = await db.users.count_documents({"role": "admin", "is_active": True, "id": {"$ne": user_id}})
        if remaining < 1:
            raise HTTPException(status_code=409, detail="At least one active administrator must remain")
    await db.users.delete_one({"id": user_id})
    await db.sessions.delete_many({"user_id": user_id})
    await record_audit("deleted", "users", user_id, target.get("name", user_id), before={key: target.get(key) for key in ("name", "email", "role", "manager_id", "is_active")}, owner_id=target.get("manager_id"), actor=user)
    return OkResult(ok=True)
