"""Request and response models for Director-managed service configuration."""

from pydantic import BaseModel, Field


class IntegrationConfigurationInput(BaseModel):
    smtp_host: str = Field(default="", max_length=253, pattern=r"^[^\r\n]*$")
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str = Field(default="", max_length=320, pattern=r"^[^\r\n]*$")
    smtp_from_address: str = Field(default="", max_length=320, pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    smtp_password: str = Field(default="", max_length=1000)
    smtp_use_ssl: bool = False
    smtp_reply_to: str = Field(default="", max_length=320, pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    email_from_name: str = Field(default="EzyCRM", max_length=200, pattern=r"^[^\r\n]*$")
    clear_smtp_password: bool = False
    google_client_id: str = Field(default="", max_length=500, pattern=r"^[^\r\n]*$")
    google_client_secret: str = Field(default="", max_length=1000)
    google_redirect_uri: str = Field(default="", max_length=1000, pattern=r"^$|^https?://[^\s]+$")
    clear_google_client_secret: bool = False
    woocommerce_webhook_secret: str = Field(default="", max_length=1000)
    clear_woocommerce_webhook_secret: bool = False
    woocommerce_lead_owner_id: str = Field(default="", max_length=100)


class IntegrationConfigurationOut(BaseModel):
    smtp_host: str
    smtp_port: int
    smtp_username: str
    smtp_from_address: str
    smtp_use_ssl: bool
    smtp_reply_to: str
    email_from_name: str
    smtp_password_configured: bool
    google_client_id: str
    google_redirect_uri: str
    google_client_secret_configured: bool
    encryption_key_configured: bool
    smtp_configured: bool
    google_oauth_configured: bool
    woocommerce_webhook_secret_configured: bool
    woocommerce_lead_owner_id: str


class ConfigurationTestResult(BaseModel):
    ok: bool
    message: str
