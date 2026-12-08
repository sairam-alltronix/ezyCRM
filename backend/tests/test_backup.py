"""Isolated tests for the administrator JSON export; these never touch MongoDB."""

from datetime import datetime, timezone
import io
import json

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from starlette.datastructures import UploadFile

from lib.auth import admin_user
from routers import backup


class FakeCursor:
    def __init__(self, records):
        self.records = records

    def __aiter__(self):
        self._records = iter(self.records)
        return self

    async def __anext__(self):
        try:
            return next(self._records)
        except StopIteration:
            raise StopAsyncIteration

    async def to_list(self, length):
        return self.records[:length]


class FakeCollection:
    def __init__(self, records=()):
        self.records = list(records)

    def find(self, query, projection=None):
        return FakeCursor(self.records)


class FakeDatabase:
    def __init__(self, collections):
        self.collections = collections

    def __getitem__(self, name):
        return self.collections.setdefault(name, FakeCollection())

    def __getattr__(self, name):
        return self[name]


def test_backup_exports_crm_data_and_preserves_named_collection_keys(monkeypatch):
    now = datetime(2026, 12, 3, tzinfo=timezone.utc)
    fake_db = FakeDatabase({
        "leads": FakeCollection([{"_id": "mongo-lead-key", "id": "lead-1", "company": "Example Ltd", "created_at": now}]),
        "settings": FakeCollection([{"_id": "company", "company_name": "Alltronix"}]),
        "counters": FakeCollection([{"_id": "QT-2627", "seq": 7}]),
        "users": FakeCollection([{
            "_id": "user-db-key", "id": "user-1", "name": "Admin", "email": "admin@example.com",
            "role": "admin", "is_active": True, "created_at": now, "last_login_at": now,
            "password_hash": "must-not-be-exported",
        }]),
    })
    monkeypatch.setattr(backup, "db", fake_db)
    app = FastAPI()
    app.include_router(backup.router, prefix="/api")
    app.dependency_overrides[admin_user] = lambda: {"id": "user-1", "role": "admin"}

    with TestClient(app) as client:
        response = client.get("/api/backup/export")

    assert response.status_code == 200
    data = response.json()
    assert data["format"] == "bizaxis-crm-backup"
    assert data["format_version"] == 1
    assert data["collections"]["leads"][0]["id"] == "lead-1"
    assert "_id" not in data["collections"]["leads"][0]
    assert data["collections"]["settings"][0]["_key"] == "company"
    assert data["collections"]["counters"][0]["_key"] == "QT-2627"
    exported_user = data["collections"]["users"][0]
    assert exported_user["email"] == "admin@example.com"
    assert "password_hash" not in exported_user
    assert "sessions" not in data["collections"]


def test_backup_export_router_requires_admin(monkeypatch):
    from fastapi import HTTPException

    async def deny_non_admin():
        raise HTTPException(status_code=403, detail="Administrator access required")

    app = FastAPI()
    app.include_router(backup.router, prefix="/api")
    app.dependency_overrides[admin_user] = deny_non_admin

    with TestClient(app) as client:
        response = client.get("/api/backup/export")

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_backup_validation_accepts_versioned_export_and_reports_collection_counts():
    from routers.backup import BACKUP_COLLECTIONS, _read_backup

    collections = {name: [] for name in BACKUP_COLLECTIONS}
    collections["leads"] = [{"id": "lead-1"}]
    payload = {"format": "bizaxis-crm-backup", "format_version": 1, "collections": collections}
    uploaded = UploadFile(filename="crm.json", file=io.BytesIO(json.dumps(payload).encode()))
    result = await _read_backup(uploaded)
    assert len(result["collections"]["leads"]) == 1


@pytest.mark.asyncio
async def test_backup_validation_migrates_older_exports_without_invoice_collection():
    from routers.backup import BACKUP_COLLECTIONS, _read_backup

    collections = {name: [] for name in BACKUP_COLLECTIONS if name != "invoices"}
    payload = {"format": "bizaxis-crm-backup", "format_version": 1, "collections": collections}
    uploaded = UploadFile(filename="older-crm.json", file=io.BytesIO(json.dumps(payload).encode()))

    result = await _read_backup(uploaded)

    assert result["collections"]["invoices"] == []


@pytest.mark.asyncio
async def test_backup_validation_rejects_wrong_format():
    from routers.backup import _read_backup

    uploaded = UploadFile(filename="wrong.json", file=io.BytesIO(b'{"format":"other"}'))
    with pytest.raises(HTTPException) as error:
        await _read_backup(uploaded)
    assert error.value.status_code == 400
