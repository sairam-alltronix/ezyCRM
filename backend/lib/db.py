"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=5000)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [IndexModel([("timestamp", DESCENDING)], name="timestamp_desc")],
}
for _coll in ("leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries", "rmas", "invoices", "tenders"):
    INDEXES[_coll] = [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
        IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_created_desc"),
    ]
    if _coll not in ("leads", "projects", "rmas"):
        INDEXES[_coll].append(IndexModel([("project_id", ASCENDING), ("created_at", DESCENDING)], name="project_created"))
    INDEXES[_coll].append(IndexModel([("customer_id", ASCENDING), ("owner_id", ASCENDING)], name="customer_owner"))
INDEXES["leads"].append(IndexModel(
    [("external_source", ASCENDING), ("external_id", ASCENDING)],
    name="lead_external_source_id_unique", unique=True,
    partialFilterExpression={"external_source": {"$type": "string"}, "external_id": {"$type": "string"}},
))
INDEXES["invoices"].extend([
    IndexModel([("owner_id", ASCENDING), ("invoice_date", DESCENDING)], name="owner_invoice_date"),
    IndexModel([("number", ASCENDING)], name="invoice_number_unique", unique=True),
    IndexModel([("owner_id", ASCENDING), ("project_id", ASCENDING), ("invoice_date", DESCENDING)], name="owner_project_invoice_date"),
])
INDEXES["attachments"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING), ("entity_type", ASCENDING), ("entity_id", ASCENDING), ("created_at", DESCENDING)], name="owner_entity_created"),
]
INDEXES["brands"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
    IndexModel([("owner_id", ASCENDING), ("name_key", ASCENDING)], name="brand_name_unique", unique=True),
]
INDEXES["customers"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
    IndexModel([("customer_number", ASCENDING)], name="customer_number_unique", unique=True, sparse=True),
    IndexModel([("owner_id", ASCENDING), ("source_lead_id", ASCENDING)], name="customer_source_lead_unique", unique=True, partialFilterExpression={"source_lead_id": {"$type": "string"}}),
    IndexModel([("owner_id", ASCENDING), ("company_id", ASCENDING)], name="customer_company"),
    IndexModel([("updated_at", DESCENDING)], name="customer_updated_desc"),
]
INDEXES["companies"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
    IndexModel([("name_key", ASCENDING)], name="company_name_unique", unique=True),
    IndexModel([("company_number", ASCENDING)], name="company_number_unique", unique=True, sparse=True),
]
INDEXES["products"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
    IndexModel([("owner_id", ASCENDING), ("part_no_key", ASCENDING)], name="part_no_unique", unique=True),
    IndexModel([("brand_id", ASCENDING), ("model_no", ASCENDING)], name="brand_model"),
]
INDEXES["reminders"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING)], name="owner_scope"),
    IndexModel([("done", ASCENDING), ("due_date", ASCENDING)], name="done_due"),
    IndexModel([("entity_id", ASCENDING)], name="entity_id"),
    IndexModel([("automation_key", ASCENDING)], name="automation_key_unique", unique=True, partialFilterExpression={"automation_key": {"$type": "string"}}),
    IndexModel([("assigned_to_id", ASCENDING), ("due_date", ASCENDING)], name="assignee_due"),
]
INDEXES["task_notifications"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("recipient_id", ASCENDING), ("created_at", DESCENDING)], name="recipient_recent"),
    IndexModel([("recipient_id", ASCENDING), ("read_at", ASCENDING), ("dismissed", ASCENDING)], name="recipient_unread"),
]
INDEXES["users"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("manager_id", ASCENDING), ("role", ASCENDING)], name="manager_team"),
    IndexModel([("email", ASCENDING)], name="email_unique", unique=True),
    IndexModel(
        [("_initial_admin", ASCENDING)],
        name="initial_admin_once",
        unique=True,
        partialFilterExpression={"_initial_admin": True},
    ),
]
INDEXES["audit_logs"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_recent"),
    IndexModel([("actor_id", ASCENDING), ("created_at", DESCENDING)], name="actor_recent"),
    IndexModel([("entity_type", ASCENDING), ("entity_id", ASCENDING), ("created_at", DESCENDING)], name="entity_history"),
]
INDEXES["recycle_bin"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("owner_id", ASCENDING), ("deleted_at", DESCENDING)], name="owner_deleted_at"),
    IndexModel([("expires_at", ASCENDING)], name="expires_at"),
]
INDEXES["sessions"] = [
    IndexModel([("token_hash", ASCENDING)], name="token_hash_unique", unique=True),
    IndexModel([("expires_at", ASCENDING)], name="session_expiry", expireAfterSeconds=0),
    IndexModel([("user_id", ASCENDING)], name="user_sessions"),
]
INDEXES["google_oauth_states"] = [
    IndexModel([("state_hash", ASCENDING)], name="state_hash_unique", unique=True),
    IndexModel([("expires_at", ASCENDING)], name="google_state_expiry", expireAfterSeconds=0),
]
INDEXES["google_calendar_connections"] = [
    IndexModel([("user_id", ASCENDING)], name="google_calendar_user_unique", unique=True),
]
INDEXES["login_attempts"] = [
    IndexModel([("expires_at", ASCENDING)], name="attempt_expiry", expireAfterSeconds=0),
]
INDEXES["activation_tokens"] = [
    IndexModel([("token_hash", ASCENDING)], name="activation_token_unique", unique=True),
    IndexModel([("user_id", ASCENDING)], name="activation_user"),
    IndexModel([("expires_at", ASCENDING)], name="activation_expiry", expireAfterSeconds=0),
]
INDEXES["password_reset_tokens"] = [
    IndexModel([("token_hash", ASCENDING)], name="password_reset_token_unique", unique=True),
    IndexModel([("user_id", ASCENDING)], name="password_reset_user"),
    IndexModel([("expires_at", ASCENDING)], name="password_reset_expiry", expireAfterSeconds=0),
]
INDEXES["signup_requests"] = [
    IndexModel([("id", ASCENDING)], name="id", unique=True),
    IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="signup_status_created"),
    IndexModel(
        [("email", ASCENDING)], name="pending_signup_email_unique", unique=True,
        partialFilterExpression={"status": "pending"},
    ),
]
INDEXES["ai_user_credentials"] = [
    IndexModel([("user_id", ASCENDING)], name="ai_credential_user_unique", unique=True),
]
INDEXES["ai_usage"] = [
    IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="ai_usage_user_recent"),
    IndexModel([("created_at", DESCENDING)], name="ai_usage_recent"),
]


async def ensure_indexes() -> None:
    # Allow multiple customer/contact records under the same company and division.
    try:
        existing_customer_indexes = await db.customers.index_information()
        if "customer_company_unique" in existing_customer_indexes:
            await db.customers.drop_index("customer_company_unique")
    except Exception as exc:
        logger.error("ensure_indexes(customers.legacy_company_unique): %s", exc)
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                name = model.document["name"]
                existing = await db[collection].index_information()
                if name in existing:
                    old_index = existing[name]
                    old_key = list(old_index.get("key", []))
                    new_key = list(model.document["key"].items())
                    # `create_indexes` does not update an existing index when its key
                    # matches but its options changed. Compare uniqueness and partial
                    # filters too, so stale indexes (including the legacy unconditional
                    # reminder automation_key index) are replaced on startup.
                    option_names = ("unique", "sparse", "expireAfterSeconds", "partialFilterExpression")
                    options_match = all(
                        (bool(old_index.get(option)) == bool(model.document.get(option)))
                        if option in ("unique", "sparse")
                        else old_index.get(option) == model.document.get(option)
                        for option in option_names
                    )
                    if old_key != new_key or not options_match:
                        logger.info("ensure_indexes(%s.%s): rebuilding index to match configured key/options", collection, name)
                        await db[collection].drop_index(name)
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
