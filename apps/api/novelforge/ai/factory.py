from novelforge.ai.codex_cli import CodexProvider
from novelforge.ai.openai_compatible import OpenAICompatibleProvider
from novelforge.ai.providers import ChatProvider, MockProvider, ProviderError
from novelforge.settings import Settings


def require_desktop(settings: Settings):
    if settings.app_env != "desktop" or not settings.local_api_token:
        raise ProviderError("本机 Codex 需要通过 NovelForge 桌面应用使用。")


def create_chat_provider(settings: Settings) -> ChatProvider:
    if settings.ai_provider == "mock":
        return MockProvider()
    if settings.ai_provider == "codex-cli":
        require_desktop(settings)
        return CodexProvider(settings.ai_timeout_seconds)
    if settings.ai_provider in {"openai-compatible", "deepseek", "ollama"}:
        if not settings.ai_base_url:
            raise ProviderError("请先填写模型服务地址。")
        if settings.ai_provider == "deepseek" and not settings.ai_api_key:
            raise ProviderError("请填写 DeepSeek API 密钥。")
        return OpenAICompatibleProvider(
            settings.ai_base_url,
            settings.ai_api_key,
            settings.ai_timeout_seconds,
            deepseek=settings.ai_provider == "deepseek",
        )
    raise ProviderError(f"Unsupported AI provider: {settings.ai_provider}")


def embedding_for(provider, settings):
    if settings.ai_provider in {"codex-cli", "deepseek"} or not settings.ai_embedding_model:
        return None
    return provider if hasattr(provider, "embed") else None
