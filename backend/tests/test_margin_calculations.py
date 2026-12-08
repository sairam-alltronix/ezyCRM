from models.crm import InvoiceRecord, MarginRow


def test_margin_percent_is_weighted_profit_over_revenue():
    row = MarginRow(
        key="customer-a", label="Customer A", quotes=3,
        quoted_value=1000, quoted_margin=250,
        won_value=400, won_margin=80,
    )

    assert row.quoted_margin_percent == 25.0
    assert row.won_margin_percent == 20.0


def test_margin_percent_handles_zero_revenue_and_losses():
    empty = MarginRow(
        key="empty", label="Empty", quotes=0,
        quoted_value=0, quoted_margin=0, won_value=0, won_margin=0,
    )
    loss = MarginRow(
        key="loss", label="Loss", quotes=1,
        quoted_value=100, quoted_margin=-10, won_value=100, won_margin=-10,
    )

    assert empty.quoted_margin_percent == 0
    assert loss.quoted_margin_percent == -10


def test_invoice_actual_totals_exclude_gst_and_do_not_assume_missing_cost_is_zero():
    invoice = InvoiceRecord(
        number="INV-100", invoice_date="2026-12-08", customer_id="customer-1",
        gst_inr=180, lines=[
            {"product": "Part A", "qty": 2, "revenue_ex_gst_inr": 500, "actual_cost_inr": 300},
            {"product": "Part B", "qty": 1, "revenue_ex_gst_inr": 500, "actual_cost_inr": None},
        ],
    )

    assert invoice.revenue_ex_gst_inr == 1000
    assert invoice.actual_cost_inr is None
