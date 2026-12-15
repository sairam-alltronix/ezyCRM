"""Resolve Product Managers responsible for products used in CRM records."""

import logging
from html import escape

from lib.db import db
from lib.email import send_email
from models.catalog import normalized
from models.crm import TaskNotification

logger = logging.getLogger(__name__)


async def product_managers_for_lines(lines: list[dict]) -> list[dict]:
    """Return active Product Managers for catalog products or brands in line items/BOMs."""
    product_ids: set[str] = set()
    part_numbers: set[str] = set()
    brand_keys: set[str] = set()

    def collect(line: dict) -> None:
        if line.get("product_id"):
            product_ids.add(str(line["product_id"]))
        if line.get("part_number"):
            part_numbers.add(str(line["part_number"]).strip())
        if line.get("brand"):
            brand_keys.add(normalized(str(line["brand"])))

    for line in lines:
        collect(line)
        for component in line.get("bom_components", []) or []:
            collect(component)

    clauses = []
    if product_ids:
        clauses.append({"id": {"$in": list(product_ids)}})
    if part_numbers:
        clauses.extend([
            {"part_no_key": {"$in": [normalized(value) for value in part_numbers]}},
            {"part_no": {"$in": list(part_numbers)}},
        ])
    products = await db.products.find({"$or": clauses} if clauses else {"id": "__no_matching_product__"}, {"_id": 0, "brand_id": 1}).to_list(10000)
    brand_ids = {str(product["brand_id"]) for product in products if product.get("brand_id")}
    if brand_keys:
        brands_by_name = await db.brands.find({"name_key": {"$in": list(brand_keys)}}, {"_id": 0, "id": 1}).to_list(5000)
        brand_ids.update(brand["id"] for brand in brands_by_name)
    if not brand_ids:
        return []

    brands = await db.brands.find({"id": {"$in": list(brand_ids)}}, {"_id": 0, "product_manager_id": 1}).to_list(5000)
    manager_ids = {brand["product_manager_id"] for brand in brands if brand.get("product_manager_id")}
    if not manager_ids:
        return []
    users = await db.users.find(
        {"id": {"$in": list(manager_ids)}, "role": "manager", "manager_type": "product", "is_active": True},
        {"_id": 0, "id": 1, "name": 1, "email": 1},
    ).to_list(1000)
    return sorted(users, key=lambda user: user.get("name", "").casefold())


async def add_project_product_managers(project: dict, managers: list[dict], actor_name: str = "A teammate", exclude_ids: set[str] | None = None) -> tuple[dict, list[str]]:
    """Attach product owners to a project's team and notify newly added collaborators."""
    before_ids = set(project.get("team_member_ids", []))
    manager_ids = {manager["id"] for manager in managers}
    team_ids = list(dict.fromkeys([*project.get("team_member_ids", []), *sorted(manager_ids)]))
    if team_ids != project.get("team_member_ids", []):
        await db.projects.update_one({"id": project["id"]}, {"$set": {"team_member_ids": team_ids}})
        updated_project = {**project, "team_member_ids": team_ids}
        from lib.crud import audit_updated
        await audit_updated("projects", project, updated_project, "product_manager_added_for_brand_products")
        project = updated_project
    added = manager_ids - before_ids - (exclude_ids or set())
    if added:
        from lib.task_notifications import notify_project_assigned
        for recipient_id in added:
            await notify_project_assigned(project, recipient_id, actor_name)
    return project, sorted(manager_ids)


async def notify_product_collaboration(entity_type: str, entity_id: str, entity_label: str, recipient_ids: list[str], actor_name: str, exclude_ids: set[str] | None = None) -> None:
    """Send in-app and email notifications when a Product Manager joins an entity."""
    recipients = await db.users.find(
        {"id": {"$in": list(set(recipient_ids) - (exclude_ids or set()))}, "role": "manager", "manager_type": "product", "is_active": True},
        {"_id": 0, "id": 1, "email": 1, "name": 1},
    ).to_list(1000)
    for recipient in recipients:
        await db.task_notifications.insert_one(TaskNotification(
            notification_type="product_collaboration",
            recipient_id=recipient["id"],
            collaboration_entity_type=entity_type,
            collaboration_entity_id=entity_id,
            collaboration_entity_label=entity_label,
            task_title="You were added because this record uses a product from your brand.",
            assigned_by_name=actor_name or "EzyCRM",
        ).model_dump())
        if recipient.get("email"):
            safe_label = escape(entity_label)
            try:
                await send_email(
                    to=recipient["email"],
                    subject=f"EzyCRM product collaboration: {entity_label}",
                    html=f"<p>Hello {escape(recipient.get('name', ''))},</p><p>{escape(actor_name or 'A teammate')} included a product owned by your brand in this {escape(entity_type)} record:</p><h3>{safe_label}</h3><p>Open EzyCRM to review the linked product and record.</p>",
                )
            except Exception:
                logger.exception("Could not email product collaboration notice to %s", recipient["id"])

