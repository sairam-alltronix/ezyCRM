"""Encrypted storage and environment fallbacks for external service configuration."""

import os

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

from lib.db import db


def _fernet() -> Fernet:
    key = os.environ.get("APP_CONFIG_ENCRYPTION_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=503, detail="Set APP_CONFIG_ENCRYPTION_KEY on the server before saving service passwords or OAuth secrets")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise HTTPException(status_code=503, detail="APP_CONFIG_ENCRYPTION_KEY must be a valid Fernet key") from exc


def _encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode("utf-8")).decode("ascii")


def _decrypt(value: str) -> str:
    if not value:
        return ""
    try:
        return _fernet().decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeEncodeError) as exc:
        raise HTTPException(status_code=503, detail="Saved integration secret could not be decrypted; check the server APP_CONFIG_ENCRYPTION_KEY") from exc


def _environment_defaults() -> dict[str, object]:
    try:
        port = int(os.environ.get("SMTP_PORT", "587"))
    except ValueError:
        port = 587
    username = os.environ.get("SMTP_USERNAME", "")
    return {
        "smtp_host": os.environ.get("SMTP_HOST", "").strip(),
        "smtp_port": port,
        "smtp_username": username,
        "smtp_from_address": os.environ.get("SMTP_FROM_ADDRESS", username).strip(),
        "smtp_use_ssl": os.environ.get("SMTP_USE_SSL", "false").lower() in {"1", "true", "yes"},
        "smtp_reply_to": os.environ.get("EMAIL_REPLY_TO", "").strip(),
        "email_from_name": os.environ.get("EMAIL_FROM_NAME", "EzyCRM").strip(),
        "smtp_password": os.environ.get("SMTP_PASSWORD", ""),
        "google_client_id": os.environ.get("GOOGLE_CLIENT_ID", "").strip(),
        "google_client_secret": os.environ.get("GOOGLE_CLIENT_SECRET", ""),
        "google_redirect_uri": os.environ.get("GOOGLE_REDIRECT_URI", "").strip(),
        "woocommerce_lead_owner_id": os.environ.get("WOOCOMMERCE_LEAD_OWNER_ID", "").strip(),
        "woocommerce_webhook_secret": os.environ.get("WOOCOMMERCE_WEBHOOK_SECRET", ""),
    }


async def load_integration_config() -> dict[str, object]:
    """Return effective values: saved database config takes precedence over env defaults."""
    defaults = _environment_defaults()
    record = await db.settings.find_one({"_id": "integrations"}, {"_id": 0}) or {}
    saved = record.get("values", {})
    config = {key: saved.get(key, value) for key, value in defaults.items() if not key.endswith("_password") and not key.endswith("_secret")}
    for field, encrypted_key in (
        ("smtp_password", "smtp_password_encrypted"),
        ("google_client_secret", "google_client_secret_encrypted"),
        ("woocommerce_webhook_secret", "woocommerce_webhook_secret_encrypted"),
    ):
        config[field] = _decrypt(saved[encrypted_key]) if encrypted_key in saved else defaults[field]
    return config


async def get_integration_status() -> dict[str, object]:
    config = await load_integration_config()
    try:
        _fernet()
        encryption_ready = True
    except HTTPException:
        encryption_ready = False
    return {
        **{key: value for key, value in config.items() if key not in {"smtp_password", "google_client_secret", "woocommerce_webhook_secret"}},
        "smtp_password_configured": bool(config["smtp_password"]),
        "google_client_secret_configured": bool(config["google_client_secret"]),
        "woocommerce_webhook_secret_configured": bool(config["woocommerce_webhook_secret"]),
        "encryption_key_configured": encryption_ready,
        "smtp_configured": bool(config["smtp_host"] and config["smtp_from_address"]),
        "google_oauth_configured": bool(config["google_client_id"] and config["google_client_secret"] and config["google_redirect_uri"] and os.environ.get("GOOGLE_TOKEN_ENCRYPTION_KEY", "").strip()),
    }


async def save_integration_config(body) -> dict[str, object]:
    record = await db.settings.find_one({"_id": "integrations"}, {"_id": 0}) or {}
    values = dict(record.get("values", {}))
    for key in (
        "smtp_host", "smtp_port", "smtp_username", "smtp_from_address", "smtp_use_ssl",
        "smtp_reply_to", "email_from_name", "google_client_id", "google_redirect_uri", "woocommerce_lead_owner_id",
    ):
        values[key] = getattr(body, key)
    for field, encrypted_key, clear_flag in (
        ("smtp_password", "smtp_password_encrypted", "clear_smtp_password"),
        ("google_client_secret", "google_client_secret_encrypted", "clear_google_client_secret"),
        ("woocommerce_webhook_secret", "woocommerce_webhook_secret_encrypted", "clear_woocommerce_webhook_secret"),
    ):
        secret = getattr(body, field)
        if getattr(body, clear_flag):
            values[encrypted_key] = ""
        elif secret:
            values[encrypted_key] = _encrypt(secret)
    await db.settings.update_one({"_id": "integrations"}, {"$set": {"values": values}}, upsert=True)
    return await get_integration_status()
