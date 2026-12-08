import io
import zipfile

from test_canon import headers, register_and_login

from novelforge.ai.providers import ChatResponse
from novelforge.projects.memory import FILES, digest


def pos(*lines):
    return {"before": len(lines), "digest": digest(list(lines)), "nearby": "失踪的铜钥匙"}


def test_guided_creation_prompt_and_conflict(client, monkeypatch):
    register_and_login(client)
    h = headers(client)
    note = {"topic": "seed", "question": "最在意什么？", "answer": "消失的空座", "origin": "author"}
    guide = {"revision": 0, "notes": [note]}
    novel = client.post(
        "/api/v1/novels", headers=h, json={"title": "未命名故事", "story_guide": guide}
    )
    path = "/api/v1/novels/" + novel.json()["id"] + "/story-guide"
    saved = client.get(path).json()
    assert saved["revision"] == 1 and saved["notes"][0]["answer"] == note["answer"]
    assert client.patch(path, headers=h, json=saved).json()["revision"] == 2
    assert client.patch(path, headers=h, json=saved).status_code == 409
    prompt = {"topic": "interest", "notes": saved["notes"]}
    assert (
        client.post("/api/v1/story-guide/prompt", headers=h, json=prompt).json()["mode"]
        == "offline"
    )
    client.patch("/api/v1/settings/ai", headers=h, json={"provider": "openai-compatible"})
    replies = iter(['{"question":"谁会想坐下？","choices":["售票员","老观众"]}', "broken"])

    class Provider:
        def chat(self, messages, **options):
            assert "消失的空座" in messages[-1].content and options["model"]
            return ChatResponse(content=next(replies))

    monkeypatch.setattr("novelforge.ai.story_guide.create_chat_provider", lambda _: Provider())
    assert client.post("/api/v1/story-guide/prompt", headers=h, json=prompt).json()["mode"] == "ai"
    assert client.post("/api/v1/story-guide/prompt", headers=h, json=prompt).status_code == 502
    assert client.get(path).json()["notes"] == saved["notes"]


def test_memory_at_cursor_export_reimport_and_stale_source(client):
    register_and_login(client)
    h = headers(client)
    novel = client.post("/api/v1/novels", headers=h, json={"title": "铜钥匙"}).json()
    base = f"/api/v1/novels/{novel['id']}"
    assert set(client.get(base + "/memory/files").json()) == set(FILES.values())

    def chapter(number, text):
        ch = client.post(
            base + "/chapters", headers=h, json={"title": f"第{number}章", "chapter_number": number}
        ).json()
        path = base + "/chapters/" + ch["id"]
        assert (
            client.patch(
                path,
                headers={**h, "If-Match": '"1"'},
                json={"markdown": text, "content_format": "markdown"},
            ).status_code
            == 200
        )
        return path

    first = chapter(1, "空座\n\n失踪的铜钥匙回来了")
    later = chapter(2, "未来不应该出现")
    body = {
        "position": pos("空座"),
        "text": "失踪的铜钥匙回来了",
        "version": 2,
        "paragraph": 2,
        "kind": "character",
        "subject": "阿岚的钥匙",
        "value": "已拿回",
    }
    assert client.post(first + "/memory/entries", headers=h, json=body).status_code == 200
    assert client.post(first + "/memory/entries", headers=h, json=body).status_code == 200

    def at(path, point):
        return client.post(path + "/memory/at", headers=h, json=point).json()

    assert not at(first, pos("空座"))["facts"]
    visible = at(first, pos("空座", body["text"]))
    assert len(visible["facts"]) == 1 and "未来不应该出现" not in str(visible)
    assert not at(first, pos("临时草稿", body["text"]))["facts"]
    extended = {
        **pos("空座", body["text"], "仍在写的新一段"),
        "stable_before": 2,
        "stable_digest": digest(["空座", body["text"]]),
    }
    assert at(first, extended)["facts"][0]["value"] == "已拿回"
    packet = at(later, pos())
    fact = packet["facts"][0]
    assert fact["value"] == "已拿回"
    assert fact["chapter_id"] == first.rsplit("/", 1)[-1]
    assert fact["paragraph"] == 2
    assert fact["source_excerpt"] == body["text"]
    evidence = packet["earlier_evidence"][0]
    assert evidence["text"] == body["text"]
    assert evidence["chapter_id"] == fact["chapter_id"]
    assert evidence["paragraph"] == fact["paragraph"]
    assert packet["previous_chapters"][0]["chapter_id"] == fact["chapter_id"]
    archive = client.get(base + "/export").content
    with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
        for name, expected in client.get(base + "/memory/files").json().items():
            assert zipped.read("memory/" + name).decode() == expected
    imported = client.post(
        "/api/v1/novels/import", headers={**h, "Content-Type": "application/zip"}, content=archive
    ).json()
    copies = client.get(f"/api/v1/novels/{imported['id']}/memory/files").json()
    assert "已拿回" in copies["人物状态.md"] and "待核对" not in copies["人物状态.md"]
    client.patch(
        first,
        headers={**h, "If-Match": '"2"'},
        json={"content_format": "markdown", "markdown": "换了开头\n钥匙消失"},
    )
    assert at(later, pos())["facts"] == []
    assert "待核对" in client.get(base + "/memory/files").json()["人物状态.md"]


def test_stale_memory_can_be_corrected_and_read_from_later_chapter(client):
    register_and_login(client)
    h = headers(client)
    novel = client.post("/api/v1/novels", headers=h, json={"title": "改稿测试"}).json()
    path = f"/api/v1/novels/{novel['id']}"
    early = client.post(
        path + "/chapters", headers=h, json={"title": "开场", "chapter_number": 1}
    ).json()
    later = client.post(
        path + "/chapters", headers=h, json={"title": "后来", "chapter_number": 2}
    ).json()
    early_path = f"{path}/chapters/{early['id']}"
    later_path = f"{path}/chapters/{later['id']}"
    for current, text in [(1, "钥匙在阿岚手中"), (2, "钥匙转交船家")]:
        result = client.patch(
            early_path,
            headers={**h, "If-Match": f'"{current}"'},
            json={"content_format": "markdown", "markdown": text},
        )
        assert result.status_code == 200
        if current == 1:
            assert (
                client.post(
                    early_path + "/memory/entries",
                    headers=h,
                    json={
                        "position": pos(),
                        "text": text,
                        "kind": "character",
                        "subject": "钥匙",
                        "value": "阿岚保管",
                        "version": 2,
                        "paragraph": 1,
                    },
                ).status_code
                == 200
            )
    queue = client.get(path + "/memory/review").json()
    assert len(queue) == 1
    entry = queue[0]
    assert entry["source"] == "钥匙转交船家"
    assert client.post(later_path + "/memory/at", headers=h, json=pos()).json()["facts"] == []
    resolved = client.patch(
        f"{path}/memory/review/{entry['key']}",
        headers=h,
        json={
            "action": "confirm",
            "version": entry["version"],
            "paragraph": entry["paragraph"],
            "subject": "钥匙",
            "value": "船家保管",
        },
    )
    assert resolved.status_code == 200, resolved.text
    assert client.get(path + "/memory/review").json() == []
    facts = client.post(later_path + "/memory/at", headers=h, json=pos()).json()["facts"]
    assert facts[0]["value"] == "船家保管"
