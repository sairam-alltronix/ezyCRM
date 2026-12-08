from io import BytesIO

from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from routers.report_exports import router


def test_excel_export_includes_filtered_rows_and_table_filters():
    app = FastAPI()
    app.include_router(router, prefix="/api")
    payload = {
        "filename": "EzyCRM Leads",
        "sheets": [{
            "name": "Leads",
            "headers": ["Company", "Estimated value"],
            "rows": [["Bharat Electronics", 125000], ["Example Ltd", 5000]],
        }],
    }

    with TestClient(app) as client:
        response = client.post("/api/reports/export-excel", json=payload)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    assert 'filename="EzyCRM_Leads.xlsx"' in response.headers["content-disposition"]
    sheet = load_workbook(BytesIO(response.content), read_only=False).active
    assert list(sheet.values) == [("Company", "Estimated value"), ("Bharat Electronics", 125000), ("Example Ltd", 5000)]
    assert sheet.auto_filter.ref == "A1:B3"
    assert sheet.freeze_panes == "A2"


def test_excel_export_rejects_rows_with_mismatched_column_counts():
    app = FastAPI()
    app.include_router(router, prefix="/api")
    with TestClient(app) as client:
        response = client.post("/api/reports/export-excel", json={
            "filename": "Bad report",
            "sheets": [{"name": "Report", "headers": ["One", "Two"], "rows": [["one"]]}],
        })
    assert response.status_code == 422
