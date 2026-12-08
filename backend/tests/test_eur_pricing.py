"""EUR catalog pricing is converted to INR using the quote's saved FX rate."""

from models.catalog import ProductInput
from models.crm import BOMComponent, LineItem, price_items


def test_eur_catalog_product_is_accepted():
    product = ProductInput(
        brand_id="brand-1",
        model_no="EU-100",
        part_no="EU-100-PN",
        description="EUR-priced product",
        cost_currency="EUR",
        cost_price=125,
    )

    assert product.cost_currency == "EUR"


def test_eur_line_is_priced_in_inr_with_landed_cost_and_margin():
    line = LineItem(
        product="EUR-priced product",
        qty=2,
        cost_currency="EUR",
        cost_price=100,
        margin_percent=15,
        tax_percent=18,
    )

    priced = price_items([line], usd_rate=84, factor=1.1, eur_rate=90)[0]

    assert priced.cost_price == 100
    assert priced.unit_price == 11385


def test_eur_bom_components_convert_to_inr():
    line = LineItem(
        product="EUR BOM",
        qty=1,
        margin_percent=10,
        bom_components=[
            BOMComponent(product="component", qty=2, cost_currency="EUR", cost_price=50)
        ],
    )

    priced = price_items([line], usd_rate=84, eur_rate=90)[0]

    assert priced.cost_currency == "INR"
    assert priced.cost_price == 9000
    assert priced.unit_price == 9900
