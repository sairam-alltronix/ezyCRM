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
from lib.auth import COOKIE_SECURE, current_user  # noqa: E402
from lib.crud import migrate_company_master, migrate_customer_keys, migrate_customer_links, reset_request_user, set_request_user  # noqa: E402
from lib.db import client, db, ensure_indexes  # noqa: E402
from routers import audit, attachments, auth, backup, catalog, customers, leads, projects, quotes, documents, deliveries, reminders, overview, google_calendar, configuration, rmas, report_exports, invoices, automation, recycle_bin, woocommerce, ai, tenders  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    automation_task = None
    await migrate_customer_keys()
    await migrate_company_master()
    await ensure_indexes()
    director = await db.users.find_one({"role": "admin"}, {"_id": 0, "id": 1})
    if director:
        for collection in ("leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries", "rmas", "invoices", "reminders", "customers", "brands", "products", "tenders"):
            await db[collection].update_many(
                {"owner_id": {"$exists": False}}, {"$set": {"owner_id": director["id"]}}
            )
    # Older reminders do not have an actor id, so assign them to the workspace owner
    # before Calendar sync is enabled. New reminders store the actual creating user.
    await db.reminders.update_many(
        {"calendar_user_id": {"$exists": False}, "owner_id": {"$exists": True, "$ne": None}},
        [{"$set": {"calendar_user_id": "$owner_id", "calendar_sync_status": {"$ifNull": ["$calendar_sync_status", "not_connected"]}}}],
    )
    await migrate_customer_links()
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
