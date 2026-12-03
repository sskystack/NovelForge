import json

from test_canon import create_novel, headers, register_and_login

from novelforge.ai.providers import ChatResponse


def test_generation_preview_does_not_modify_chapter_until_accept(client):
    register_and_login(client)
    novel_id = create_novel(client, "Generation")
    chapter = client.post(
        f"/api/v1/novels/{novel_id}/chapters", headers=headers(client), json={"title": "Draft"}
    ).json()
    generation = client.post(
        f"/api/v1/novels/{novel_id}/ai/generations",
        headers=headers(client),
        json={"chapter_id": chapter["id"], "instructions": "写一个开场"},
    )
    assert generation.status_code == 202
    session = generation.json()
    assert session["status"] == "succeeded"
    current = client.get(f"/api/v1/novels/{novel_id}/chapters/{chapter['id']}")
    assert current.json()["current_version"] == 1
    accepted = client.post(
        f"/api/v1/novels/{novel_id}/ai/generations/{session['id']}/accept",
        headers=headers(client),
        json={"expected_version": 1},
    )
    assert accepted.status_code == 200
    assert accepted.json()["current_version"] == 2


def test_generation_accept_conflict_leaves_manuscript_unchanged(client):
    register_and_login(client)
    novel_id = create_novel(client, "Generation conflict")
    chapter = client.post(
        f"/api/v1/novels/{novel_id}/chapters", headers=headers(client), json={"title": "Draft"}
    ).json()
    generation = client.post(
        f"/api/v1/novels/{novel_id}/ai/generations",
        headers=headers(client),
        json={"chapter_id": chapter["id"], "instructions": "继续"},
    ).json()
    updated = client.patch(
        f"/api/v1/novels/{novel_id}/chapters/{chapter['id']}",
        headers={**headers(client), "If-Match": '"1"'},
        json={"content_format": "markdown", "markdown": "用户正文"},
    )
    assert updated.status_code == 200
    conflict = client.post(
        f"/api/v1/novels/{novel_id}/ai/generations/{generation['id']}/accept",
        headers=headers(client),
        json={"expected_version": 1},
    )
    assert conflict.status_code == 409
    assert (
        client.get(f"/api/v1/novels/{novel_id}/chapters/{chapter['id']}").json()["current_version"]
        == 2
    )


def test_selection_edit_sends_only_selection_and_does_not_write(client, monkeypatch):
    register_and_login(client)
    novel_id = create_novel(client, "Selection edit")
    chapter = client.post(
        f"/api/v1/novels/{novel_id}/chapters", headers=headers(client), json={"title": "Draft"}
    ).json()
    calls = []

    class EditingProvider:
        def chat(self, messages, **options):
            calls.append((messages, options))
            return ChatResponse(content="雾悄悄漫上了桥。")

    configured = client.patch(
        "/api/v1/settings/ai",
        headers=headers(client),
        json={
            "provider": "openai-compatible",
            "chat_model": "default-model",
            "stage_models": {"revision": "revision-model"},
        },
    )
    assert configured.status_code == 200, configured.text
    monkeypatch.setattr(
        "novelforge.ai.generation_service.create_chat_provider", lambda settings: EditingProvider()
    )
    url = f"/api/v1/novels/{novel_id}/ai/generations/edit-selection"
    payload = {"chapter_id": chapter["id"], "selected_text": "桥上有雾。",
               "instructions": "增强画面感"}
    assert client.post(url, headers=headers(client), json={**payload, "selected_text": " "}) \
        .status_code == 422
    another_novel = create_novel(client, "Another novel")
    assert client.post(
        f"/api/v1/novels/{another_novel}/ai/generations/edit-selection",
        headers=headers(client), json=payload,
    ).status_code == 404
    response = client.post(url, headers=headers(client), json=payload)
    assert response.status_code == 200
    assert response.json() == {"replacement": "雾悄悄漫上了桥。"}
    assert len(calls) == 1
    messages, options = calls[0]
    assert json.loads(messages[-1].content) == {
        "selected_text": "桥上有雾。", "instructions": "增强画面感",
    }
    assert "tools" not in options
    assert options["model"] == "revision-model"
    current = client.get(f"/api/v1/novels/{novel_id}/chapters/{chapter['id']}").json()
    assert current["current_version"] == 1
