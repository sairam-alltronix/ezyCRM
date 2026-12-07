"""Readiness endpoint tests use a mocked Mongo client and never access a database."""

from fastapi.testclient import TestClient

import server


class FakeAdmin:
    def __init__(self, error=None):
        self.error = error
        self.commands = []

    async def command(self, name):
        self.commands.append(name)
        if self.error:
            raise self.error
        return {"ok": 1}


class FakeMongoClient:
    def __init__(self, error=None):
        self.admin = FakeAdmin(error)


def test_healthz_reports_ready_when_mongodb_ping_succeeds(monkeypatch):
    fake_client = FakeMongoClient()
    monkeypatch.setattr(server, "client", fake_client)

    response = TestClient(server.app).get("/healthz")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}
    assert fake_client.admin.commands == ["ping"]


def test_healthz_reports_unavailable_when_mongodb_ping_fails(monkeypatch):
    fake_client = FakeMongoClient(error=RuntimeError("internal connection detail"))
    monkeypatch.setattr(server, "client", fake_client)

    response = TestClient(server.app).get("/healthz")

    assert response.status_code == 503
    assert response.json() == {"detail": "CRM database unavailable"}