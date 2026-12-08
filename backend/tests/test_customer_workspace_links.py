"""Customer links respect workspace access and Director visibility."""

import pytest

from lib import crud


class FakeCustomers:
    def __init__(self):
        self.query = None

    async def find_one(self, query, projection):
        self.query = query
        return {"id": "customer-1", "company": "Acme Ltd", "company_key": "acme ltd"}


@pytest.mark.asyncio
async def test_director_can_link_customer_from_any_manager_workspace(monkeypatch):
    customers = FakeCustomers()
    monkeypatch.setattr(crud.db, "customers", customers)
    token = crud.set_request_user({"id": "director-1", "role": "admin"})
    try:
        result = await crud.resolve_customer_id("Acme Ltd", "manager-1", "customer-1")
    finally:
        crud.reset_request_user(token)

    assert result == "customer-1"
    assert customers.query == {"id": "customer-1"}


@pytest.mark.asyncio
async def test_manager_customer_link_remains_scoped_to_manager_workspace(monkeypatch):
    customers = FakeCustomers()
    monkeypatch.setattr(crud.db, "customers", customers)
    token = crud.set_request_user({"id": "manager-1", "role": "manager"})
    try:
        result = await crud.resolve_customer_id("Acme Ltd", "manager-1", "customer-1")
    finally:
        crud.reset_request_user(token)

    assert result == "customer-1"
    assert customers.query == {
        "$and": [{"owner_id": "manager-1"}, {"id": "customer-1"}]
    }
