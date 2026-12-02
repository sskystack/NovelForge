import json
import os
import ssl
from collections.abc import Iterator, Sequence
from urllib import error, request

import certifi

from novelforge.ai.providers import (
    ChatMessage,
    ChatResponse,
    ChatStreamEvent,
    ProviderError,
    ToolCall,
)


def http_failure(code: int) -> ProviderError:
    detail = {
        401: "密钥无效或已过期",
        402: "账户余额不足",
        403: "当前凭据没有访问权限",
        404: "服务路径或模型 ID 不存在",
        429: "请求过于频繁，请稍后重试",
    }.get(code, "请检查服务地址、模型 ID 和服务端状态")
    return ProviderError(f"模型服务返回 HTTP {code}，{detail}。")


class OpenAICompatibleProvider:
    """Small stdlib adapter for OpenAI-compatible chat endpoints."""

    def __init__(
        self, base_url: str, api_key: str, timeout_seconds: float = 30, *, deepseek: bool = False
    ) -> None:
        self.deepseek = deepseek
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds
        # Frozen applications cannot rely on the build machine's OpenSSL CA path.
        try:
            self.ssl_context = ssl.create_default_context(
                cafile=os.environ.get("SSL_CERT_FILE") or certifi.where()
            )
        except (OSError, ssl.SSLError) as exc:
            raise ProviderError("AI provider TLS configuration is invalid") from exc

    def _request(self, endpoint: str, body: dict | None = None) -> request.Request:
        req = request.Request(
            f"{self.base_url}/{endpoint}",
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Content-Type": "application/json"},
        )
        if self.api_key:
            req.add_unredirected_header("Authorization", f"Bearer {self.api_key}")
        return req

    def list_models(self) -> list[str]:
        try:
            with request.urlopen(
                self._request("models"), timeout=self.timeout_seconds, context=self.ssl_context
            ) as response:
                data = json.load(response)
            return sorted({item["id"] for item in data["data"] if isinstance(item["id"], str)})
        except error.HTTPError as exc:
            raise http_failure(exc.code) from exc
        except (OSError, ValueError, TypeError, KeyError) as exc:
            raise ProviderError("无法读取模型列表，请检查服务地址、运行状态和密钥。") from exc

    @staticmethod
    def _body(messages: Sequence[ChatMessage], model: str, tools=()) -> dict:
        serialized = []
        for message in messages:
            item = {"role": message.role, "content": message.content}
            if message.tool_call_id is not None:
                item["tool_call_id"] = message.tool_call_id
            if message.tool_calls:
                item["tool_calls"] = [
                    {
                        "id": call.id,
                        "type": "function",
                        "function": {"name": call.name, "arguments": json.dumps(call.arguments)},
                    }
                    for call in message.tool_calls
                ]
            serialized.append(item)
        body = {"model": model, "messages": serialized}
        if tools:
            body["tools"] = list(tools)
        return body

    def chat(
        self,
        messages: Sequence[ChatMessage],
        *,
        model: str,
        tools=(),
        response_schema=None,
        max_output_tokens=None,
    ) -> ChatResponse:
        body = self._body(messages, model, tools)
        if self.deepseek:
            # Standard chat mode also supports follow-up tool results without reasoning replay.
            body["thinking"] = {"type": "disabled"}
        if max_output_tokens is not None:
            body["max_tokens"] = max_output_tokens
        if response_schema is not None and self.deepseek:
            body["response_format"] = {"type": "json_object"}
            body["messages"].insert(
                0,
                {
                    "role": "system",
                    "content": "Return only JSON matching this schema: "
                    + json.dumps(response_schema),
                },
            )
        elif response_schema is not None:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "novelforge_output", "schema": response_schema},
            }
        try:
            with request.urlopen(
                self._request("chat/completions", body),
                timeout=self.timeout_seconds,
                context=self.ssl_context,
            ) as response:
                data = json.load(response)
        except error.HTTPError as exc:
            raise http_failure(exc.code) from exc
        except (error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise ProviderError("AI provider request failed") from exc
        try:
            choice = data["choices"][0]
            message = choice["message"]
            calls = tuple(
                ToolCall(
                    call["id"], call["function"]["name"], json.loads(call["function"]["arguments"])
                )
                for call in message.get("tool_calls", [])
            )
            content = message.get("content") or ""
            if not isinstance(content, str) or any(
                not isinstance(call.arguments, dict) for call in calls
            ):
                raise TypeError("invalid message content or tool arguments")
            structured = json.loads(content) if response_schema is not None else None
            if structured is not None and not isinstance(structured, dict):
                raise TypeError("structured output must be an object")
            usage = data.get("usage", {})
            return ChatResponse(
                content=content,
                tool_calls=calls,
                model=data.get("model", model),
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
                finish_reason=choice.get("finish_reason", "stop"),
                structured_output=structured,
                raw=data,
            )
        except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
            raise ProviderError("AI provider returned malformed response") from exc

    def stream(
        self, messages: Sequence[ChatMessage], *, model: str, tools=()
    ) -> Iterator[ChatStreamEvent]:
        body = self._body(messages, model, tools)
        body["stream"] = True
        tool_parts: dict[int, dict[str, str]] = {}
        usage: dict = {}
        finish_reason = "stop"
        try:
            with request.urlopen(
                self._request("chat/completions", body),
                timeout=self.timeout_seconds,
                context=self.ssl_context,
            ) as response:
                for line in response:
                    if not line.startswith(b"data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == b"[DONE]":
                        break
                    chunk = json.loads(payload)
                    usage = chunk.get("usage") or usage
                    choices = chunk.get("choices", [])
                    if choices:
                        choice = choices[0]
                        finish_reason = choice.get("finish_reason") or finish_reason
                        delta = choice.get("delta", {})
                        for call in delta.get("tool_calls", []):
                            part = tool_parts.setdefault(
                                call["index"], {"id": "", "name": "", "arguments": ""}
                            )
                            part["id"] += call.get("id", "")
                            function = call.get("function", {})
                            part["name"] += function.get("name", "")
                            part["arguments"] += function.get("arguments", "")
                        if delta.get("content"):
                            yield ChatStreamEvent(content_delta=delta["content"])
            calls = tuple(
                ToolCall(value["id"], value["name"], json.loads(value["arguments"] or "{}"))
                for _, value in sorted(tool_parts.items())
            )
            yield ChatStreamEvent(
                tool_calls=calls,
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
                finish_reason=finish_reason,
            )
        except (error.URLError, TimeoutError, json.JSONDecodeError, KeyError, TypeError) as exc:
            raise ProviderError("AI provider stream failed or returned malformed data") from exc

    def embed(self, texts: Sequence[str], *, model: str) -> list[list[float]]:
        try:
            with request.urlopen(
                self._request("embeddings", {"model": model, "input": list(texts)}),
                timeout=self.timeout_seconds,
                context=self.ssl_context,
            ) as response:
                data = json.load(response)
            vectors = [
                item["embedding"] for item in sorted(data["data"], key=lambda item: item["index"])
            ]
            if len(vectors) != len(texts) or any(
                not isinstance(vector, list) for vector in vectors
            ):
                raise TypeError("embedding count or shape is invalid")
            return vectors
        except (error.URLError, TimeoutError, json.JSONDecodeError, KeyError, TypeError) as exc:
            raise ProviderError("AI provider returned malformed embeddings") from exc
