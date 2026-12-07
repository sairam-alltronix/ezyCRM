import pytest
from pydantic import ValidationError

from models.crm import CompanySettings


def test_company_name_defaults_to_existing_company_name():
    assert CompanySettings().company_name == "ALLTRONIX"


def test_company_name_rejects_header_injection_and_unbounded_values():
    with pytest.raises(ValidationError):
        CompanySettings(company_name="Company\nBcc: someone@example.com")
    with pytest.raises(ValidationError):
        CompanySettings(company_name="C" * 201)
