import json
from urllib import request

from test_canon import headers, register_and_login

from novelforge.ai.codex_cli import CodexProvider
from novelforge.ai.providers import ChatMessage


def test_profiles_discovery_preview_and_endpoint_key_isolation(client, monkeypatch):
    register_and_login(client)
    h = headers(client)
    path = "/api/v1/settings/ai"
    network = []

    class Reply:
        def __init__(self, payload):
            self.body = json.dumps(payload).encode()

        def read(self):
            return self.body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

    def serve(req, **_):
        body = json.loads(req.data) if req.data else None
        network.append((req.full_url, req.get_header("Authorization"), body))
        if req.full_url.endswith("/models"):
            return Reply({"data": [{"id": "generated-id"}]})
        return Reply({"choices": [{"message": {"content": "OK"}, "finish_reason": "stop"}]})

    monkeypatch.setattr(request, "urlopen", serve)
    for name in ("deepseek", "ollama", "codex-cli"):
        assert client.get(path, params={"provider": name}).json()["provider"] == name
    deep = {"provider": "deepseek", "api_key": "fake-key", "chat_model": "generated-id"}
    assert client.post(path + "/models", headers=h, json=deep).json()["models"] == ["generated-id"]
    assert client.get(path).json()["provider"] == "mock"
    assert client.patch(path, headers=h, json=deep).json()["api_key_configured"]
    client.post(path + "/test", headers=h)
    assert network[-1][:2] == ("https://api.deepseek.com/chat/completions", "Bearer fake-key")
    assert network[-1][2]["model"] == "generated-id"
    local = {
        "provider": "ollama",
        "chat_model": "gemma-fixture",
        "base_url": "http://127.0.0.1:1234/v1",
    }
    assert not client.patch(path, headers=h, json=local).json()["api_key_configured"]
    assert client.post(path + "/test", headers=h).status_code == 200
    assert network[-1][:2] == ("http://127.0.0.1:1234/v1/chat/completions", None)
    assert network[-1][2]["model"] == "gemma-fixture"
    alias = client.patch(path, headers=h, json={"provider": "deepseek"})
    assert "fake-key" not in alias.text and alias.json()["chat_model"] == "generated-id"
    original = {
        "provider": "openai-compatible",
        "base_url": "https://example.com/v1",
        "api_key": "per-origin",
        "chat_model": "relay-chat",
    }
    client.patch(path, headers=h, json=original)
    client.post(path + "/models", headers=h, json={"base_url": "https://other.example.com/v1"})
    assert network[-1][1] is None
    assert client.get(path).json()["api_key_configured"]
    client.patch(path, headers=h, json={"provider": "deepseek"})
    book = client.post("/api/v1/novels", headers=h, json={"title": "索引试验"}).json()["id"]
    index = f"/api/v1/novels/{book}/knowledge"
    old = len(network)
    assert (
        client.post(
            index + "/documents", headers=h, json={"title": "原文", "content": "青铜钥匙"}
        ).status_code
        == 201
    )
    assert client.get(index + "/search", params={"query": "青铜钥匙"}).json()["results"]
    assert len(network) == old


def test_codex_uses_selected_model_and_returns_only_proposed_tool_calls(monkeypatch):
    from pathlib import Path

    monkeypatch.setattr("novelforge.ai.codex_cli.executable", lambda: "/mock/codex")

    def fake(args, directory, text, timeout, stop=None):
        assert "--model=chosen-model" in args and "--ephemeral" in args and "read-only" in args
        assert args[-1] == "-" and "read_outline" in text
        Path(directory, "reply.txt").write_text(
            '{"content":"","calls":[{"name":"read_outline","arguments":{}}]}'
        )

    monkeypatch.setattr("novelforge.ai.codex_cli.invoke", fake)
    response = CodexProvider(10).chat(
        [ChatMessage("user", "继续构思")],
        model="chosen-model",
        tools=[{"function": {"name": "read_outline"}}],
    )
    assert response.tool_calls[0].name == "read_outline"


def test_stage_models_are_scoped_to_provider_and_use_default_for_empty_fields(client, db_session):
    from sqlalchemy import select

    from novelforge.ai.local_config import effective_settings
    from novelforge.identity.models import User

    register_and_login(client)
    h = headers(client)
    path = "/api/v1/settings/ai"
    configured = client.patch(
        path,
        headers=h,
        json={
            "provider": "deepseek",
            "chat_model": "default-writer",
            "stage_models": {
                "planning": " reasoning-model ",
                "writing": "fast-model",
                "review": "",
            },
        },
    )
    assert configured.status_code == 200, configured.text
    assert configured.json()["stage_models"] == {
        "planning": "reasoning-model",
        "writing": "fast-model",
    }
    user = db_session.scalar(select(User))
    defaults = client.app.state.settings
    assert effective_settings(db_session, user.id, defaults).ai_chat_model == "default-writer"
    assert (
        effective_settings(db_session, user.id, defaults, stage="planning").ai_chat_model
        == "reasoning-model"
    )
    assert (
        effective_settings(db_session, user.id, defaults, stage="review").ai_chat_model
        == "default-writer"
    )
    assert "stage_models" not in client.get(path, params={"provider": "ollama"}).json()
    assert (
        client.patch(
            path,
            headers=h,
            json={"timeout_seconds": 40},
        ).json()["stage_models"]["writing"]
        == "fast-model"
    )
    assert "stage_models" not in client.patch(path, headers=h, json={"stage_models": {}}).json()
    assert (
        client.patch(
            path,
            headers=h,
            json={"stage_models": {"unknown-purpose": "example"}},
        ).status_code
        == 422
    )
