import pytest
from fastapi import HTTPException

from lib.auth import origin_is_allowed, owner_filter, record_owner_id
from lib import crud
from lib.crud import audit_changes, reset_request_user, scoped_query, set_request_user
from routers.overview import selected_manager_owner


def test_managers_and_coordinators_share_only_their_workspace():
    manager = {"id": "manager-1", "role": "manager"}
    coordinator = {"id": "coordinator-1", "role": "coordinator", "manager_id": "manager-1"}
    other_manager = {"id": "manager-2", "role": "manager"}

    assert owner_filter(manager) == {"owner_id": "manager-1"}
    assert owner_filter(coordinator) == {"owner_id": "manager-1"}
    assert owner_filter(other_manager) == {"owner_id": "manager-2"}
    assert record_owner_id(coordinator) == "manager-1"
    assert owner_filter({"id": "director", "role": "admin"}) == {}


def test_scoped_query_keeps_record_filters_and_director_sees_all():
    token = set_request_user({"id": "manager-1", "role": "manager"})
    try:
        assert scoped_query({"status": "active"}) == {
            "$and": [{"status": "active"}, {"owner_id": "manager-1"}]
        }
    finally:
        reset_request_user(token)


@pytest.mark.asyncio
async def test_only_director_can_select_another_manager_overview():
    with pytest.raises(HTTPException) as error:
        await selected_manager_owner("manager-2", {"id": "manager-1", "role": "manager"})
    assert error.value.status_code == 403


def test_development_accepts_private_lan_frontend_origin_but_production_requires_exact_origin(monkeypatch):
    monkeypatch.setenv("APP_ENV", "development")
    assert origin_is_allowed("http://192.168.4.31:5173", {"http://localhost:5173"})
    assert not origin_is_allowed("http://192.168.4.31:5174", {"http://localhost:5173"})
    assert not origin_is_allowed("https://192.168.4.31:5173", {"http://localhost:5173"})

    monkeypatch.setenv("APP_ENV", "production")
    assert not origin_is_allowed("http://192.168.4.31:5173", {"http://localhost:5173"})
    assert origin_is_allowed("http://localhost:5173", {"http://localhost:5173"})


def test_audit_changes_captures_diffs_and_redacts_secrets():
    changes = audit_changes(
        {"company": "Old name", "password_hash": "old hash", "updated_at": "yesterday"},
        {"company": "New name", "password_hash": "new hash", "updated_at": "today"},
    )
    assert changes == {
        "company": {"from": "Old name", "to": "New name"},
        "password_hash": {"from": "[redacted]", "to": "[redacted]"},
    }

    token = set_request_user({"id": "director", "role": "admin"})
    try:
        assert scoped_query({"status": "active"}) == {"status": "active"}
    finally:
        reset_request_user(token)


@pytest.mark.asyncio
async def test_customer_id_resolution_is_scoped_to_record_owner(monkeypatch):
    class Customers:
        query = None

        async def find_one(self, query, projection):
            self.query = query
            return {"id": "customer-1", "company": "Example Ltd", "company_key": "example ltd"}

    customers = Customers()
    monkeypatch.setattr(crud, "db", type("DB", (), {"customers": customers})())
    assert await crud.resolve_customer_id("Example Ltd", "manager-1", "customer-1") == "customer-1"
    assert {"owner_id": "manager-1"} in customers.query["$and"]


@pytest.mark.asyncio
async def test_customer_id_resolution_rejects_company_mismatch(monkeypatch):
    class Customers:
        async def find_one(self, query, projection):
            return {"id": "customer-1", "company": "Example Ltd", "company_key": "example ltd"}

    monkeypatch.setattr(crud, "db", type("DB", (), {"customers": Customers()})())
    with pytest.raises(HTTPException) as error:
        await crud.resolve_customer_id("Other Ltd", None, "customer-1")
    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_customer_name_without_division_is_not_linked_ambiguously(monkeypatch):
    class Cursor:
        async def to_list(self, length):
            return [{"id": "customer-manufacturing"}, {"id": "customer-defense"}]

    class Customers:
        def find(self, query, projection):
            assert {"company_key": "bharat electronics ltd"} in query["$and"]
            return Cursor()

    monkeypatch.setattr(crud, "db", type("DB", (), {"customers": Customers()})())
    assert await crud.resolve_customer_id("Bharat Electronics Ltd", "manager-1") is None
