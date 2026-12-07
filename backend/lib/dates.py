"""Server-side date helpers. The pod clock is UTC — anchor "today" here, never in the browser."""

import os
from datetime import datetime, timezone
from zoneinfo import ZoneInfo


def today_iso(tz: str | None = None) -> str:
    """Today's date as YYYY-MM-DD in `tz` (default: APP_TZ env, else India time)."""
    zone = tz or os.environ.get("APP_TZ", "Asia/Kolkata")
    # UTC is available from the standard library on Windows, where the IANA
    # timezone database may not be installed in a fresh Python environment.
    tzinfo = timezone.utc if zone in {"UTC", "Etc/UTC", "GMT"} else ZoneInfo(zone)
    return datetime.now(tzinfo).strftime("%Y-%m-%d")
