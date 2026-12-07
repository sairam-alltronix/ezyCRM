import pytest

from routers import google_calendar


def test_calendar_event_uses_application_timezone_and_mobile_popup(monkeypatch):
    monkeypatch.setenv("APP_TZ", "Asia/Kolkata")
    event = google_calendar._event_payload({
        "id": "reminder-1", "title": "Call customer", "due_date": "2026-12-08", "due_time": "09:30",
        "entity_type": "quote", "entity_label": "QT2627-0812XXXX · Bharat Electronics Ltd", "notes": "Discuss pricing",
    })
    assert event["start"] == {"dateTime": "2026-12-08T09:30:00+05:30", "timeZone": "Asia/Kolkata"}
    assert event["end"]["dateTime"] == "2026-12-08T09:45:00+05:30"
    assert event["reminders"]["overrides"] == [{"method": "popup", "minutes": 10}]
    assert "QT2627" in event["description"]


@pytest.mark.asyncio
async def test_unconnected_user_keeps_reminder_without_calendar_failure(monkeypatch):
    class Connections:
        async def find_one(self, query, projection):
            assert query == {"user_id": "user-1"}
            return None

    monkeypatch.setattr(google_calendar, "db", type("DB", (), {"google_calendar_connections": Connections()})())
    result = await google_calendar.sync_reminder_calendar({"id": "r-1"}, "user-1")
    assert result == {"calendar_user_id": "user-1", "calendar_sync_status": "not_connected", "calendar_sync_error": ""}


@pytest.mark.asyncio
async def test_connected_user_creates_calendar_event_and_records_event_id(monkeypatch):
    class Connections:
        async def find_one(self, query, projection):
            return {"_id": "connection"}

    class Response:
        status_code = 200

        def json(self):
            return {"id": "google-event-1"}

        def raise_for_status(self):
            return None

    async def event_request(user_id, method, event_id, payload=None):
        assert user_id == "user-2"
        assert method == "POST"
        assert event_id is None
        assert payload["summary"] == "Call customer"
        return Response()

    monkeypatch.setattr(google_calendar, "db", type("DB", (), {"google_calendar_connections": Connections()})())
    monkeypatch.setattr(google_calendar, "_event_request", event_request)
    result = await google_calendar.sync_reminder_calendar(
        {"id": "r-2", "title": "Call customer", "due_date": "2026-12-08", "due_time": "09:00", "entity_type": "general"},
        "user-2",
    )
    assert result["calendar_event_id"] == "google-event-1"
    assert result["calendar_sync_status"] == "synced"
