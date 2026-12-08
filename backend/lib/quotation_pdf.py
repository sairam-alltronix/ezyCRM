"""Build the customer-facing PDF attached to quote emails."""

import base64
import re
from html import escape
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _text(value) -> str:
    """ReportLab's built-in Helvetica is ASCII-only; keep the PDF robust for user text."""
    return escape(str(value or "").encode("ascii", "replace").decode("ascii")).replace("\n", "<br/>")


def _logo(data_url: str):
    match = re.fullmatch(r"data:image/(?:png|jpeg);base64,([A-Za-z0-9+/=\s]+)", data_url or "")
    if not match:
        return None
    try:
        raw = base64.b64decode(re.sub(r"\s", "", match.group(1)), validate=True)
        if len(raw) > 1_000_000:
            return None
        image = Image(BytesIO(raw), width=36 * mm, height=18 * mm, kind="proportional")
        image._restrictSize(36 * mm, 18 * mm)
        return image
    except Exception:
        return None


def build_quote_pdf(quote: dict, settings: dict, project: dict | None = None) -> bytes:
    """Create a printable quotation PDF from the stored quote revision."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4, rightMargin=14 * mm, leftMargin=14 * mm,
        topMargin=13 * mm, bottomMargin=14 * mm, title=f"{quote['number']} quotation",
        author=settings.get("company_name", ""),
    )
    base = getSampleStyleSheet()
    body = ParagraphStyle("QuoteBody", parent=base["BodyText"], fontName="Helvetica", fontSize=8, leading=11, textColor=colors.HexColor("#1e293b"))
    small = ParagraphStyle("QuoteSmall", parent=body, fontSize=7, leading=9, textColor=colors.HexColor("#475569"))
    heading = ParagraphStyle("QuoteHeading", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=16, leading=19, alignment=TA_RIGHT, textColor=colors.HexColor("#0f172a"))
    right = ParagraphStyle("QuoteRight", parent=small, alignment=TA_RIGHT)
    centered = ParagraphStyle("QuoteCenter", parent=small, alignment=TA_CENTER)
    story = []

    company_name = settings.get("company_name") or "Company"
    logo = _logo(settings.get("logo_data_url", ""))
    company_details = [Paragraph(f"<b>{_text(company_name)}</b>", body)]
    for label, value in (("Tel", settings.get("phone")), ("Address", settings.get("address")), ("E-Mail", settings.get("email")), ("GSTIN", settings.get("gstin"))):
        if value:
            company_details.append(Paragraph(f"{label}: {_text(value)}", small))
    header = Table([[logo or "", company_details, Paragraph("QUOTATION", heading)]], colWidths=[40 * mm, 100 * mm, 42 * mm])
    header.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("ALIGN", (-1, 0), (-1, -1), "RIGHT"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LINEBELOW", (0, 0), (-1, -1), 0.8, colors.HexColor("#64748b")),
    ]))
    story.extend([header, Spacer(1, 6 * mm)])

    customer = quote.get("customer") or {}
    customer_company = quote.get("customer_company", "")
    project_name = quote.get("project_name", "")
    contact = customer.get("contact_name", "")
    address = customer.get("billing_address", "")
    gstin = customer.get("customer_gstin", "")
    email = customer.get("contact_email", "")
    phone = customer.get("contact_phone", "")
    if project:
        customer_company = project.get("customer_company") or customer_company
        project_name = project.get("name") or project_name
        contact = project.get("contact_name") or contact
        address = project.get("billing_address") or address
        gstin = project.get("customer_gstin") or gstin
        email = project.get("contact_email") or email
        phone = project.get("contact_phone") or phone
    date_text = quote.get("updated_at")
    if hasattr(date_text, "strftime"):
        date_text = date_text.strftime("%d %b %Y")
    meta = [
        [Paragraph("<b>TO</b><br/>" + _text(customer_company) + ("<br/>" + _text(address) if address else "") + ("<br/>GSTIN: " + _text(gstin) if gstin else "") + ("<br/>Kind Attn: " + _text(contact) if contact else "") + ((" | " + _text(email)) if email else "") + ((" | " + _text(phone)) if phone else ""), body),
         Paragraph(f"<b>Quotation No:</b> {_text(quote.get('number'))}{' / R' + str(quote.get('revision')) if quote.get('revision', 1) > 1 else ''}<br/><b>Date:</b> {_text(date_text)}<br/><b>Valid until:</b> {_text(quote.get('valid_until') or '—')}<br/><b>Subject:</b> {_text(quote.get('subject') or project_name)}", body)],
    ]
    customer_table = Table(meta, colWidths=[91 * mm, 91 * mm])
    customer_table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOX", (0, 0), (-1, -1), .6, colors.HexColor("#64748b")), ("INNERGRID", (0, 0), (-1, -1), .4, colors.HexColor("#94a3b8")), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8)]))
    story.extend([customer_table, Spacer(1, 5 * mm), Paragraph("Dear Sir/Madam, thank you for your enquiry. We are pleased to quote our best prices as below:", body), Spacer(1, 3 * mm)])

    items = quote.get("items", [])
    state_a = (settings.get("gstin") or "29")[:2]
    state_b = (gstin or "")[:2]
    inter_state = bool(state_b and state_a != state_b)
    data = [["S.No", "Model No", "Part No", "Product / description", "Lead time", "Quantity", "Rate (INR)", "GST %", "Amount (INR)"]]
    for index, item in enumerate(items, 1):
        description = (f"<b>{_text(item.get('brand'))}</b><br/>" if item.get("brand") else "") + _text(item.get("product"))
        data.append([str(index), _text(item.get("model_no")), _text(item.get("part_number")), Paragraph(description, small), _text(item.get("lead_time") or "—"), f"{item.get('qty', 0)} {_text(item.get('unit') or 'Nos')}", f"{item.get('unit_price', 0):,.2f}", f"{item.get('tax_percent', 0):g}%", f"{item.get('qty', 0) * item.get('unit_price', 0):,.2f}"])
    widths = [9 * mm, 22 * mm, 22 * mm, 40 * mm, 20 * mm, 17 * mm, 20 * mm, 12 * mm, 20 * mm]
    lines = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    lines.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("GRID", (0, 0), (-1, -1), .4, colors.HexColor("#94a3b8")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (0, 0), (0, -1), "CENTER"), ("ALIGN", (5, 1), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.extend([lines, Spacer(1, 3 * mm)])

    subtotal = float((quote.get("totals") or {}).get("subtotal", 0))
    tax_total = float((quote.get("totals") or {}).get("tax", 0))
    exact_total = subtotal + tax_total
    grand_total = round(exact_total)
    total_rows = [["Subtotal", f"INR {subtotal:,.2f}"]]
    taxes: dict[float, float] = {}
    for item in items:
        rate = float(item.get("tax_percent", 0))
        taxes[rate] = taxes.get(rate, 0.0) + float(item.get("qty", 0)) * float(item.get("unit_price", 0)) * rate / 100
    for rate, amount in taxes.items():
        if inter_state:
            total_rows.append([f"IGST @ {rate:g}%", f"INR {amount:,.2f}"])
        else:
            total_rows.extend([[f"CGST @ {rate / 2:g}%", f"INR {amount / 2:,.2f}"], [f"SGST @ {rate / 2:g}%", f"INR {amount / 2:,.2f}"]])
    round_off = grand_total - exact_total
    if abs(round_off) >= .005:
        total_rows.append(["Rounded off", f"INR {round_off:,.2f}"])
    total_rows.append(["Grand Total (INR)", f"INR {grand_total:,.2f}"])
    totals = Table(total_rows, colWidths=[42 * mm, 38 * mm], hAlign="RIGHT")
    totals.setStyle(TableStyle([
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"), ("FONTNAME", (0, 0), (-1, -2), "Helvetica"),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"), ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#e2e8f0")),
        ("LINEABOVE", (0, 0), (-1, 0), .5, colors.HexColor("#64748b")), ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4), ("FONTSIZE", (0, 0), (-1, -1), 8),
    ]))
    story.append(Table([["", totals]], colWidths=[102 * mm, 80 * mm]))
    story.append(Spacer(1, 6 * mm))

    terms_text = _text(quote.get("terms") or "—")
    bank_text = "<br/>".join(_text(value) for value in [
        f"A/c Name: {company_name}", f"Bank: {settings.get('bank_name', '')}", f"Branch: {settings.get('bank_branch', '')}",
        f"A/c No: {settings.get('bank_account', '')}", f"IFSC: {settings.get('bank_ifsc', '')}",
    ] if value and not value.endswith(": "))
    bottom = Table([[Paragraph(f"<b>Terms &amp; conditions</b><br/>{terms_text}", small), Paragraph(f"<b>Bank details</b><br/>{bank_text}", small)]], colWidths=[91 * mm, 91 * mm])
    bottom.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), .5, colors.HexColor("#64748b")), ("INNERGRID", (0, 0), (-1, -1), .4, colors.HexColor("#94a3b8")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 8)]))
    story.extend([bottom, Spacer(1, 7 * mm), Paragraph(f"We hope our offer meets your requirement and look forward to your valued order. E&amp;OE.<br/><br/><br/><b>for M/s {_text(company_name)}</b><br/>Authorised Signatory", right)])
    doc.build(story)
    return buffer.getvalue()
