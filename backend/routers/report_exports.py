"""Excel export for the report tables shown in the CRM."""

from io import BytesIO
import re

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from pydantic import BaseModel, Field

router = APIRouter(tags=["reports"])


class ExcelSheetInput(BaseModel):
    name: str = Field(min_length=1, max_length=31)
    headers: list[str] = Field(min_length=1, max_length=80)
    rows: list[list[str | int | float | bool | None]] = Field(max_length=10000)


class ExcelExportInput(BaseModel):
    filename: str = Field(min_length=1, max_length=100)
    sheets: list[ExcelSheetInput] = Field(min_length=1, max_length=20)


def _safe_sheet_name(name: str, used: set[str]) -> str:
    base = re.sub(r"[\\/*?:\[\]]", " ", name).strip()[:31] or "Report"
    candidate = base
    suffix = 2
    while candidate.casefold() in used:
        end = f" {suffix}"
        candidate = f"{base[:31 - len(end)]}{end}"
        suffix += 1
    used.add(candidate.casefold())
    return candidate


def _safe_cell(value: str | int | float | bool | None):
    # Keep user-controlled strings as text rather than allowing spreadsheet formulas.
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return f"'{value}"
    return value


@router.post("/reports/export-excel")
async def export_report_excel(body: ExcelExportInput):
    for sheet in body.sheets:
        if any(len(row) != len(sheet.headers) for row in sheet.rows):
            raise HTTPException(status_code=422, detail=f"Every row in '{sheet.name}' must match its header count")

    workbook = Workbook()
    workbook.remove(workbook.active)
    used_names: set[str] = set()
    header_fill = PatternFill("solid", fgColor="E8EEF6")
    for sheet_data in body.sheets:
        sheet = workbook.create_sheet(_safe_sheet_name(sheet_data.name, used_names))
        sheet.append([_safe_cell(value) for value in sheet_data.headers])
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="19324D")
            cell.fill = header_fill
            cell.alignment = Alignment(vertical="top", wrap_text=True)
        for row in sheet_data.rows:
            sheet.append([_safe_cell(value) for value in row])
        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        for column in sheet.columns:
            letter = column[0].column_letter
            width = min(48, max(12, max((len(str(cell.value or "")) for cell in column), default=0) + 2))
            sheet.column_dimensions[letter].width = width

    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    filename = re.sub(r"[^A-Za-z0-9._-]+", "_", body.filename).strip("._") or "CRM_Report"
    if not filename.lower().endswith(".xlsx"):
        filename += ".xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
