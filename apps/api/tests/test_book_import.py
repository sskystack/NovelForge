import json
from uuid import uuid4

from test_canon import headers, register_and_login

from novelforge.ai.providers import ChatResponse, ProviderError


def test_corrected_boundaries_allow_lossless_import_without_model(client):
    register_and_login(client)
    h = headers(client)
    source = {"title": "旧稿", "text": "🌙无标题的开头\r\n雨落了。", "mode": "continue"}
    preview = client.post("/api/v1/book-import/preview", headers=h, json=source)
    assert preview.json() == [{"offset": 0, "title": "旧稿"}]
    result = client.post(
        "/api/v1/book-import/create",
        headers=h,
        json={
            **source,
            "boundaries": [
                {"offset": 0, "title": "夜"},
                {"offset": source["text"].index("雨"), "title": "雨"},
            ],
            "request_id": str(uuid4()),
        },
    )
    assert result.status_code == 201, result.text
    path = f"/api/v1/novels/{result.json()['id']}/chapters"
    chapters = client.get(path).json()["items"]
    assert [item["title"] for item in chapters] == ["夜", "雨", "续写"]
    versions = [client.get(f"{path}/{chapter['id']}/versions").json()[0] for chapter in chapters]
    assert "".join(version["markdown"] for version in versions) == source["text"]


def test_book_analysis_retry_only_calls_unfinished_batch(client, monkeypatch):
    register_and_login(client)
    h = headers(client)
    client.patch("/api/v1/settings/ai", headers=h, json={"provider": "openai-compatible"})
    source = {"title": "旧稿", "text": "甲" * 12000 + "乙", "mode": "continue"}
    path = "/api/v1/book-import/analyze/step"
    attempts = []

    class Model:
        def chat(self, messages, **options):
            payload = json.loads(messages[-1].content)
            attempts.append(payload["passages"][0]["text"][0])
            if len(attempts) == 2:
                raise ProviderError("temporary")
            return ChatResponse(
                content=json.dumps(
                    {
                        "plot": "摘要",
                        "setting": "",
                        "characters": [],
                        "threads": [],
                        "chapters": [{"title": "旧稿", "summary": attempts[-1]}],
                    }
                )
            )

    monkeypatch.setattr("novelforge.projects.book_import.create_chat_provider", lambda _: Model())
    assert client.post(path, headers=h, json=source).json()["completed"] == 0
    assert client.post(path, headers=h, json={**source, "completed": 0}).json()["completed"] == 1
    assert client.post(path, headers=h, json={**source, "completed": 1}).status_code == 502
    assert client.post(path, headers=h, json=source).json()["completed"] == 1
    done = client.post(path, headers=h, json={**source, "completed": 1})
    assert done.status_code == 200, done.text
    assert done.json()["analysis"]["chapters"][0]["summary"] == "甲\n乙"
    assert attempts == ["甲", "乙", "乙"]


def test_epub_uses_spine_order_and_ignores_active_content(client):
    from io import BytesIO
    from zipfile import ZipFile

    register_and_login(client)
    buffer = BytesIO()
    with ZipFile(buffer, "w") as book:
        book.writestr(
            "META-INF/container.xml",
            '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
        )
        book.writestr(
            "OPS/book.opf",
            """
            <package><metadata><title>月亮</title></metadata>
              <manifest>
                <item id="b" href="b.xhtml" media-type="application/xhtml+xml"/>
                <item id="a" href="a.xhtml" media-type="application/xhtml+xml"/>
              </manifest>
              <spine><itemref idref="a"/><itemref idref="b"/></spine>
            </package>""",
        )
        book.writestr(
            "OPS/a.xhtml", "<body><h1>开场</h1><p>先到港口</p><script>脚本内容</script></body>"
        )
        book.writestr(
            "OPS/b.xhtml",
            '<body><h1>然后</h1><p>再上船</p><img src="https://invalid.example/x" /></body>',
        )
    result = client.post(
        "/api/v1/book-import/epub",
        headers={**headers(client), "Content-Type": "application/epub+zip"},
        content=buffer.getvalue(),
    )
    assert result.status_code == 200, result.text
    parsed = result.json()
    assert parsed["title"] == "月亮"
    assert [chapter["title"] for chapter in parsed["boundaries"]] == ["开场", "然后"]
    assert parsed["text"].index("再上船") > parsed["text"].index("先到港口")
    assert "脚本内容" not in parsed["text"] and "https:" not in parsed["text"]
