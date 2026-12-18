"""Per-user Google Calendar OAuth and CRM reminder event synchronization."""

import hashlib
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse

from lib.auth import current_user
from lib.configuration import load_integration_config
from lib.db import db, base_db, set_tenant_database, reset_tenant_database

router = APIRouter(tags=["Google Calendar"])
oauth_callback_router = APIRouter(tags=["Google Calendar OAuth"])
logger = logging.getLogger(__name__)
GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events"


def _config() -> dict[str, str]:
    return {"encryption_key": os.environ.get("GOOGLE_TOKEN_ENCRYPTION_KEY", "").strip()}


async def _oauth_config() -> dict[str, str]:
    saved = await load_integration_config()
    return {
        "client_id": str(saved["google_client_id"]),
        "client_secret": str(saved["google_client_secret"]),
        "redirect_uri": str(saved["google_redirect_uri"]),
        "encryption_key": _config()["encryption_key"],
    }


def _fernet() -> Fernet:
    key = _config()["encryption_key"]
    if not key:
        raise HTTPException(status_code=503, detail="Google Calendar token encryption is not configured on the server")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise HTTPException(status_code=503, detail="Google Calendar token encryption key is invalid") from exc


def _configured(config: dict[str, str]) -> bool:
    if not all(config.values()):
        return False
    try:
        Fernet(config["encryption_key"].encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        return False
    return True


def _state_hash(state: str) -> str:
    return hashlib.sha256(state.encode("utf-8")).hexdigest()


@router.get("/calendar/google/status")
async def google_calendar_status(user: dict = Depends(current_user)):
    connection = await db.google_calendar_connections.find_one({"user_id": user["id"]}, {"_id": 0, "email": 1})
    config = await _oauth_config()
    return {"configured": _configured(config), "connected": bool(connection), "email": (connection or {}).get("email", "")}


@router.get("/calendar/google/connect")
async def google_calendar_connect(request: Request, user: dict = Depends(current_user)):
    config = await _oauth_config()
    if not _configured(config):
        raise HTTPException(status_code=503, detail="Ask your Director to configure Google Calendar in Settings")
    state = secrets.token_urlsafe(32)
    await db.google_oauth_states.insert_one({
        "state_hash": _state_hash(state),
        "user_id": user["id"],
        "tenant_id": user.get("tenant_id"),
        "tenant_database": request.state.tenant.get("database_name") if getattr(request.state, "tenant", None) else None,
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=10),
    })
    query = urlencode({
        "client_id": config["client_id"],
        "redirect_uri": config["redirect_uri"],
        "response_type": "code",
        "scope": "https://www.googleapis.com/auth/calendar.events",
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    })
    return RedirectResponse(f"{GOOGLE_AUTHORIZE}?{query}", status_code=302)


async def _refresh_access_token(user_id: str) -> str:
    connection = await db.google_calendar_connections.find_one({"user_id": user_id}, {"_id": 0})
    if not connection:
        raise RuntimeError("Google Calendar is not connected")
    try:
        refresh_token = _fernet().decrypt(connection["refresh_token_encrypted"].encode("ascii")).decode("utf-8")
    except (KeyError, InvalidToken, UnicodeEncodeError) as exc:
        raise RuntimeError("Saved Google Calendar credentials could not be decrypted") from exc
    config = await _oauth_config()
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(GOOGLE_TOKEN, data={
            "client_id": config["client_id"],
            "client_secret": config["client_secret"],
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        })
    if response.is_error:
        logger.error("Google Calendar token refresh failed for CRM user %s (HTTP %s)", user_id, response.status_code)
        raise RuntimeError("Google Calendar authorization expired or was revoked")
    access_token = response.json().get("access_token")
    if not access_token:
        raise RuntimeError("Google did not return an access token")
    return access_token


async def _event_request(user_id: str, method: str, event_id: str | None, payload: dict | None = None):
    access_token = await _refresh_access_token(user_id)
    url = GOOGLE_EVENTS + (f"/{event_id}" if event_id else "")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.request(method, url, headers={"Authorization": f"Bearer {access_token}"}, json=payload)
    return response


def _event_payload(reminder: dict) -> dict:
    timezone_name = os.environ.get("APP_TZ", "Asia/Kolkata").strip() or "Asia/Kolkata"
    try:
        zone = ZoneInfo(timezone_name)
    except Exception as exc:
        raise RuntimeError("APP_TZ is not a valid IANA timezone") from exc
    local_start = datetime.fromisoformat(f"{reminder['due_date']}T{reminder.get('due_time', '09:00')}").replace(tzinfo=zone)
    local_end = local_start + timedelta(minutes=15)
    description = reminder.get("notes", "")
    if reminder.get("entity_label"):
        description = f"{reminder['entity_type'].replace('_', ' ').title()}: {reminder['entity_label']}\n{description}".strip()
    return {
        "summary": reminder["title"],
        "description": description,
        "start": {"dateTime": local_start.isoformat(), "timeZone": timezone_name},
        "end": {"dateTime": local_end.isoformat(), "timeZone": timezone_name},
        "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": 10}]},
        "extendedProperties": {"private": {"bizaxisReminderId": reminder["id"]}},
    }


async def sync_reminder_calendar(reminder: dict, user_id: str, *, remove: bool = False) -> dict:
    """Sync best-effort without preventing CRM reminder work during Google outages."""
    updates = {"calendar_user_id": reminder.get("calendar_user_id") or user_id}
    connection = await db.google_calendar_connections.find_one({"user_id": updates["calendar_user_id"]}, {"_id": 1})
    event_id = reminder.get("calendar_event_id")
    if not connection:
        updates.update(calendar_sync_status="not_connected", calendar_sync_error="")
        return updates
    try:
        if remove or reminder.get("done"):
            if event_id:
                response = await _event_request(updates["calendar_user_id"], "DELETE", event_id)
                if response.status_code not in (200, 204, 404):
                    response.raise_for_status()
            updates.update(calendar_event_id=None, calendar_sync_status="synced", calendar_sync_error="")
        else:
            response = await _event_request(
                updates["calendar_user_id"], "PUT" if event_id else "POST", event_id,
                _event_payload(reminder),
            )
            if event_id and response.status_code == 404:
                response = await _event_request(updates["calendar_user_id"], "POST", None, _event_payload(reminder))
            response.raise_for_status()
            updates.update(calendar_event_id=response.json().get("id"), calendar_sync_status="synced", calendar_sync_error="")
    except Exception as exc:
        logger.warning("Google Calendar sync failed for reminder %s", reminder.get("id"))
        updates.update(calendar_sync_status="error", calendar_sync_error=str(exc)[:300])
    return updates


async def bind_oauth_tenant(state: str):
    state_record = await base_db.google_oauth_states.find_one_and_delete({
        "state_hash": _state_hash(state),
        "expires_at": {"$gt": datetime.now(timezone.utc)},
    })
    database_name = state_record.get("tenant_database") if state_record else None
    token = set_tenant_database(database_name, state_record.get("tenant_id")) if database_name else None
    try:
        yield state_record
    finally:
        if token is not None:
            reset_tenant_database(token)


@oauth_callback_router.get("/calendar/google/callback")
async def google_calendar_callback(
    state: str, code: str | None = None, error: str | None = None,
    state_record: dict | None = Depends(bind_oauth_tenant),
):
    if not state_record or error or not code:
        return RedirectResponse("/reminders?calendar=error", status_code=303)
    user_id = state_record["user_id"]
    user = await db.users.find_one({"id": user_id, "is_active": True}, {"_id": 0, "id": 1})
    if not user:
        return RedirectResponse("/reminders?calendar=error", status_code=303)
    config = await _oauth_config()
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(GOOGLE_TOKEN, data={
                "client_id": config["client_id"], "client_secret": config["client_secret"],
                "code": code, "grant_type": "authorization_code", "redirect_uri": config["redirect_uri"],
            })
        response.raise_for_status()
        token_data = response.json()
        refresh_token = token_data.get("refresh_token")
        if not refresh_token:
            existing = await db.google_calendar_connections.find_one({"user_id": user_id}, {"_id": 0, "refresh_token_encrypted": 1})
            if existing:
                encrypted = existing["refresh_token_encrypted"]
            else:
                raise RuntimeError("Google did not provide offline calendar access")
        else:
            encrypted = _fernet().encrypt(refresh_token.encode("utf-8")).decode("ascii")
        await db.google_calendar_connections.update_one(
            {"user_id": user_id},
            {"$set": {"user_id": user_id, "refresh_token_encrypted": encrypted, "connected_at": datetime.now(timezone.utc)}},
            upsert=True,
        )
        reminders = await db.reminders.find({"calendar_user_id": user_id, "done": False}, {"_id": 0}).to_list(2000)
        for reminder in reminders:
            updates = await sync_reminder_calendar(reminder, user_id)
            await db.reminders.update_one({"id": reminder["id"]}, {"$set": updates})
        return RedirectResponse("/reminders?calendar=connected", status_code=303)
    except Exception:
        logger.exception("Google Calendar connection failed for CRM user %s", user_id)
        return RedirectResponse("/reminders?calendar=error", status_code=303)


@router.delete("/calendar/google/disconnect")
async def google_calendar_disconnect(user: dict = Depends(current_user)):
    reminders = await db.reminders.find({"calendar_user_id": user["id"], "calendar_event_id": {"$exists": True, "$ne": None}}, {"_id": 0}).to_list(2000)
    for reminder in reminders:
        updates = await sync_reminder_calendar(reminder, user["id"], remove=True)
        await db.reminders.update_one({"id": reminder["id"]}, {"$set": updates})
    await db.google_calendar_connections.delete_one({"user_id": user["id"]})
    await db.reminders.update_many(
        {"calendar_user_id": user["id"]},
        {"$set": {"calendar_sync_status": "not_connected", "calendar_sync_error": ""}, "$unset": {"calendar_event_id": ""}},
    )
    return {"ok": True}


@router.post("/calendar/google/retry/{reminder_id}")
async def retry_reminder_sync(reminder_id: str, user: dict = Depends(current_user)):
    from lib.crud import get_or_404

    reminder = await get_or_404("reminders", reminder_id, "Reminder")
    if reminder.get("calendar_user_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Only the user who connected this reminder can retry its calendar sync")
    updates = await sync_reminder_calendar(reminder, user["id"])
    await db.reminders.update_one({"id": reminder_id}, {"$set": updates})
    return {"status": updates["calendar_sync_status"]}
