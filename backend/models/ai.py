"""Request and response models for optional AI assistance."""

from typing import Literal

from pydantic import BaseModel, Field


class AISettingsInput(BaseModel):
    enabled: bool = False
    mode: Literal["off", "company", "user"] = "off"
    allow_user_keys: bool = False
    enabled_user_ids: list[str] = Field(default_factory=list, max_length=1000)
    enabled_agents_by_user: dict[str, list[str]] = Field(default_factory=dict, max_length=1000)
    model: str = Field(default="gpt-5.4-mini", min_length=1, max_length=100)
    daily_user_request_limit: int = Field(default=40, ge=1, le=1000)
    daily_company_request_limit: int = Field(default=300, ge=1, le=10000)
    company_api_key: str | None = Field(default=None, min_length=20, max_length=512)
    clear_company_api_key: bool = False


class AISettingsOut(BaseModel):
    enabled: bool
    mode: Literal["off", "company", "user"]
    allow_user_keys: bool
    enabled_user_ids: list[str]
    enabled_agents_by_user: dict[str, list[str]] = Field(default_factory=dict)
    agent_pages_configured: bool = False
    enabled_agents: list[str] = Field(default_factory=list)
    model: str
    daily_user_request_limit: int
    daily_company_request_limit: int
    company_key_configured: bool
    user_key_configured: bool
    encryption_key_configured: bool
    can_use_ai: bool
    effective_source: Literal["company", "user", "none"]


class AIUserKeyInput(BaseModel):
    api_key: str | None = Field(default=None, min_length=20, max_length=512)
    clear: bool = False


class AIAssistantInput(BaseModel):
    question: str = Field(min_length=1, max_length=6000)


class AIAssistantOutput(BaseModel):
    answer: str
    provider: str = "OpenAI"
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
