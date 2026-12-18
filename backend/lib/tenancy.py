"""Tenant database provisioning and one-time migration of the original workspace."""

import logging
import re
import uuid
from datetime import datetime, timezone

from pymongo import UpdateOne

from lib.db import BASE_DB_NAME, base_db, client, platform_db, tenant_database_name, ensure_indexes, ensure_platform_indexes
from models.tenancy import CRM_MODULES

logger = logging.getLogger(__name__)
TENANT_MIGRATION_MARKER = "legacy_workspace_migrated"


def _platform_admin_record(user: dict) -> dict:
    """Copy credentials to the platform store without coupling its identity to a tenant."""
    record = {key: value for key, value in user.items() if key != "_id"}
    record.update({"platform_admin": True, "tenant_id": None, "enabled_modules": [], "manager_id": None, "manager_type": "sales"})
    return record


async def migrate_platform_admins() -> None:
    """Move platform identities, sessions, tenant registry, and audit history to platform DB."""
    await ensure_platform_indexes()
    for collection in ("tenants", "platform_audit_logs"):
        cursor = base_db[collection].find({}, {"_id": 0})
        while True:
            rows = await cursor.to_list(length=500)
            if not rows:
                break
            for row in rows:
                await platform_db[collection].update_one({"id": row["id"]}, {"$setOnInsert": row}, upsert=True)
    legacy_admins = await base_db.users.find({"platform_admin": True}, {"_id": 0}).to_list(1000)
    for user in legacy_admins:
        await platform_db.platform_admins.update_one(
            {"id": user["id"]}, {"$setOnInsert": _platform_admin_record(user)}, upsert=True
        )
    sessions_migrated = await platform_db.platform_metadata.find_one({"_id": "legacy_sessions_migrated"}, {"_id": 1})
    if not sessions_migrated:
        legacy_sessions = await base_db.platform_sessions.find({}, {"_id": 0}).to_list(5000)
        for session in legacy_sessions:
            await platform_db.platform_sessions.update_one(
                {"token_hash": session["token_hash"]}, {"$setOnInsert": session}, upsert=True
            )
        await platform_db.platform_metadata.update_one(
            {"_id": "legacy_sessions_migrated"}, {"$setOnInsert": {"completed_at": datetime.now(timezone.utc)}}, upsert=True
        )
    if legacy_admins or await platform_db.platform_admins.count_documents({}):
        await platform_db.platform_metadata.update_one(
            {"_id": "initial_admin_bootstrap"}, {"$setOnInsert": {"completed_at": datetime.now(timezone.utc)}}, upsert=True
        )
    if legacy_admins:
        await base_db.users.update_many({"platform_admin": True}, {"$unset": {"platform_admin": ""}})


async def provision_tenant(name: str, *, status: str = "active", plan_name: str = "Standard", modules: list[str] | None = None, tenant_id: str | None = None) -> dict:
    tenant_id = tenant_id or str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    database_name = tenant_database_name(tenant_id)
    clean_name = re.sub(r"\s+", " ", name).strip()
    tenant = {
        "id": tenant_id,
        "name": clean_name,
        "name_key": clean_name.casefold(),
        "database_name": database_name,
        "plan_name": plan_name,
        "status": status,
        "modules": list(dict.fromkeys(modules if modules is not None else CRM_MODULES)),
        "created_at": now,
        "updated_at": now,
        "migrated_from_database": False,
    }
    return tenant


async def create_first_workspace_for_user(user: dict, name: str = "Alltronix") -> dict:
    """Create an isolated tenant after first-run setup on a fresh installation."""
    existing = await platform_db.tenants.find_one({"id": user.get("tenant_id")}, {"_id": 0}) if user.get("tenant_id") else None
    if existing:
        return existing
    tenant = await provision_tenant(name)
    tenant["legacy_default"] = True
    await platform_db.tenants.insert_one(tenant)
    await base_db.users.update_one({"id": user["id"]}, {
        "$set": {"tenant_id": tenant["id"], "enabled_modules": tenant["modules"]},
        "$unset": {"platform_admin": ""},
    })
    user.update({"tenant_id": tenant["id"], "enabled_modules": tenant["modules"], "platform_admin": False})
    await ensure_platform_indexes()
    await platform_db.platform_admins.update_one(
        {"id": user["id"]}, {"$setOnInsert": _platform_admin_record(user)}, upsert=True
    )
    await platform_db.platform_metadata.update_one(
        {"_id": "initial_admin_bootstrap"}, {"$setOnInsert": {"completed_at": datetime.now(timezone.utc)}}, upsert=True
    )
    target = client[tenant["database_name"]]
    await target.settings.replace_one({"_id": "company"}, {"_id": "company", "company_name": name}, upsert=True)
    await target.settings.replace_one({"_id": "integrations"}, {"_id": "integrations", "values": {}}, upsert=True)
    await target[TENANT_MIGRATION_MARKER].replace_one({"_id": "complete"}, {"_id": "complete", "source": "fresh_setup"}, upsert=True)
    await ensure_indexes(target)
    await platform_db.tenants.update_one({"id": tenant["id"]}, {"$set": {"migrated_from_database": True}})
    return tenant


async def migrate_default_workspace() -> dict | None:
    """Copy the existing single-company database into its isolated first tenant."""
    admins = await base_db.users.find({"role": "admin"}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    if not admins:
        return None
    tenant = await platform_db.tenants.find_one({"legacy_default": True}, {"_id": 0})
    if not tenant:
        settings = await base_db.settings.find_one({"_id": "company"}, {"_id": 0, "company_name": 1}) or {}
        tenant = await provision_tenant(settings.get("company_name") or "Alltronix")
        tenant["legacy_default"] = True
        await platform_db.tenants.insert_one(tenant)

    # Keep the first-install Platform Admin identity separate from the tenant admin.
    first_admin = admins[0]
    await ensure_platform_indexes()
    bootstrap_state = await platform_db.platform_metadata.find_one({"_id": "initial_admin_bootstrap"}, {"_id": 1})
    if await platform_db.platform_admins.count_documents({}) == 0 and not bootstrap_state:
        await platform_db.platform_admins.update_one(
            {"id": first_admin["id"]}, {"$setOnInsert": _platform_admin_record(first_admin)}, upsert=True
        )
        await platform_db.platform_metadata.update_one(
            {"_id": "initial_admin_bootstrap"}, {"$setOnInsert": {"completed_at": datetime.now(timezone.utc)}}, upsert=True
        )
    await base_db.users.update_many({"platform_admin": True}, {"$unset": {"platform_admin": ""}})
    await base_db.users.update_many(
        {"tenant_id": {"$exists": False}},
        {"$set": {"tenant_id": tenant["id"], "enabled_modules": tenant["modules"]}},
    )
    target = client[tenant["database_name"]]
    if not tenant.get("migrated_from_database"):
        global_names = {"users", "sessions", "platform_sessions", "login_attempts", "activation_tokens", "password_reset_tokens", "signup_requests", "google_oauth_states", "tenants"}
        for collection_name in await base_db.list_collection_names():
            if collection_name in global_names or collection_name.startswith("system.") or collection_name == TENANT_MIGRATION_MARKER:
                continue
            source = base_db[collection_name]
            destination = target[collection_name]
            cursor = source.find({})
            while True:
                rows = await cursor.to_list(length=500)
                if not rows:
                    break
                # Preserve tenant-side edits if startup retries an interrupted migration.
                operations = [UpdateOne({"_id": row["_id"]}, {"$setOnInsert": row}, upsert=True) for row in rows]
                await destination.bulk_write(operations, ordered=False)
        await target[TENANT_MIGRATION_MARKER].replace_one({"_id": "complete"}, {"_id": "complete", "source": BASE_DB_NAME, "completed_at": datetime.now(timezone.utc)}, upsert=True)
        await platform_db.tenants.update_one({"id": tenant["id"]}, {"$set": {"migrated_from_database": True}})
        logger.info("Migrated the legacy workspace into tenant database %s", tenant["database_name"])
    return tenant
