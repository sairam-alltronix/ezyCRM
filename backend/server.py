from contextlib import asynccontextmanager
import asyncio
from fastapi import FastAPI, APIRouter, Depends, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.auth import COOKIE_SECURE, current_user, optional_user  # noqa: E402
from lib.crud import migrate_company_master, migrate_customer_keys, migrate_customer_links, reset_request_user, set_request_user  # noqa: E402
from lib.db import client, db, base_db, platform_db, ensure_indexes, ensure_platform_indexes, set_tenant_database, reset_tenant_database  # noqa: E402
from lib.tenancy import migrate_default_workspace, migrate_platform_admins  # noqa: E402
from routers import audit, attachments, auth, backup, catalog, customers, leads, projects, quotes, documents, deliveries, reminders, overview, google_calendar, configuration, rmas, report_exports, invoices, automation, recycle_bin, woocommerce, ai, tenders, platform_admin  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    automation_task = None
    await migrate_customer_keys()
    await migrate_company_master()
    await ensure_indexes(base_db)
    await ensure_platform_indexes()
    await migrate_platform_admins()
    director = await base_db.users.find_one({"role": "admin"}, {"_id": 0, "id": 1})
    if director:
        for collection in ("leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries", "rmas", "invoices", "reminders", "customers", "brands", "products", "tenders"):
            await base_db[collection].update_many(
                {"owner_id": {"$exists": False}}, {"$set": {"owner_id": director["id"]}}
            )
    await migrate_customer_links()
    tenant = await migrate_default_workspace()
    if tenant:
        tenant_database = client[tenant["database_name"]]
        await ensure_indexes(tenant_database)
        token = set_tenant_database(tenant["database_name"], tenant["id"])
        try:
            await db.reminders.update_many(
                {"calendar_user_id": {"$exists": False}, "owner_id": {"$exists": True, "$ne": None}},
                [{"$set": {"calendar_user_id": "$owner_id", "calendar_sync_status": {"$ifNull": ["$calendar_sync_status", "not_connected"]}}}],
            )
        finally:
            reset_tenant_database(token)
    # Older reminders do not have an actor id, so assign them to the workspace owner
    # before Calendar sync is enabled. New reminders store the actual creating user.
    automation_task = asyncio.create_task(automation.automation_loop())
    yield
    if automation_task:
        automation_task.cancel()
        try:
            await automation_task
        except asyncio.CancelledError:
            pass
    client.close()


app = FastAPI(lifespan=lifespan)


@app.middleware("http")
async def prevent_api_caching(request, call_next):
    """Keep authentication and tenant data out of browser and intermediary caches."""
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
    return response


@app.middleware("http")
async def tenant_database_context(request, call_next):
    """Resolve the authenticated company and isolate its CRM collections by database."""
    user = await optional_user(request)
    tenant = await platform_db.tenants.find_one({"id": user.get("tenant_id")}, {"_id": 0}) if user and user.get("tenant_id") else None
    if user and tenant:
        token = set_tenant_database(tenant["database_name"], tenant["id"])
        request.state.tenant = tenant
        try:
            if tenant.get("status") in {"suspended", "cancelled"} and request.url.path not in {"/api/auth/session", "/api/auth/login", "/api/auth/logout"} and not request.url.path.startswith(("/api/platform/", "/api/auth/workspace/")):
                from fastapi.responses import JSONResponse
                return JSONResponse({"detail": "This company workspace is currently suspended. Contact your platform administrator."}, status_code=403)
            if request.url.path.startswith("/api/"):
                module = _module_for_api_path(request.url.path)
                if module and module not in tenant.get("modules", []):
                    from fastapi.responses import JSONResponse
                    return JSONResponse({"detail": f"The {module.replace('_', ' ')} module is not enabled for this company workspace."}, status_code=403)
            response = await call_next(request)
            return response
        finally:
            reset_tenant_database(token)
    request.state.tenant = tenant
    return await call_next(request)


def _module_for_api_path(path: str) -> str | None:
    mappings = (
        ("/api/auth/users", "users"), ("/api/auth/signup-requests", "users"),
        ("/api/auth/salespeople", "users"), ("/api/auth/reporting-manager", "users"),
        ("/api/dashboard", "overview"), ("/api/overview", "overview"), ("/api/analytics", "analytics"), ("/api/ai", "ai"),
        ("/api/operational-settings", "settings"), ("/api/integrations", "settings"),
        ("/api/automation", "reminders"), ("/api/calendar/google", "reminders"),
        ("/api/leads/read-business-card", "business_card_scanning"), ("/api/leads/expos", "business_card_scanning"),
        ("/api/leads", "leads"), ("/api/customers", "contacts"), ("/api/companies", "contacts"),
        ("/api/projects", "projects"), ("/api/tenders", "tenders"), ("/api/quotes", "quotes"),
        ("/api/products", "product_master"), ("/api/brands", "product_master"), ("/api/vendors", "product_master"), ("/api/product-categories", "product_master"),
        ("/api/proforma-invoices", "customer_pi"), ("/api/invoices", "customer_pi"), ("/api/purchase-orders", "oem_po"),
        ("/api/rmas", "rma"), ("/api/deliveries", "deliveries"), ("/api/reminders", "reminders"),
        ("/api/notifications", "reminders"), ("/api/google-calendar", "reminders"), ("/api/reports", "reports"),
        ("/api/export", "reports"), ("/api/settings", "settings"), ("/api/backup", "settings"),
        ("/api/recycle-bin", "settings"), ("/api/audit-logs", "settings"),
    )
    for prefix, module in mappings:
        if path == prefix or path.startswith(prefix + "/"):
            return module
    return None

APP_ENV = os.environ.get("APP_ENV", "development").strip().lower()
default_origins = "" if APP_ENV == "production" else "http://localhost:5173,http://127.0.0.1:5173"
CORS_ORIGINS = [origin.strip().rstrip("/") for origin in os.environ.get("CORS_ORIGINS", default_origins).split(",") if origin.strip()]
if "*" in CORS_ORIGINS:
    raise RuntimeError("CORS_ORIGINS must list explicit origins; wildcard origins are not supported")
if APP_ENV == "production" and not COOKIE_SECURE:
    raise RuntimeError("COOKIE_SECURE=true is required when APP_ENV=production")
if APP_ENV == "production" and not CORS_ORIGINS:
    raise RuntimeError("Set CORS_ORIGINS to the exact production frontend origin(s)")
if APP_ENV == "production" and not os.environ.get("RECAPTCHA_SECRET_KEY", "").strip():
    raise RuntimeError("RECAPTCHA_SECRET_KEY is required when APP_ENV=production")
DEV_LAN_ORIGIN_REGEX = (
    r"^http://(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):5173$"
)


@app.get("/healthz", include_in_schema=False)
async def healthz():
    """Readiness probe that verifies MongoDB is reachable without exposing configuration."""
    try:
        await client.admin.command("ping")
    except Exception as exc:
        logging.getLogger(__name__).warning("Readiness check failed: MongoDB ping failed")
        raise HTTPException(status_code=503, detail="CRM database unavailable") from exc
    return {"status": "ok", "database": "ok"}

# Every route lives under /api
async def bind_crm_user(user=Depends(current_user)):
    token = set_request_user(user)
    try:
        yield
    finally:
        reset_request_user(token)


api_router = APIRouter(prefix="/api", dependencies=[Depends(bind_crm_user)])


@api_router.get("/")
async def root():
    return {"message": "EzyCRM API"}


for r in (overview, leads, projects, quotes, documents, deliveries, rmas, reminders, catalog, customers, audit, attachments, backup, google_calendar, configuration, report_exports, invoices, automation, recycle_bin, ai, tenders):
    api_router.include_router(r.router)

# Include the router in the main app
app.include_router(api_router)
# Platform administration uses a dedicated cookie and must not inherit the
# workspace router's bind_crm_user dependency.
app.include_router(platform_admin.router, prefix="/api")
# WooCommerce callbacks are public endpoints protected by the webhook's HMAC signature, not CRM cookies.
app.include_router(woocommerce.router, prefix="/api")
app.include_router(auth.router, prefix="/api/auth")
app.include_router(google_calendar.oauth_callback_router, prefix="/api")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=DEV_LAN_ORIGIN_REGEX if APP_ENV != "production" else None,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)
