"""Director-only configuration for SMTP and Google Calendar OAuth."""

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import admin_user, current_user
from lib.configuration import get_integration_status, save_integration_config
from lib.crud import record_audit
from lib.email import send_email
from models.configuration import ConfigurationTestResult, IntegrationConfigurationInput, IntegrationConfigurationOut

router = APIRouter(prefix="/integrations/configuration", tags=["Configuration"], dependencies=[Depends(admin_user)])


@router.get("", response_model=IntegrationConfigurationOut)
async def get_configuration():
    return await get_integration_status()


@router.put("", response_model=IntegrationConfigurationOut)
async def put_configuration(body: IntegrationConfigurationInput, user: dict = Depends(current_user)):
    result = await save_integration_config(body)
    await record_audit(
        "updated", "settings", "integrations", "Service configuration",
        details={"smtp_configured": result["smtp_configured"], "google_oauth_configured": result["google_oauth_configured"]},
        actor=user,
    )
    return result


@router.post("/test-smtp", response_model=ConfigurationTestResult)
async def test_smtp_configuration():
    status = await get_integration_status()
    recipient = str(status["smtp_from_address"] or "").strip()
    if not status["smtp_configured"] or not recipient:
        raise HTTPException(status_code=400, detail="Save a valid SMTP host and sender email before sending a test")
    await send_email(
        to=recipient,
        subject="EzyCRM SMTP configuration test",
        html="<p>This test email confirms that EzyCRM can send mail using the configured SMTP settings.</p>",
        from_name=str(status["email_from_name"]),
    )
    return ConfigurationTestResult(ok=True, message=f"Test email sent to {recipient}")
