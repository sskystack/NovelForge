"""Author-scoped local configuration. Secrets never appear in response schemas."""

from typing import Annotated, Literal
from urllib.parse import urlparse
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from novelforge.ai.agent_models import LocalAIConfig
from novelforge.ai.codex_cli import list_codex_models
from novelforge.ai.factory import create_chat_provider, require_desktop
from novelforge.ai.providers import ChatMessage, ProviderError
from novelforge.database import get_db
from novelforge.errors import Problem
from novelforge.identity.dependencies import get_current_user, require_csrf
from novelforge.identity.models import User
from novelforge.settings import Settings

router = APIRouter(prefix="/settings/ai", tags=["local-ai-settings"])


def validate_endpoint(value: str) -> str:
    if not value:
        return value
    parsed = urlparse(value)
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Use a base URL without credentials, query or fragment.")
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Use an HTTP(S) endpoint.")
    if parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("Unencrypted HTTP is permitted only for loopback model servers.")
    return value.rstrip("/")


ProviderName = Literal["mock", "openai-compatible", "deepseek", "ollama", "codex-cli"]
ModelStage = Literal["planning", "writing", "review", "revision", "import"]
ModelID = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]

PRESETS = {
    "mock": ("", "mock-chat", "mock-embedding"),
    "openai-compatible": ("", "", ""),
    "deepseek": ("https://api.deepseek.com", "deepseek-flash", ""),
    "ollama": ("http://127.0.0.1:11434/v1", "", ""),
    "codex-cli": ("", "default", ""),
}


class AIConfigPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: ProviderName | None = None
    base_url: str | None = Field(default=None, max_length=2000)
    chat_model: str | None = Field(default=None, min_length=1, max_length=200)
    embedding_model: str | None = Field(default=None, max_length=200)
    timeout_seconds: float | None = Field(default=None, ge=1, le=120)
    api_key: str | None = Field(default=None, max_length=4000, repr=False)
    stage_models: dict[ModelStage, ModelID] | None = None

    @field_validator("base_url")
    @classmethod
    def endpoint(cls, value):
        return validate_endpoint(value) if value is not None else value


def profiles(db, owner_id, defaults):
    row = db.get(LocalAIConfig, owner_id)
    raw = row.configuration if row else {}
    active = raw.get("provider", defaults.ai_provider)
    # Accept databases written before per-provider profiles were introduced.
    if "profiles" in raw:
        saved = raw["profiles"]
    elif raw:
        # Older rows overlay the environment's model settings, even for a provider-only patch.
        legacy = {
            "base_url": defaults.ai_base_url,
            "chat_model": defaults.ai_chat_model,
            "embedding_model": defaults.ai_embedding_model,
            "timeout_seconds": defaults.ai_timeout_seconds,
        }
        legacy.update({k: v for k, v in raw.items() if k != "provider"})
        saved = {active: legacy}
    else:
        saved = {}
    return active, saved


def effective_settings(
    db: Session,
    owner_id: UUID,
    defaults: Settings,
    provider: ProviderName | None = None,
    changes=None,
    *,
    stage: ModelStage | None = None,
) -> Settings:
    active, saved = profiles(db, owner_id, defaults)
    name = provider or active
    if name == defaults.ai_provider:
        settings = defaults
    else:
        base, chat, embed = PRESETS[name]
        settings = defaults.model_copy(
            update={
                "ai_provider": name,
                "ai_base_url": base,
                "ai_chat_model": chat,
                "ai_embedding_model": embed,
                "ai_api_key": "",
                "ai_timeout_seconds": 90 if name in {"codex-cli", "ollama"} else 30,
            }
        )
    fields = dict(saved.get(name, {}))
    patch = dict(changes or {})
    if "base_url" in fields and fields["base_url"] != settings.ai_base_url:
        fields.setdefault("api_key", "")
    if "base_url" in patch and patch["base_url"] != fields.get("base_url", settings.ai_base_url):
        patch.setdefault("api_key", "")
    fields.update(patch)
    stage_models = fields.pop("stage_models", {})
    if stage and name != "mock" and stage_models.get(stage):
        fields["chat_model"] = stage_models[stage]
    if name == "deepseek":
        fields["base_url"] = PRESETS[name][0]
    if name == "ollama":
        url = fields.get("base_url", settings.ai_base_url)
        if urlparse(url).hostname not in {"127.0.0.1", "localhost", "::1"}:
            raise Problem(
                422,
                "LOCAL_MODEL_URL",
                "本机服务地址无效",
                "请填写本机回环地址，远程服务可选择 OpenAI 兼容服务。",
            )
    if name in {"ollama", "codex-cli"}:
        fields["api_key"] = ""
    return settings.model_copy(update={f"ai_{k}": v for k, v in fields.items()})


def masked(settings: Settings) -> dict:
    return {
        "provider": settings.ai_provider,
        "base_url": settings.ai_base_url,
        "chat_model": settings.ai_chat_model,
        "embedding_model": settings.ai_embedding_model,
        "timeout_seconds": settings.ai_timeout_seconds,
        "api_key_configured": bool(settings.ai_api_key),
    }


@router.get("")
def get_settings(
    request: Request,
    provider: ProviderName | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    defaults = request.app.state.settings
    active, saved = profiles(db, user.id, defaults)
    result = masked(effective_settings(db, user.id, defaults, provider))
    if stage_models := saved.get(provider or active, {}).get("stage_models"):
        result["stage_models"] = stage_models
    return result


@router.patch("")
def patch_settings(
    payload: AIConfigPatch,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    defaults = request.app.state.settings
    row = db.get(LocalAIConfig, user.id)
    active, saved = profiles(db, user.id, defaults)
    name = payload.provider or active
    cfg = effective_settings(
        db, user.id, defaults, name, payload.model_dump(exclude={"provider"}, exclude_none=True)
    )
    if not cfg.ai_chat_model:
        if name == "openai-compatible" and payload.chat_model is None:
            # Keep the environment-model fallback used by existing partial PATCH clients.
            cfg = cfg.model_copy(update={"ai_chat_model": defaults.ai_chat_model})
        else:
            raise Problem(422, "MODEL_REQUIRED", "请选择对话模型", "读取列表或填写模型 ID。")
    fields = masked(cfg)
    fields.pop("provider")
    fields.pop("api_key_configured")
    if (
        "api_key" in payload.model_fields_set
        or "api_key" in saved.get(name, {})
        or cfg.ai_api_key != defaults.ai_api_key
    ):
        fields["api_key"] = cfg.ai_api_key
    stage_models = payload.stage_models
    if stage_models is None:
        stage_models = saved.get(name, {}).get("stage_models", {})
    if stage_models := {stage: model for stage, model in stage_models.items() if model}:
        fields["stage_models"] = stage_models
    config = {"provider": name, "profiles": {**saved, name: fields}}
    conflict = Problem(409, "SETTINGS_CHANGED", "模型配置已更新", "请重新打开设置后再保存。")
    if row is None:
        db.add(LocalAIConfig(owner_id=user.id, configuration=config))
    else:
        changed = db.execute(
            update(LocalAIConfig)
            .where(
                LocalAIConfig.owner_id == user.id, LocalAIConfig.configuration == row.configuration
            )
            .values(configuration=config)
            .execution_options(synchronize_session=False)
        )
        if changed.rowcount != 1:
            db.rollback()
            raise conflict
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise conflict from exc
    db.expire_all()
    return get_settings(request, user=user, db=db)


@router.post("/models")
def discover_models(
    payload: AIConfigPatch,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    cfg = effective_settings(
        db,
        user.id,
        request.app.state.settings,
        payload.provider,
        payload.model_dump(exclude={"provider"}, exclude_none=True),
    )
    try:
        if cfg.ai_provider == "codex-cli":
            require_desktop(cfg)
            models = list_codex_models(min(cfg.ai_timeout_seconds, 25))
        elif cfg.ai_provider == "mock":
            models = ["mock-chat"]
        else:
            models = create_chat_provider(cfg).list_models()
    except ProviderError as exc:
        raise Problem(502, "MODEL_DISCOVERY_FAILED", "读取模型失败", str(exc)) from exc
    return {"models": models}


@router.post("/test")
async def test_settings(
    request: Request,
    payload: AIConfigPatch | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    import asyncio

    from novelforge.ai.agent_service import blocking_call

    draft = payload or AIConfigPatch()
    settings = effective_settings(
        db,
        user.id,
        request.app.state.settings,
        draft.provider,
        draft.model_dump(exclude={"provider"}, exclude_none=True),
    )
    try:
        provider = create_chat_provider(settings)
        result = await asyncio.wait_for(
            blocking_call(
                provider.chat,
                [ChatMessage("user", "Reply briefly with OK. No user data is included.")],
                model=settings.ai_chat_model,
            ),
            timeout=settings.ai_timeout_seconds,
        )
        if not result.content.strip():
            raise ValueError("empty response")
    except Exception as exc:
        raise Problem(
            502,
            "MODEL_CONNECTION_FAILED",
            "Model connection failed",
            str(exc) if isinstance(exc, ProviderError) else "模型连接测试失败，请检查配置。",
        ) from exc
    return {
        "ok": True,
        "provider": settings.ai_provider,
        "model": settings.ai_chat_model,
        "message": "Mock profile is available offline."
        if settings.ai_provider == "mock"
        else "The configured model completed the connection test.",
    }
