"""Email delivery through a user-configured SMTP server.

This module deliberately has no Emergent service dependency. Email settings are
optional at startup; an email endpoint returns a clear 503 until SMTP is set up.
"""

import asyncio
import ipaddress
import json
import logging
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, urlopen

from fastapi import HTTPException

logger = logging.getLogger(__name__)

SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
SMTP_FROM_ADDRESS = os.environ.get("SMTP_FROM_ADDRESS", SMTP_USERNAME).strip()
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "EzyCRM").strip()
EMAIL_REPLY_TO = os.environ.get("EMAIL_REPLY_TO", "").strip()
SMTP_USE_SSL = os.environ.get("SMTP_USE_SSL", "false").lower() in {"1", "true", "yes"}
MS_GRAPH_TENANT_ID = os.environ.get("MS_GRAPH_TENANT_ID", "").strip()
MS_GRAPH_CLIENT_ID = os.environ.get("MS_GRAPH_CLIENT_ID", "").strip()
MS_GRAPH_CLIENT_SECRET = os.environ.get("MS_GRAPH_CLIENT_SECRET", "")
MS_GRAPH_SENDER = os.environ.get("MS_GRAPH_SENDER", "").strip()

_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = (
    "reply with your password", "reply with the code", "send your password", "cvv",
    "send us your password", "enter your password below", "confirm your card number",
    "your full card number", "seed phrase", "recovery phrase", "verify your card",
    "social security number", "confirm your bank details",
)
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email")
    body = f"{subject}\n{html}".lower()
    for phrase in _CRED_ASK:
        if phrase in body:
            raise ValueError(f"Email asks the recipient for credentials: {phrase!r}")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must use absolute https URLs: {url!r}")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Unsafe email link: {url!r}")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if real:
            for match in _HOSTISH.finditer(text):
                if not _same_site(match.group(1).lower(), real):
                    raise ValueError(f"Anchor text host does not match link host {real!r}")


def _send_smtp(message: EmailMessage) -> None:
    context = ssl.create_default_context()
    if SMTP_USE_SSL:
        with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=30, context=context) as server:
            if SMTP_USERNAME:
                server.login(SMTP_USERNAME, SMTP_PASSWORD)
            server.send_message(message)
        return
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as server:
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
        if SMTP_USERNAME:
            server.login(SMTP_USERNAME, SMTP_PASSWORD)
        server.send_message(message)


def _send_graph(*, to: str, subject: str, html: str, reply_to: str | None, cc: list[str] | None) -> None:
    """Send through Microsoft Graph with app-only OAuth (no mailbox password)."""
    if not all((MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID, MS_GRAPH_CLIENT_SECRET, MS_GRAPH_SENDER)):
        raise HTTPException(status_code=503, detail="Microsoft Graph email is partially configured; set all MS_GRAPH_* values")

    token_url = f"https://login.microsoftonline.com/{quote(MS_GRAPH_TENANT_ID, safe='')}/oauth2/v2.0/token"
    token_body = urlencode({
        "client_id": MS_GRAPH_CLIENT_ID,
        "client_secret": MS_GRAPH_CLIENT_SECRET,
        "scope": "https://graph.microsoft.com/.default",
        "grant_type": "client_credentials",
    }).encode("ascii")
    token_request = Request(
        token_url,
        data=token_body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urlopen(token_request, timeout=20) as response:
            token_result = json.loads(response.read())
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        logger.exception("Microsoft Graph token request failed")
        raise HTTPException(status_code=502, detail="Microsoft 365 email authentication failed") from exc
    access_token = token_result.get("access_token") if isinstance(token_result, dict) else None
    if not access_token:
        logger.error("Microsoft Graph token response did not contain an access token")
        raise HTTPException(status_code=502, detail="Microsoft 365 email authentication failed")

    def recipient(address: str) -> dict:
        return {"emailAddress": {"address": address}}

    message: dict = {
        "subject": subject,
        "body": {"contentType": "HTML", "content": html},
        "toRecipients": [recipient(to)],
    }
    if cc:
        message["ccRecipients"] = [recipient(address) for address in cc]
    if reply_to or EMAIL_REPLY_TO:
        message["replyTo"] = [recipient(reply_to or EMAIL_REPLY_TO)]
    payload = json.dumps({"message": message, "saveToSentItems": True}).encode("utf-8")
    send_request = Request(
        f"https://graph.microsoft.com/v1.0/users/{quote(MS_GRAPH_SENDER, safe='')}/sendMail",
        data=payload,
        headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(send_request, timeout=30) as response:
            if response.status != 202:
                raise HTTPException(status_code=502, detail="Microsoft 365 did not accept the email")
    except HTTPException:
        raise
    except (HTTPError, URLError, TimeoutError, OSError) as exc:
        logger.exception("Microsoft Graph email delivery failed")
        raise HTTPException(status_code=502, detail="Microsoft 365 email delivery failed") from exc


async def send_email(*, to: str, subject: str, html: str, reply_to: str | None = None, cc: list[str] | None = None, from_name: str | None = None) -> str | None:
    """Send email through Microsoft Graph, or SMTP for other configured providers."""
    _assert_safe_email(subject, html)
    graph_configured = any((MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID, MS_GRAPH_CLIENT_SECRET, MS_GRAPH_SENDER))
    if graph_configured:
        await asyncio.to_thread(_send_graph, to=to, subject=subject, html=html, reply_to=reply_to, cc=cc)
        return None
    if not SMTP_HOST or not SMTP_FROM_ADDRESS:
        raise HTTPException(status_code=503, detail="Email is not configured; set Microsoft Graph MS_GRAPH_* values or SMTP_HOST and SMTP_FROM_ADDRESS")

    message = EmailMessage()
    message["Subject"] = subject
    safe_from_name = " ".join((from_name or EMAIL_FROM_NAME).split())[:200]
    message["From"] = f"{safe_from_name} <{SMTP_FROM_ADDRESS}>"
    message["To"] = to
    if cc:
        message["Cc"] = ", ".join(cc)
    if reply_to or EMAIL_REPLY_TO:
        message["Reply-To"] = reply_to or EMAIL_REPLY_TO
    message.set_content("This message contains HTML content. Open it in an HTML-capable email client.")
    message.add_alternative(html, subtype="html")
    try:
        await asyncio.to_thread(_send_smtp, message)
    except (OSError, smtplib.SMTPException) as exc:
        logger.exception("SMTP email delivery failed")
        raise HTTPException(status_code=502, detail="Failed to send email") from exc
    return None
