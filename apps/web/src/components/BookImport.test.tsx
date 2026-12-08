import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BookImport } from "./BookImport";
import * as taskStorage from "./importTaskStore";

const report = {
  plot: "找到第一封信。",
  setting: "交换信件时需要付出记忆。",
  variants: [
    { title: "银灯", premise: "找回被集市卖掉的时间", setting: "一座漂浮的集市" },
    { title: "集邮者", premise: "找回被信使扣留的记忆", setting: "一座迁徙的邮局" },
  ],
  chapters: [{ title: "第一章", summary: "信出现了。" }],
  characters: [{ name: "渡者", state: "欠三段记忆。" }],
  threads: ["谁寄出了信？"],
};
const novel = { id: "imported", title: "雾灯", premise: "", status: "active" };
const source = { title: "雾灯", text: "# 第一章\n\n信到了。", mode: "continue" };

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status });
}

beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = "novelforge_csrf=; max-age=0";
});

function enterManuscript() {
  fireEvent.change(screen.getByLabelText("书名"), { target: { value: source.title } });
  fireEvent.click(screen.getByRole("button", { name: "手动粘贴正文" }));
  fireEvent.change(screen.getByLabelText("书稿正文"), { target: { value: source.text } });
}

const boundaries = [{ offset: 0, title: "第一章" }];
const progress = (analysis: typeof report) => ({ completed: 1, total: 1, analysis });
async function submitAnalysis() {
  fireEvent.click(screen.getByRole("button", { name: "预览分章" }));
  fireEvent.click(await screen.findByRole("button", { name: "分析书稿" }));
}

describe("Book import", () => {
  it("analyzes only when requested and creates a continuation after explicit review", async () => {
    document.cookie = "novelforge_csrf=import-token";
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(boundaries))
      .mockResolvedValueOnce(json(progress({ ...report, variants: [] })))
      .mockResolvedValueOnce(json(novel, 201));
    const onCreated = vi.fn();
    const onClose = vi.fn();
    render(<BookImport onClose={onClose} onCreated={onCreated} modelProvider="deepseek" activeModel="deepseek-chat" />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "预览分章" }).disabled).toBe(true);
    enterManuscript();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "预览分章" }));
    expect(await screen.findByText(/书稿全文分批发送给DeepSeek API（deepseek-chat）/)).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "分析书稿" }));
    expect(await screen.findByText(/将导入 1 章/)).toBeTruthy();
    expect(screen.getByText("剧情概览")).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith("/api/v1/book-import/analyze/step", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ ...source, boundaries }),
      headers: expect.objectContaining({ "x-csrf-token": "import-token" }),
      signal: expect.any(AbortSignal),
    }));
    fireEvent.click(screen.getByRole("button", { name: "导入并创建续写" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(novel));
    expect(onClose).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toMatchObject({
      ...source,
      analysis: { ...report, variants: [] },
      request_id: expect.stringMatching(/^[\da-f-]{36}$/),
    });
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).not.toHaveProperty("variant_index");
  });

  it("requires a variant and reuses the same create request ID on retry", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(boundaries))
      .mockResolvedValueOnce(json(progress(report)))
      .mockResolvedValueOnce(json({ detail: "暂时无法创建" }, 503))
      .mockResolvedValueOnce(json({ ...novel, title: "集邮者" }, 201));
    const onCreated = vi.fn();
    render(<BookImport onClose={vi.fn()} onCreated={onCreated} />);
    enterManuscript();
    fireEvent.click(screen.getByText("导入用途", { exact: false, selector: "summary" }));
    fireEvent.click(screen.getByRole("radio", { name: /参考书稿构思新作/ }));
    await submitAnalysis();
    const create = await screen.findByRole<HTMLButtonElement>("button", { name: "创建原创作品" });
    expect(create.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /集邮者/ }));
    fireEvent.click(create);
    expect((await screen.findByRole("alert")).textContent).toBe("暂时无法创建");
    fireEvent.click(create);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ ...novel, title: "集邮者" }));
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toMatchObject({ mode: "reference", variant_index: 1 });
    expect(fetch.mock.calls[2][1]?.body).toBe(fetch.mock.calls[3][1]?.body);
  });

  it("stops before requesting any later batch and can resume", async () => {
    let finish: (response: Response) => void = () => {};
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(boundaries))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(json(progress(report)));
    render(<BookImport onClose={vi.fn()} onCreated={vi.fn()} />);
    enterManuscript();
    await submitAnalysis();
    fireEvent.click(screen.getByRole("button", { name: "停止等待" }));
    expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
    finish(json({ completed: 0, total: 1, analysis: null }));
    fireEvent.click(screen.getByRole("button", { name: "分析书稿" }));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("剧情概览")).value).toBe(report.plot);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("imports corrected boundaries without invoking a model", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(boundaries))
      .mockResolvedValueOnce(json(novel, 201));
    const onCreated = vi.fn();
    render(<BookImport onClose={vi.fn()} onCreated={onCreated} modelProvider="mock" />);
    enterManuscript();
    fireEvent.click(screen.getByRole("button", { name: "预览分章" }));
    fireEvent.change(await screen.findByLabelText("章名"), { target: { value: "改过的章名" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "分析书稿" }).disabled).toBe(true);
    expect(screen.getByText(/直接导入只在本机处理/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "直接导入原稿" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(novel));
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toMatchObject({
      ...source, analysis: null, boundaries: [{ offset: 0, title: "改过的章名" }],
    });
  });

  it("loads UTF-8 Markdown and keeps its draft when decoding an invalid file fails", async () => {
    render(<BookImport onClose={vi.fn()} onCreated={vi.fn()} />);
    const input = screen.getByLabelText("选择文件");
    const good = Object.assign(new File([], "传信.md"), {
      arrayBuffer: async () => new TextEncoder().encode(source.text).buffer,
    });
    const invalid = Object.assign(new File([], "无效.txt"), {
      arrayBuffer: async () => Uint8Array.of(255).buffer,
    });
    fireEvent.change(input, { target: { files: [good] } });
    await screen.findByText("已读取 传信.md");
    expect(screen.getByLabelText<HTMLInputElement>("书名").value).toBe("传信");
    fireEvent.click(screen.getByRole("button", { name: "查看或编辑正文" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("书稿正文").value).toBe(source.text);
    fireEvent.change(input, { target: { files: [invalid] } });
    expect((await screen.findByRole("alert")).textContent).toContain("UTF-8");
    expect(screen.getByLabelText<HTMLTextAreaElement>("书稿正文").value).toBe(source.text);
  });

  it("shows how to recover from using the mock model and leaves inputs in place", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(boundaries)).mockResolvedValueOnce(
      json({ code: "MODEL_REQUIRED", detail: "请先在设置中连接写作模型。" }, 422),
    );
    render(<BookImport onClose={vi.fn()} onCreated={vi.fn()} />);
    enterManuscript();
    await submitAnalysis();
    expect((await screen.findByRole("alert")).textContent).toContain("设置与连接");
    expect(screen.getByLabelText<HTMLInputElement>("章名").value).toBe("第一章");
  });
});


it("continues while the dialog is closed and restores the exact manuscript after remount", async () => {
  let saved: unknown;
  vi.spyOn(taskStorage, "importTask").mockImplementation(async (_owner, update) => {
    if (update) saved = update.value;
    return saved as never;
  });
  let finish: (response: Response) => void = () => {};
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(json(boundaries))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const props = { owner: "writer", onClose: vi.fn(), onCreated: vi.fn() };
  const current = render(<BookImport {...props} />);
  await screen.findByLabelText("书名");
  enterManuscript();
  await submitAnalysis();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  current.rerender(<BookImport {...props} open={false} />);
  expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(false);
  finish(json(progress(report)));
  await waitFor(() => expect(saved).toMatchObject({
    source: { ...source, boundaries },
    progress: { completed: 1, analysis: report },
  }));
  current.unmount();
  render(<BookImport {...props} />);
  expect(await screen.findByRole("heading", { name: "核对分析结果" })).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
});
