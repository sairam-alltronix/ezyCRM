from __future__ import annotations

from collections import defaultdict
from typing import Any


def customer_order_amount(record: dict[str, Any]) -> float:
    """Return the customer order amount, preferring an explicitly entered OA/SO value."""
    return float(record.get("oa_amount") or record.get("amount") or 0)


def selected_customer_orders(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Avoid double counting PI and OA records linked to one quote; prefer the OA/SO record."""
    active = [record for record in records if record.get("status") != "cancelled"]
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    selected: list[dict[str, Any]] = []
    for record in active:
        quote_id = record.get("quote_id")
        if quote_id:
            grouped[quote_id].append(record)
        else:
            selected.append(record)
    for group in grouped.values():
        group.sort(key=lambda record: (
            record.get("document_type") == "oa",
            float(record.get("oa_amount") or 0) > 0,
            str(record.get("created_at") or ""),
        ))
        selected.append(group[-1])
    return selected


def customer_order_amounts_by_quote(records: list[dict[str, Any]]) -> dict[str, float]:
    return {
        str(record["quote_id"]): customer_order_amount(record)
        for record in selected_customer_orders(records)
        if record.get("quote_id")
    }
