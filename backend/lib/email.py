"""Email delivery through a user-configured SMTP server.

This module deliberately has no Emergent service dependency. Email settings are
optional at startup; an email endpoint returns a clear 503 until SMTP is set up.
"""

import asyncio
import ipaddress
import logging
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from html.parser import HTMLParser
from urllib.parse import urlparse

from fastapi import HTTPException
from lib.configuration import load_integration_config

logger = logging.getLogger(__name__)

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


def _send_smtp(message: EmailMessage, config: dict) -> None:
    context = ssl.create_default_context()
    if config["smtp_use_ssl"]:
        with smtplib.SMTP_SSL(config["smtp_host"], config["smtp_port"], timeout=30, context=context) as server:
            if config["smtp_username"]:
                server.login(config["smtp_username"], config["smtp_password"])
            server.send_message(message)
        return
    with smtplib.SMTP(config["smtp_host"], config["smtp_port"], timeout=30) as server:
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
        if config["smtp_username"]:
            server.login(config["smtp_username"], config["smtp_password"])
        server.send_message(message)


async def send_email(*, to: str, subject: str, html: str, reply_to: str | None = None, cc: list[str] | None = None, from_name: str | None = None, attachments: list[tuple[str, bytes, str]] | None = None) -> str | None:
    """Send server-rendered email through the operator-configured SMTP server."""
    _assert_safe_email(subject, html)
    config = await load_integration_config()
    if not config["smtp_host"] or not config["smtp_from_address"]:
        raise HTTPException(status_code=503, detail="Email is not configured; set SMTP details in Settings or on the server")

    message = EmailMessage()
    message["Subject"] = subject
    safe_from_name = " ".join((from_name or config["email_from_name"] or "EzyCRM").split())[:200]
    message["From"] = f"{safe_from_name} <{config['smtp_from_address']}>"
    message["To"] = to
    if cc:
        message["Cc"] = ", ".join(cc)
    if reply_to or config["smtp_reply_to"]:
        message["Reply-To"] = reply_to or config["smtp_reply_to"]
    message.set_content("This message contains HTML content. Open it in an HTML-capable email client.")
    message.add_alternative(html, subtype="html")
    for filename, content, content_type in attachments or []:
        safe_filename = re.sub(r"[^A-Za-z0-9._ -]", "_", os.path.basename(filename)).strip(" .")[:150] or "attachment"
        maintype, _, subtype = content_type.partition("/")
        if not subtype or maintype not in {"application", "image", "text"}:
            raise HTTPException(status_code=422, detail="Unsupported email attachment type")
        message.add_attachment(content, maintype=maintype, subtype=subtype, filename=safe_filename)
    try:
        await asyncio.to_thread(_send_smtp, message, config)
    except (OSError, smtplib.SMTPException) as exc:
        logger.exception("SMTP email delivery failed")
        raise HTTPException(status_code=502, detail="Failed to send email") from exc
    return None
