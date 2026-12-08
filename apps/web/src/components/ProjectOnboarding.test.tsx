import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectOnboarding } from "./ProjectOnboarding";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const novel = {
  id: "new-novel",
  title: "The Keeper",
  premise: "A keeper loses the last letter.",
  status: "active",
};
const chapter = {
  id: "first-chapter",
  title: "The letter",
  chapter_number: 1,
  current_version: 1,
  status: "draft",
  summary: "",
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = "novelforge_csrf=; max-age=0";
});

function enterTitle() {
  fireEvent.change(screen.getByLabelText("书名"), {
    target: { value: "The Keeper" },
  });
}

function toggleSettings() {
  fireEvent.click(screen.getByRole("button", { name: "更多作品设置" }));
}

function startWriting() {
  fireEvent.click(screen.getByRole("button", { name: "开始写作" }));
}

describe("Project onboarding", () => {
  it("does not render when closed, and cancels without creating anything", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const close = vi.fn();
    const created = vi.fn();
    const { rerender } = render(
      <ProjectOnboarding open={false} onClose={close} onCreated={created} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<ProjectOnboarding open onClose={close} onCreated={created} />);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(close).toHaveBeenCalledOnce();
    expect(created).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires only a title and preserves optional inputs between toggles", () => {
    render(<ProjectOnboarding open onClose={vi.fn()} onCreated={vi.fn()} />);
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: "开始写作" });
    expect(submit.disabled).toBe(true);
    expect(screen.queryByLabelText(/首章目标/)).toBeNull();
    enterTitle();
    expect(submit.disabled).toBe(false);
    toggleSettings();
    fireEvent.change(screen.getByLabelText(/首章目标/), {
      target: { value: "Find the letter" },
    });
    toggleSettings();
    expect(screen.getByLabelText<HTMLInputElement>("书名").value).toBe("The Keeper");
    toggleSettings();
    expect(screen.getByLabelText<HTMLTextAreaElement>(/首章目标/).value).toBe("Find the letter");
  });

  it("saves the premise, language and genres, then creates an empty draft without an AI call", async () => {
    document.cookie = "novelforge_csrf=onboarding-token";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) =>
        String(input).endsWith("/chapters")
          ? json(chapter, 201)
          : json(novel, 201),
      );
    const created = vi.fn();
    const close = vi.fn();
    render(<ProjectOnboarding open onClose={close} onCreated={created} />);
    toggleSettings();
    fireEvent.change(screen.getByLabelText(/故事构思/), {
      target: { value: novel.premise },
    });
    fireEvent.change(screen.getByLabelText(/题材/), {
      target: { value: "Mystery， Fantasy, Mystery" },
    });
    fireEvent.change(screen.getByLabelText("写作语言"), {
      target: { value: "en" },
    });
    enterTitle();
    fireEvent.change(screen.getByLabelText("第一章标题"), {
      target: { value: "The letter" },
    });
    fireEvent.change(screen.getByLabelText(/首章目标/), {
      target: { value: "Find the letter" },
    });
    startWriting();
    await waitFor(() => expect(created).toHaveBeenCalledWith(novel, chapter));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/novels",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "x-csrf-token": "onboarding-token",
        }),
        body: JSON.stringify({
          title: "The Keeper",
          premise: novel.premise,
          genre: ["Mystery", "Fantasy"],
          language: "en",
          writing_preferences: { first_chapter_goal: "Find the letter" },
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/novels/new-novel/chapters",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          title: "The letter",
          chapter_number: 1,
          status: "draft",
        }),
      }),
    );
    expect(close).toHaveBeenCalledOnce();
  });

  it("can skip the first chapter and creates just a project", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(json(novel, 201));
    const created = vi.fn();
    render(<ProjectOnboarding open onClose={vi.fn()} onCreated={created} />);
    enterTitle();
    toggleSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: "同时创建第一章" }));
    fireEvent.click(screen.getByRole("button", { name: "创建作品" }));
    await waitFor(() => expect(created).toHaveBeenCalledWith(novel, undefined));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retains all fields after a project creation failure and can retry", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ detail: "Storage unavailable" }, 503))
      .mockImplementation(async (input) =>
        String(input).endsWith("/chapters")
          ? json(chapter, 201)
          : json(novel, 201),
      );
    const created = vi.fn();
    render(<ProjectOnboarding open onClose={vi.fn()} onCreated={created} />);
    enterTitle();
    startWriting();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Storage unavailable",
    );
    expect(created).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>("书名").value).toBe("The Keeper");
    startWriting();
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/v1/novels/new-novel/chapters",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ title: "第一章", chapter_number: 1, status: "draft" }),
      }),
    );
  });

  it("retries only the chapter after a partial failure, never creating a duplicate project", async () => {
    let chapterCalls = 0;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        if (!String(input).endsWith("/chapters")) return json(novel, 201);
        return ++chapterCalls === 1
          ? json({ detail: "Chapter unavailable" }, 503)
          : json(chapter, 201);
      });
    const created = vi.fn();
    render(<ProjectOnboarding open onClose={vi.fn()} onCreated={created} />);
    enterTitle();
    startWriting();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Chapter unavailable",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "作品已保存",
    );
    expect(created).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "重试创建第一章" }),
    );
    await waitFor(() => expect(created).toHaveBeenCalledWith(novel, chapter));
    expect(
      fetchMock.mock.calls.filter(([input]) => input === "/api/v1/novels"),
    ).toHaveLength(1);
    expect(chapterCalls).toBe(2);
  });

  it.each(["先进入作品", "关闭新建作品", "Escape"])(
    "returns the saved project through %s after a chapter failure",
    async (action) => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input) =>
          String(input).endsWith("/chapters")
            ? json({ detail: "Try later" }, 503)
            : json(novel, 201),
        );
      const created = vi.fn();
      const close = vi.fn();
      render(<ProjectOnboarding open onClose={close} onCreated={created} />);
      enterTitle();
      startWriting();
      await screen.findByRole("alert");
      if (action === "Escape") fireEvent.keyDown(document, { key: "Escape" });
      else fireEvent.click(screen.getByRole("button", { name: action }));
      expect(created.mock.calls[0][0]).toEqual(novel);
      expect(close).toHaveBeenCalledOnce();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("blocks double submission and closing while creation is in flight", async () => {
    let resolve!: (response: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    const close = vi.fn();
    const created = vi.fn();
    render(<ProjectOnboarding open onClose={close} onCreated={created} />);
    enterTitle();
    toggleSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: "同时创建第一章" }));
    const create = screen.getByRole("button", { name: "创建作品" });
    fireEvent.click(create);
    fireEvent.click(create);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      (
        screen.getByRole("button", {
          name: "关闭新建作品",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    resolve(json(novel, 201));
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
  });

  it("traps keyboard focus and restores it when the dialog closes", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const close = vi.fn();
    const { unmount } = render(
      <ProjectOnboarding open onClose={close} onCreated={vi.fn()} />,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("书名"));
    screen.getByRole("button", { name: "取消" }).focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "关闭新建作品" }),
    );
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "取消" }),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
