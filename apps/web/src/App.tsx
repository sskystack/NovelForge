import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  ChevronDown,
  Check,
  ChevronRight,
  ClipboardList,
  FileText,
  Focus,
  History,
  Library,
  LoaderCircle,
  LogOut,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  ApiError,
  api,
  csrfHeaders,
  initializeApi,
  isDesktop,
  request,
  setSessionToken,
} from "./api";
import { parseMarkdown, serializeMarkdown } from "./markdown";
import { AgentWorkspace } from "./components/AgentWorkspace";
import { KnowledgeWorkspace } from "./components/KnowledgeWorkspace";
import { SettingsDialog } from "./components/SettingsDialog";
import { BookStoryGuide } from "./components/StoryGuide";
import { ProjectArchive } from "./components/ProjectArchive";
import { BookImport } from "./components/BookImport";
import { ProjectOnboarding } from "./components/ProjectOnboarding";
import { savedParagraphs } from "./components/memoryPosition";
import { ManuscriptEditor } from "./components/ManuscriptEditor";

import { ChapterFinalize } from "./components/ChapterFinalize";
import { ChapterPlan } from "./components/ChapterPlan";
import type { ChapterChanges } from "./components/ChapterPlan";
import { DraftComparison } from "./components/LocalDraft";
import { clearUnchangedDraft, draftKey, readDrafts, storeDraft } from "./components/draftStore";
import type { Draft } from "./components/draftStore";

type User = { id: string; email: string; display_name: string };
type Novel = { id: string; title: string; premise: string; status: string };
type Chapter = {
  id: string;
  title: string;
  chapter_number: number | null;
  outline_node_id?: string | null;
  current_version: number;
  status: string;
  summary: string;
};
type Version = {
  id: string;
  version_number: number;
  content_format: "tiptap" | "markdown";
  tiptap_json: Record<string, unknown> | null;
  markdown: string | null;
  created_at: string;
};
function versionDraft(version: Version, base: string): Draft {
  return {
    mode: version.content_format === "markdown" ? "markdown" : "rich",
    markdown: version.markdown || "",
    richContent: version.tiptap_json || { type: "doc", content: [] },
    base,
    updated: 0,
  };
}

function VersionPreview({ version, current }: { version: Version; current: boolean }) {
  const content = versionDraft(version, "");
  const text = content.mode === "markdown" ? content.markdown : serializeMarkdown(content.richContent);
  return (
    <section className="history-document">
      <h3>{current ? "当前保存版本" : `版本 ${version.version_number}`}</h3>
      {text.trim() ? <pre>{text}</pre> : <p className="muted">这一版没有正文。</p>}
    </section>
  );
}

type Mode = "rich" | "markdown";
type WritingPosition = { paragraph: number; source: string; selectionStart: number; mode: Mode };
type MemoryTarget = {
  chapterId: string;
  paragraph: number;
  source: string;
  click: number;
  excerpt?: boolean;
  selectionStart?: number;
  mode?: Mode;
};
type Generation = {
  id: string;
  status: string;
  output: { markdown?: string; source_ids?: string[] };
  expected_version: number | null;
  error_message?: string;
};
type Analysis = {
  id: string;
  chapter_version_id: string;
  summary_candidate: string;
  candidates: {
    events: unknown[];
    character_states: unknown[];
    consistency_warnings: unknown[];
  };
  proposal_ids: string[];
};
type AnalysisProposal = {
  id: string;
  proposal_type: string;
  payload: Record<string, unknown>;
  evidence: Record<string, unknown>;
  status: string;
};

function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (user: User) => void;
}) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (register)
        await api<User>("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, display_name: displayName }),
          headers: csrfHeaders(),
        });
      const result = await api<User>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        headers: csrfHeaders(),
      });
      setSessionToken(
        result.response.headers.get("X-NovelForge-Session") || "",
      );
      onAuthenticated(result.data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "登录失败，请检查输入后重试。",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth-shell auth-login">
      <section className="auth-introduction">
        <div className="brand-mark">
          <BookOpen size={23} /> NovelForge
        </div>
        <h2>每一本书，<br />从一句开始。</h2>
        <p>在 Mac 上写长篇，整理设定，回到上次写到的地方。</p>
      </section>
      <section className="auth-card">
        <h1>{register ? "创建本地账户" : "登录工作空间"}</h1>
        <form onSubmit={submit}>
          {register && (
            <label>
              显示名称
              <input
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>
          )}
          <label>
            邮箱
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {register && (
            <p className="field-hint">
              密码至少 12 个字符。账户保存在本地服务。
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" type="submit" disabled={busy}>
            {busy ? "处理中…" : register ? "创建账户" : "登录"}
            <ArrowUpRight size={16} />
          </button>
        </form>
        <button
          className="link-button"
          onClick={() => setRegister((value) => !value)}
        >
          {register ? "已有账户？登录" : "注册本地账户"}
        </button>
      </section>
    </main>
  );
}

function Workspace({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => Promise<void>;
}) {
  const [novels, setNovels] = useState<Novel[]>([]);
  const [novel, setNovel] = useState<Novel | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [mode, setMode] = useState<Mode>("rich");
  const [richContent, setRichContent] = useState<Record<string, unknown>>({
    type: "doc",
    content: [],
  });
  const [markdown, setMarkdown] = useState("");
  const [etag, setEtag] = useState("");
  const [comparison, setComparison] = useState<Draft | null>(null);
  const [draftStored, setDraftStored] = useState(false);
  const loadedDraft = useRef<{ key: string; raw: string } | null>(null);
  const ownedDraft = useRef<string | null>(null);
  const latestTyping = useRef<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [chapterFilter, setChapterFilter] = useState("");
  const [focusChapter, setFocusChapter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generation, setGeneration] = useState<Generation | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysisProposals, setAnalysisProposals] = useState<
    AnalysisProposal[]
  >([]);
  const [busyAI, setBusyAI] = useState(false);
  const [serviceStatus, setServiceStatus] = useState<
    "checking" | "ready" | "unavailable"
  >("checking");
  const [selecting, setSelecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<"manuscript" | "knowledge" | "agent" | "guide">(
    "manuscript",
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState<string | null>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const mainContent = useRef<HTMLDivElement>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryTarget, setMemoryTarget] = useState<MemoryTarget>();
  const [memoryReturn, setMemoryReturn] = useState<(WritingPosition & { chapterId: string }) | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [activeModel, setActiveModel] = useState("");
  const [provider, setProvider] = useState<string | null>(null);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const [startInGuide, setStartInGuide] = useState(false);
  const closeOnboarding = useCallback(() => { setOnboardingOpen(false); setStartInGuide(false); }, []);
  const selection = useRef(0);
  const editRevision = useRef(0);
  const dirtyRef = useRef(false);
  const mutation = useRef(false);
  const refreshProvider = useCallback(() => {
    void api<{ provider: string; chat_model: string }>("/settings/ai")
      .then(({ data }) => { setProvider(data.provider); setActiveModel(data.chat_model); })
      .catch(() => setProvider(null));
  }, []);
  useEffect(() => {
    refreshProvider();
  }, [refreshProvider]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if ((dirtyRef.current && !draftStored) || mutation.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draftStored]);
  const setDocumentDirty = useCallback((value: boolean) => {
    if (value) editRevision.current += 1;
    dirtyRef.current = value;
    setDirty(value);
  }, []);
  const canNavigate = () => {
    if ((dirtyRef.current && !draftStored) || mutation.current) {
      setError(
        "请先保存当前修改，再切换章节、创建作品或退出。",
      );
      return false;
    }
    return true;
  };

  useEffect(() => {
    let active = true;
    const check = () =>
      void request("/ready")
        .then(() => {
          if (active) setServiceStatus("ready");
        })
        .catch(() => {
          if (active) setServiceStatus("unavailable");
        });
    check();
    const timer = window.setInterval(check, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const loadChapterFor = useCallback(
    async (
      selectedNovel: Novel,
      selected: Chapter,
      requestId = ++selection.current,
    ) => {
      setSelecting(true);
      setError("");
      try {
        const [detail, history] = await Promise.all([
          api<Chapter>(`/novels/${selectedNovel.id}/chapters/${selected.id}`),
          api<Version[]>(
            `/novels/${selectedNovel.id}/chapters/${selected.id}/versions`,
          ),
        ]);
        if (requestId !== selection.current) return;
        const latest = history.data.find(
          (version) => version.version_number === detail.data.current_version,
        );
        if (!latest)
          throw new Error(
            "章节在加载时已更新，请重新选择章节。",
          );
        const currentEtag =
          detail.response.headers.get("ETag") || `"${detail.data.current_version}"`;
        setChapter(detail.data);
        const saved = versionDraft(latest, currentEtag);
        const pending = readDrafts(draftKey(user.id, selected.id)).find(({ draft }) => {
          if (draft.mode !== saved.mode) return true;
          return draft.mode === "markdown" ? draft.markdown !== saved.markdown
            : JSON.stringify(draft.richContent) !== JSON.stringify(saved.richContent);
        });
        const document = pending?.draft || saved;
        loadedDraft.current = pending ?? null;
        ownedDraft.current = null;
        latestTyping.current = pending?.draft ?? null;
        setMode(document.mode);
        setMarkdown(document.markdown);
        setRichContent(document.richContent);
        setEtag(document.base);
        setVersions(history.data);
        setDraftStored(Boolean(pending));
        setComparison(pending && document.base !== currentEtag ? saved : null);
        try {
          localStorage.setItem(`novelforge.last-project:${user.id}`, selectedNovel.id);
          localStorage.setItem(`novelforge.last-chapter:${user.id}:${selectedNovel.id}`, selected.id);
        } catch { /* Position is optional when storage is unavailable. */ }
        setGeneration(null);
        setAnalysis(null);
        setAnalysisProposals([]);
        setBusyAI(false);
        setDocumentDirty(Boolean(pending));
        setNotice(pending ? "已恢复本地草稿" : "");
        if (detail.data.status === "review") {
          try {
            const { data: pendingProposals } = await api<AnalysisProposal[]>(
              `/novels/${selectedNovel.id}/ai/analysis-proposals?chapter_version_id=${latest.id}&status=pending`,
            );
            if (requestId !== selection.current) return;
            setAnalysisProposals(pendingProposals);
          } catch {
            if (requestId === selection.current) setError("无法读取这章的待审核提案。");
          }
        }
      } catch (requestError) {
        if (requestId === selection.current)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "无法加载章节。",
          );
      } finally {
        if (requestId === selection.current) setSelecting(false);
      }
    },
    [setDocumentDirty, user.id],
  );

  const loadProject = useCallback(
    async (selected: Novel, preferLast = false, focusOnOpen = false) => {
      const requestId = ++selection.current;
      setSelecting(true);
      setError("");
      try {
        const items: Chapter[] = [];
        let cursor: string | null = null;
        do {
          const path: string = `/novels/${selected.id}/chapters?limit=100` +
            (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
          const page = await api<{ items: Chapter[]; next_cursor: string | null }>(path);
          if (requestId !== selection.current) return;
          items.push(...page.data.items);
          cursor = page.data.next_cursor;
        } while (cursor);
        setNovel(selected);
        setChapterFilter("");
        setMemoryReturn(null);
        setMemoryTarget(undefined);
        setFocusChapter(null);
        setChapter(null);
        setVersions([]);
        setChapters(items);
        setGeneration(null);
        setAnalysis(null);
        setAnalysisProposals([]);
        setBusyAI(false);
        let lastChapter: string | null = null;
        try { lastChapter = localStorage.getItem(`novelforge.last-chapter:${user.id}:${selected.id}`); }
        catch { /* Fall back to the first chapter. */ }
        const target = preferLast ? items.at(-1) : items.find((item) => item.id === lastChapter) || items[0];
        if (target) {
          if (focusOnOpen) setFocusChapter(target.id);
          await loadChapterFor(selected, target, requestId);
        }
        else {
          setEtag("");
          setRichContent({ type: "doc", content: [] });
          setMarkdown("");
          setDocumentDirty(false);
        }
      } catch (requestError) {
        if (requestId === selection.current)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "无法加载作品。",
          );
      } finally {
        if (requestId === selection.current) setSelecting(false);
      }
    },
    [loadChapterFor, setDocumentDirty, user.id],
  );
  const loadChapter = async (selected: Chapter) => {
    if (!novel || !canNavigate()) return;
    setFocusChapter(null);
    setMemoryReturn(null);
    setMemoryTarget(undefined);
    setView("manuscript");
    await loadChapterFor(novel, selected);
  };

  useEffect(() => {
    let active = true;
    api<Novel[]>("/novels")
      .then(async (result) => {
        if (active) {
          setNovels(result.data);
          let lastProject: string | null = null;
          try { lastProject = localStorage.getItem(`novelforge.last-project:${user.id}`); }
          catch { /* Fall back to the first project. */ }
          const selected = result.data.find((item) => item.id === lastProject) || result.data[0];
          if (selected) await loadProject(selected);
        }
      })
      .catch((requestError) => {
        if (active)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "无法加载作品列表。",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadProject, user.id]);

  const createChapter = async () => {
    if (!novel || !canNavigate()) return;
    mutation.current = true;
    const chapterNumber =
      Math.max(0, ...chapters.map((item) => item.chapter_number || 0)) + 1;
    const title = `第 ${chapterNumber} 章`;
    try {
      const result = await api<Chapter>(`/novels/${novel.id}/chapters`, {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ title, chapter_number: chapterNumber }),
      });
      setChapterFilter("");
      setFocusChapter(result.data.id);
      setView("manuscript");
      setChapters((items) => [...items, result.data]);
      await loadChapterFor(novel, result.data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法创建章节。",
      );
    } finally {
      mutation.current = false;
    }
  };

  const recordDraft = (document: Pick<Draft, "mode" | "markdown" | "richContent">, base = etag) => {
    setDocumentDirty(true);
    setFocusChapter(null);
    setNotice("");
    if (!chapter) return;
    latestTyping.current = { ...document, base, updated: Date.now() };
    try {
      const key = storeDraft(draftKey(user.id, chapter.id), latestTyping.current);
      ownedDraft.current = key;
      setDraftStored(true);
    } catch {
      setDraftStored(false);
      setError("本机草稿未能保存。请保持编辑器打开并手动保存。");
    }
  };

  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode) return;
    try {
      if (nextMode === "markdown") {
        const value = serializeMarkdown(richContent);
        setMarkdown(value);
        recordDraft({ mode: nextMode, markdown: value, richContent });
      } else {
        const value = parseMarkdown(markdown);
        setRichContent(value);
        recordDraft({ mode: nextMode, markdown, richContent: value });
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法安全转换当前内容，请保留原格式。",
      );
      return;
    }
    setMode(nextMode);
  };

  const updateChapterDetails = async (changes: ChapterChanges) => {
    if (!novel || !chapter || dirtyRef.current || mutation.current) return;
    const path = `/novels/${novel.id}/chapters/${chapter.id}`;
    mutation.current = true;
    setSaving(true);
    try {
      const result = await api<Chapter>(path, {
        method: "PATCH",
        headers: { ...csrfHeaders(), "If-Match": etag },
        body: JSON.stringify(changes),
      });
      setChapter(result.data);
      setEtag(result.response.headers.get("ETag") || `"${result.data.current_version}"`);
      setChapters((items) => items.map((item) => item.id === result.data.id ? result.data : item)
        .sort((a, b) => (a.chapter_number ?? Infinity) - (b.chapter_number ?? Infinity)));
      setGeneration(null);
      setAnalysis(null);
      setAnalysisProposals([]);
      try { setVersions((await api<Version[]>(path + "/versions")).data); }
      catch { setVersions([]); setError("章节已保存，版本列表暂时无法更新。"); }
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const resolveComparison = (replacement?: string) => {
    if (!comparison) return;
    const nextMode = replacement === undefined ? mode : "markdown";
    const nextMarkdown = replacement ?? markdown;
    setMode(nextMode);
    setMarkdown(nextMarkdown);
    setEtag(comparison.base);
    recordDraft({ mode: nextMode, markdown: nextMarkdown, richContent }, comparison.base);
    setComparison(null);
  };

  const save = async () => {
    if (!novel || !chapter || !etag || mutation.current || comparison) return;
    mutation.current = true;
    setSaving(true);
    const revision = editRevision.current;
    setNotice("");
    setError("");
    try {
      const payload =
        mode === "markdown"
          ? { content_format: "markdown", markdown }
          : { content_format: "tiptap", content: richContent };
      const result = await api<Chapter>(
        `/novels/${novel.id}/chapters/${chapter.id}`,
        {
          method: "PATCH",
          headers: { ...csrfHeaders(), "If-Match": etag },
          body: JSON.stringify(payload),
        },
      );
      setChapter(result.data);
      setEtag(
        result.response.headers.get("ETag") ||
          `"${result.data.current_version}"`,
      );
      setGeneration(null);
      setAnalysis(null);
      setAnalysisProposals([]);
      if (revision === editRevision.current) {
        try {
          if (ownedDraft.current) localStorage.removeItem(ownedDraft.current);
          if (loadedDraft.current) clearUnchangedDraft(loadedDraft.current);
        } catch { /* Saved server version remains durable. */ }
        ownedDraft.current = null;
        loadedDraft.current = null;
        latestTyping.current = null;
        setDraftStored(false);
        setDocumentDirty(false);
        setNotice("");
      } else if (latestTyping.current) {
        latestTyping.current = { ...latestTyping.current, base: result.response.headers.get("ETag") || `"${result.data.current_version}"` };
        try {
          ownedDraft.current = storeDraft(draftKey(user.id, chapter.id), latestTyping.current);
          setDraftStored(true);
        } catch {
          setDraftStored(false);
          setError("最新草稿未能写入本机，请重新保存。");
        }
      }
      try {
        setVersions(
          (
            await api<Version[]>(
              `/novels/${novel.id}/chapters/${chapter.id}/versions`,
            )
          ).data,
        );
      } catch {
        setError(
          "正文已保存，但版本列表刷新失败。恢复历史前请重新加载。",
        );
      }
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === "CHAPTER_VERSION_CONFLICT") {
        try {
          const path = `/novels/${novel.id}/chapters/${chapter.id}`;
          const { data: detail } = await api<Chapter>(path);
          const { data: history } = await api<Version[]>(path + "/versions");
          const version = history.find((item) => item.version_number === detail.current_version);
          if (!version) throw new Error("对照版本正在更新，请重试。");
          setVersions(history);
          setComparison(versionDraft(version, `"${detail.current_version}"`));
        } catch {
          setError("无法取得用于比较的服务器版本。本地草稿已保留，请重试保存。");
        }
      } else
        setError(
          requestError instanceof Error ? requestError.message : "保存失败。",
        );
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const restore = async (version: Version) => {
    if (!novel || !chapter || dirtyRef.current || !canNavigate()) return;
    mutation.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await api<Chapter>(
        `/novels/${novel.id}/chapters/${chapter.id}/restore/${version.id}`,
        { method: "POST", headers: { ...csrfHeaders(), "If-Match": etag } },
      );
      setEtag(
        result.response.headers.get("ETag") ||
          `"${result.data.current_version}"`,
      );
      await loadChapterFor(novel, result.data);
      setNotice("历史内容已恢复为新版本。");
      setPreviewVersion(null);
    } catch (requestError) {
      setError(
        requestError instanceof Error &&
          requestError.message.includes("CHAPTER_VERSION_CONFLICT")
          ? "章节已被更新，请重新加载后再恢复历史。"
          : requestError instanceof Error
            ? requestError.message
            : "恢复失败。",
      );
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const generateDraft = async () => {
    if (!novel || !chapter || dirtyRef.current || mutation.current || busyAI)
      return;
    const requestId = selection.current;
    setBusyAI(true);
    setError("");
    try {
      const result = await api<Generation>(
        `/novels/${novel.id}/ai/generations`,
        {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({
            chapter_id: chapter.id,
            task_profile: "writing",
            instructions: "Continue this chapter in the established voice.",
          }),
        },
      );
      if (requestId !== selection.current) return;
      if (result.data.status !== "succeeded")
        throw new Error(
          result.data.error_message ||
            "生成失败，正文没有改动。",
        );
      setGeneration(result.data);
    } catch (requestError) {
      if (requestId === selection.current)
        setError(
          requestError instanceof Error
            ? requestError.message
            : "生成失败。",
        );
    } finally {
      if (requestId === selection.current) setBusyAI(false);
    }
  };

  const acceptDraft = async () => {
    if (!novel || !chapter || !generation || !canNavigate()) return;
    mutation.current = true;
    setSaving(true);
    try {
      await api(`/novels/${novel.id}/ai/generations/${generation.id}/accept`, {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ expected_version: chapter.current_version }),
      });
      setGeneration(null);
      await loadChapterFor(novel, chapter);
      setNotice("预览已采纳为正文新版本。");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法采纳预览。",
      );
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const analyzeLatest = async () => {
    if (
      !novel ||
      !versions[0] ||
      dirtyRef.current ||
      mutation.current ||
      busyAI
    )
      return;
    const requestId = selection.current;
    setBusyAI(true);
    try {
      const result = await api<Analysis>(
        `/novels/${novel.id}/ai/analysis/${versions[0].id}`,
        { method: "POST", headers: csrfHeaders() },
      );
      const proposals = await api<AnalysisProposal[]>(
        `/novels/${novel.id}/ai/analysis-proposals?chapter_version_id=${versions[0].id}`,
      );
      if (requestId !== selection.current) return;
      setAnalysis(result.data);
      setAnalysisProposals(proposals.data);
    } catch (requestError) {
      if (requestId === selection.current)
        setError(
          requestError instanceof Error
            ? requestError.message
            : "版本分析失败。",
        );
    } finally {
      if (requestId === selection.current) setBusyAI(false);
    }
  };

  const decideAnalysisProposal = async (
    proposal: AnalysisProposal,
    decision: "approve" | "reject",
  ) => {
    if (!novel) return;
    try {
      await api(
        `/novels/${novel.id}/ai/analysis-proposals/${proposal.id}/${decision}`,
        {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({ reason: "Reviewed in chapter workspace" }),
        },
      );
      setAnalysisProposals((items) =>
        items.filter((item) => item.id !== proposal.id),
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法审核提案。",
      );
    }
  };

  const applySummaryCandidate = async () => {
    if (!novel || !chapter || !analysis || dirtyRef.current || !canNavigate()) return;
    if (analysis.chapter_version_id !== versions[0]?.id) {
      setError(
        "这份分析来自旧版本，请重新分析最新保存的正文。",
      );
      return;
    }
    mutation.current = true;
    setSaving(true);
    try {
      const result = await api<Chapter>(
        `/novels/${novel.id}/chapters/${chapter.id}`,
        {
          method: "PATCH",
          headers: { ...csrfHeaders(), "If-Match": etag },
          body: JSON.stringify({ summary: analysis.summary_candidate }),
        },
      );
      setChapter(result.data);
      setEtag(
        result.response.headers.get("ETag") ||
          `"${result.data.current_version}"`,
      );
      setVersions(
        (
          await api<Version[]>(
            `/novels/${novel.id}/chapters/${chapter.id}/versions`,
          )
        ).data,
      );
      setNotice("摘要已采纳为章节新版本。");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法采纳摘要。",
      );
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const reconnect = async () => {
    setServiceStatus("checking");
    try {
      await initializeApi(true);
      await request("/ready");
      setServiceStatus("ready");
      setError("");
    } catch (requestError) {
      setServiceStatus("unavailable");
      setError(
        requestError instanceof Error
          ? requestError.message
          : "本地服务无法重新启动。",
      );
    }
  };
  const signOut = async () => {
    if (!canNavigate()) return;
    try {
      await onLogout();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "退出失败，请重试。",
      );
    }
  };

  const savedLines = useMemo(() => savedParagraphs(versions.find(v => v.version_number === chapter?.current_version)), [versions, chapter?.current_version]);
  const versionLabel = useMemo(
    () =>
      chapter ? `版本 ${chapter.current_version}` : "未选择章节",
    [chapter],
  );
  const plainText = useMemo(
    () => (mode === "markdown" ? markdown : serializeMarkdown(richContent)),
    [mode, markdown, richContent],
  );
  const wordCount = useMemo(
    () =>
      (
        plainText.match(/[\u3400-\u9fff]|[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g) ||
        []
      ).length,
    [plainText],
  );
  const libraryVisible = libraryOpen || !novel;
  const visibleChapters = chapters.filter((item) =>
    `${item.chapter_number ?? ""} ${item.title}`.toLocaleLowerCase().includes(chapterFilter.trim().toLocaleLowerCase()),
  );
  const currentVersion = versions.find((version) => version.version_number === chapter?.current_version);
  const selectedVersion = versions.find((version) => version.id === previewVersion) ?? currentVersion;
  const showOnboarding = (guide = false) => {
    if (!canNavigate()) return;
    setStartInGuide(guide);
    setOnboardingOpen(true);
  };
  const showImport = () => {
    if (canNavigate()) setImportOpen(true);
  };
  const openProject = (item: Novel) => {
    if (!canNavigate()) return;
    setLibraryOpen(false);
    setView("manuscript");
    setFocusMode(false);
    if (item.id !== novel?.id) void loadProject(item);
  };
  const changeView = (next: typeof view) => {
    setView(next);
    setFocusChapter(null);
  };
  useEffect(() => {
    if (libraryVisible || view !== "manuscript" || !memoryTarget || memoryTarget.chapterId !== chapter?.id) {
      mainContent.current?.scrollTo?.(0, 0);
    }
  }, [chapter?.id, libraryVisible, memoryTarget, view]);
  useEffect(() => {
    const dialog = historyDialog.current;
    if (historyOpen && dialog && !dialog.open) dialog.showModal();
    if (!historyOpen && dialog?.open) dialog.close();
  }, [historyOpen]);
  const openHistory = () => {
    setError("");
    setPreviewVersion(currentVersion?.id ?? null);
    setHistoryOpen(true);
  };
  const goToMemory = (target: Omit<MemoryTarget, "click">) => {
    const selected = chapters.find((item) => item.id === target.chapterId);
    if (!novel || !selected || (target.chapterId !== chapter?.id && !canNavigate())) return false;
    setMemoryTarget((current) => ({ ...target, click: (current?.click ?? 0) + 1 }));
    setFocusChapter(null);
    setView("manuscript");
    setFocusMode(false);
    if (target.chapterId !== chapter?.id) void loadChapterFor(novel, selected);
    return true;
  };
  const locateMemory = (chapterId: string, paragraph: number, source: string, origin?: WritingPosition) => {
    if (goToMemory({ chapterId, paragraph, source, excerpt: Boolean(origin) })) {
      setMemoryReturn((previous) => {
        if (!origin) return null;
        return previous ?? (chapter ? { ...origin, chapterId: chapter.id } : null);
      });
    }
  };
  const returnToWriting = () => {
    if (memoryReturn && goToMemory(memoryReturn)) setMemoryReturn(null);
  };

  return (
    <main
      className={`workspace ${libraryVisible ? "library-view" : focusMode ? "focus-mode" : ""}`}
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
          if (dirty && !saving) void save();
        }
      }}
    >
      <a href="#main-content" className="skip-link">
        跳到正文工作区
      </a>
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark"><span className="brand-icon"><BookOpen size={17} /></span> NovelForge</div>
          {novel && (
            <button className="topbar-library" type="button" onClick={() => {
              if (libraryVisible) openProject(novel);
              else if (canNavigate()) setLibraryOpen(true);
            }}>
              {libraryVisible ? "返回书稿" : "作品库"}
              {libraryVisible ? <ArrowRight size={15} /> : <ChevronDown size={15} />}
            </button>
          )}
        </div>
        <div className="top-actions">
          {serviceStatus === "unavailable" && (
            <>
              <span className="service-label" role="status">本地服务离线</span>
              <button className="secondary" onClick={() => void reconnect()}>重新连接</button>
            </>
          )}
          {!libraryVisible && view === "manuscript" && chapter && !selecting && (
            <div className="editor-actions">
              <span className={`save-state ${dirty && !draftStored ? "unsaved" : ""}`} role="status">
                {saving
                  ? "正在保存版本…"
                  : dirty
                    ? draftStored ? "草稿已保存在本机" : "草稿保存失败"
                    : notice || `已保存 · ${versionLabel}`}
              </span>
              <button
                className="secondary save-button"
                title="存为版本（⌘S）"
                disabled={!dirty || saving || Boolean(comparison)}
                onClick={() => void save()}
              >
                <Save size={15} /> 存为版本
              </button>
            </div>
          )}
          <BookImport
            key={user.id}
            owner={user.id}
            open={importOpen}
            modelProvider={provider}
            activeModel={activeModel}
            onConfigureModel={() => setSettingsOpen(true)}
            onOpen={showImport}
            onAgentRuns={novel ? () => {
              if (canNavigate()) {
                setLibraryOpen(false);
                changeView("agent");
              }
            } : undefined}
            onClose={() => setImportOpen(false)}
            onCreated={(created) => {
              setImportOpen(false);
              setLibraryOpen(false);
              setNovels((items) => [created, ...items.filter((item) => item.id !== created.id)]);
              setView("manuscript");
              setFocusMode(false);
              void loadProject(created, true);
            }}
          />
          <button className="icon-button" title="设置与连接" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={18} />
          </button>
          <details className="workspace-menu account-menu">
            <summary className="icon-button" aria-label="账户菜单"><MoreHorizontal size={20} /></summary>
            <div className="workspace-popover">
              <p className="menu-account-name">{user.display_name || user.email}</p>
              <button type="button" onClick={() => void signOut()}><LogOut size={15} /> 退出登录</button>
            </div>
          </details>
        </div>
      </header>
      <div className="workspace-grid">
        {!libraryVisible && novel && (
          <aside className="sidebar" aria-label="项目导航">
            <div className="book-switcher">
              <button className="project-item selected" title="切换作品" onClick={() => {
                if (canNavigate()) setLibraryOpen(true);
              }}>
                <span className="book-spine-icon"><BookOpen size={17} /></span>
                <span>{novel.title}</span>
              </button>
              <ProjectArchive novel={novel} onRestored={(created) => {
                setNovels((items) => [created, ...items.filter((item) => item.id !== created.id)]);
                openProject(created);
              }} />
            </div>
            <section className="chapter-navigation">
              <div className="sidebar-heading">
                <span>章节 <span className="chapter-count">{chapters.length}</span></span>
                <button className="icon-button" onClick={() => void createChapter()} title="添加章节">
                  <Plus size={17} />
                </button>
              </div>
              {chapters.length > 0 && (
                <label className="chapter-search">
                  <Search size={15} aria-hidden="true" />
                  <input aria-label="搜索章节" type="search" placeholder="搜索章节" value={chapterFilter} onChange={(event) => setChapterFilter(event.target.value)} />
                </label>
              )}
              <nav className="chapter-list" aria-label="章节目录">
                {visibleChapters.map((item) => (
                  <button
                    className={`chapter-item ${chapter?.id === item.id ? "active" : ""}`}
                    aria-current={chapter?.id === item.id ? "true" : undefined}
                    title={item.title}
                    aria-label={`${item.chapter_number ? `${item.chapter_number}. ` : ""}${item.title}`}
                    key={item.id}
                    onClick={() => void loadChapter(item)}
                  >
                    <span className="chapter-number" aria-hidden="true">
                      {String(item.chapter_number || "—").padStart(2, "0")}
                    </span>
                    <span className="chapter-label">{item.title}</span>
                  </button>
                ))}
              </nav>
              {chapterFilter && !visibleChapters.length && <p className="small muted chapter-search-empty">没有匹配的章节</p>}
            </section>
            <nav className="workspace-nav" aria-label="作品工具">
              <button className={view === "manuscript" ? "active" : ""} aria-current={view === "manuscript" ? "page" : undefined} onClick={() => changeView("manuscript")}>
                <FileText size={16} /> 书稿
              </button>
              <button className={view === "knowledge" ? "active" : ""} aria-current={view === "knowledge" ? "page" : undefined} onClick={() => changeView("knowledge")}>
                <Library size={16} /> 知识与设定
              </button>
              <button className={view === "guide" ? "active" : ""} aria-current={view === "guide" ? "page" : undefined} onClick={() => changeView("guide")}>
                <Sparkles size={16} /> 构思
              </button>
              <button className={view === "agent" ? "active" : ""} aria-current={view === "agent" ? "page" : undefined} onClick={() => changeView("agent")}>
                <Bot size={16} /> 检查与任务
              </button>
            </nav>
          </aside>
        )}
        <div ref={mainContent} id="main-content" className="main-content" tabIndex={-1}>
          {libraryVisible || !novel ? (
            <section className="library-content" aria-labelledby="library-title">
              {loading ? (
                <div className="empty-state" role="status"><LoaderCircle className="spin" size={22} /> 正在打开作品库…</div>
              ) : (
                <>
                  <header className="library-heading">
                    <h1 id="library-title">作品库</h1>
                    {novels.length > 0 && <div className="library-actions">
                      <button className="secondary" onClick={showImport}><Upload size={16} /> 导入书稿</button>
                      <button className="primary" onClick={() => showOnboarding()}><Plus size={17} /> 开始写新书</button>
                    </div>}
                  </header>
                  {novels.length === 0 ? (
                    <div className="library-welcome">
                      <div className="library-welcome-copy">
                        <h2>写下第一句</h2>
                        <p>给新书起个名字，打开第一章。<br />也可以带上已有的书稿，从上次写到的地方继续。</p>
                        <div className="library-actions">
                          <button className="primary" onClick={() => showOnboarding()}>开始写新书 <ArrowRight size={18} /></button>
                          <button className="secondary" onClick={showImport}><Upload size={16} /> 导入书稿</button>
                        </div>
                        <button className="text-button" onClick={() => showOnboarding(true)}>先聊聊灵感 <ArrowUpRight size={15} /></button>
                      </div>
                      <div className="library-book-art" aria-hidden="true"><span /><span /><span /></div>
                    </div>
                  ) : (
                    <>
                      <ul className="library-books">
                        {novels.map((item) => (
                          <li key={item.id}>
                            <button className="library-book" onClick={() => openProject(item)}>
                              <span className="library-book-cover" aria-hidden="true"><BookOpen size={21} strokeWidth={1.4} /></span>
                              <span className="library-book-copy">
                                <strong>{item.title}</strong>
                                {item.premise && <span>{item.premise}</span>}
                                <span className="library-resume">{item.id === novel?.id ? "继续写作" : "打开书稿"} <ArrowRight size={14} /></span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      <button className="text-button library-idea" onClick={() => showOnboarding(true)}>先聊聊新书的灵感 <ArrowUpRight size={15} /></button>
                    </>
                  )}
                  <div className="library-archive">
                    <ProjectArchive novel={null} onRestored={(created) => {
                      setNovels((items) => [created, ...items.filter((item) => item.id !== created.id)]);
                      openProject(created);
                    }} />
                  </div>
                </>
              )}
            </section>
          ) : view === "manuscript" ? (
            <section className="editor-area" aria-label="书稿工作区">
              {loading || selecting ? (
                <div className="empty-state" role="status">
                  <LoaderCircle className="spin" size={25} />
                  <p>正在加载作品…</p>
                </div>
              ) : novel ? (
                <>
                  <div className="editor-topline">
                    <div className="breadcrumb">
                      <BookOpen size={14} />
                      <span>{novel.title}</span>
                      <ChevronRight size={13} />
                      <span>书稿</span>
                    </div>
                    <div className="editor-view-actions">
                      {memoryReturn && <button className="subtle-button" type="button" onClick={returnToWriting}>返回写作位置</button>}
                      <button
                        className={`icon-button ${focusMode ? "active" : ""}`}
                        title={
                          focusMode ? "退出专注模式" : "进入专注模式"
                        }
                        aria-pressed={focusMode}
                        onClick={() => setFocusMode((value) => !value)}
                      >
                        <Focus size={17} />
                      </button>
                      {chapter && <>
                        <button className="subtle-button" type="button" onClick={() => {
                          const firstAction = document.querySelector<HTMLElement>(".chapter-tools summary");
                          firstAction?.scrollIntoView({ block: "center" });
                          firstAction?.focus({ preventScroll: true });
                        }}>
                          <ClipboardList size={16} /> 本章管理
                        </button>
                        <button className="subtle-button" type="button" onClick={openHistory}>
                          <History size={16} /> 版本历史
                        </button>
                      </>}
                    </div>
                  </div>
                  <div className="editor-header">
                    <div>
                      <p className="eyebrow">
                        {chapter
                          ? `第 ${String(chapter.chapter_number || "—").padStart(2, "0")} 章 / 共 ${chapters.length} 章`
                          : "尚未创建章节"}
                      </p>
                      <h1 title={chapter?.title}>{chapter?.title || "还没有章节"}</h1>
                    </div>
                  </div>
                  {chapter && (
                    <>
                      <div className="editor-toolbar">
                        <div
                          className="mode-toggle"
                          role="group"
                          aria-label="编辑格式"
                        >
                          <button
                            className={mode === "rich" ? "active" : ""}
                            aria-pressed={mode === "rich"}
                            disabled={chapter.status === "completed" && !dirty}
                            onClick={() => switchMode("rich")}
                          >
                            富文本
                          </button>
                          <button
                            className={mode === "markdown" ? "active" : ""}
                            aria-pressed={mode === "markdown"}
                            disabled={chapter.status === "completed" && !dirty}
                            onClick={() => switchMode("markdown")}
                          >
                            Markdown
                          </button>
                        </div>
                        <span className="manuscript-meta">
                          {wordCount.toLocaleString()} 字 / 词
                        </span>
                      </div>
                      {comparison && <DraftComparison
                        local={{ mode, markdown, richContent, base: etag, updated: 0 }}
                        latest={comparison}
                        onKeep={() => resolveComparison()}
                        onMerge={resolveComparison}
                        onDismiss={() => setComparison(null)}
                      />}
                      <div className="manuscript-page">
                        <ManuscriptEditor
                          key={`${chapter.id}:${mode}`}
                          autoFocus={chapter.id === focusChapter && mode === "rich"}
                          onLocate={locateMemory}
                          memoryTarget={memoryTarget?.chapterId === chapter.id
                            ? { ...memoryTarget, selectionStart: memoryTarget.mode === mode ? memoryTarget.selectionStart : undefined }
                            : undefined}
                          mode={mode}
                          richContent={richContent}
                          markdown={markdown}
                          novelId={novel.id}
                          chapterId={chapter.id}
                          version={chapter.current_version}
                          savedLines={savedLines}
                          dirty={dirty}
                          readOnly={chapter.status === "completed" && !dirty}
                          demo={provider === "mock"}
                          onRichChange={(value) => {
                            setRichContent(value);
                            recordDraft({ mode, markdown, richContent: value });
                          }}
                          onMarkdownChange={(value) => {
                            setMarkdown(value);
                            recordDraft({ mode, markdown: value, richContent });
                          }}
                        />
                      </div>
                      <ChapterPlan
                        key={chapter.id}
                        novelId={novel.id}
                        chapter={chapter}
                        hasBody={Boolean((mode === "markdown" ? markdown : serializeMarkdown(richContent)).trim())}
                        dirty={dirty}
                        offline={provider === "mock"}
                        blocked={saving || busyAI || selecting}
                        onUpdate={updateChapterDetails}
                        onReview={() => {
                          requestAnimationFrame(() => document.getElementById("chapter-review-actions")?.scrollIntoView({ block: "center" }));
                        }}
                        onNext={() => {
                          const next = chapters[chapters.findIndex((item) => item.id === chapter.id) + 1];
                          if (next) void loadChapter(next);
                          else void createChapter();
                        }}
                      />
                    </>
                  )}
                  {!chapter && (
                    <div className="chapter-empty">
                      <FileText size={36} strokeWidth={1} />
                      <p>为故事写下第一句话。</p>
                      <button
                        className="primary create-first"
                        onClick={() => void createChapter()}
                      >
                        <Plus size={16} /> 创建章节
                      </button>
                    </div>
                  )}
                  {chapter && <div className="ai-actions" id="chapter-review-actions">
                    <button className="subtle-button writing-model" onClick={() => setSettingsOpen(true)}>
                      <Settings2 size={15} /> {provider === "mock" ? "演示模型" : activeModel || "配置模型"}
                    </button>
                    <button
                      className="secondary"
                      disabled={busyAI || dirty || saving || !chapter || chapter.status === "completed"}
                      onClick={() => void generateDraft()}
                    >
                      <Sparkles size={15} /> 生成预览
                    </button>
                    <button
                      className="secondary"
                      disabled={busyAI || dirty || saving || !versions[0]}
                      onClick={() => void analyzeLatest()}
                    >
                      <FileText size={15} /> 分析当前版本
                    </button>
                    {busyAI && (
                      <span className="small muted" role="status">
                        正在准备审核…
                      </span>
                    )}
                  </div>}
                  {chapter?.status === "review" && (
                    <ChapterFinalize
                      key={`${chapter.id}:${chapter.current_version}`}
                      path={`/novels/${novel.id}/chapters/${chapter.id}/memory`}
                      version={chapter.current_version}
                      lines={savedLines}
                      blocked={dirty || saving || busyAI || analysisProposals.some((item) => item.status === "pending")}
                      onFinalize={async () => {
                        await updateChapterDetails({ status: "completed" });
                        setNotice("已定稿，可以继续下一章。");
                      }}
                    />
                  )}
                  {generation?.status === "succeeded" && (
                    <section className="review-panel">
                      <div className="review-heading">
                        <h2>生成内容预览</h2>
                        <span>
                          {generation.output.source_ids?.length || 0} 条上下文来源
                        </span>
                      </div>
                      <p className="small muted">
                        {provider === "mock"
                          ? "演示模型输出，仅用于流程测试。"
                          : ""}
                        审核后采纳，才会创建正文新版本。
                      </p>
                      <pre>{generation.output.markdown}</pre>
                      <div className="review-actions">
                        <button
                          className="primary"
                          disabled={dirty || saving}
                          onClick={() => void acceptDraft()}
                        >
                          <Check size={15} /> 采纳为新版本
                        </button>
                        <button
                          className="icon-button"
                          title="丢弃预览"
                          onClick={() => setGeneration(null)}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </section>
                  )}
                  {(analysis || analysisProposals.length > 0) && (
                    <section className="review-panel">
                      <div className="review-heading">
                        <h2>版本分析</h2>
                        <span>
                          {analysisProposals.length} 条待审提案
                        </span>
                      </div>
                      <p className="analysis-summary">
                        {analysis?.summary_candidate}
                      </p>
                      <div className="review-actions">
                        <button
                          className="secondary"
                          disabled={dirty || saving || !analysis}
                          onClick={() => void applySummaryCandidate()}
                        >
                          <Check size={15} /> 采纳摘要
                        </button>
                      </div>
                      {analysisProposals.map((proposal) => (
                        <div className="proposal-row" key={proposal.id}>
                          <div>
                            <strong>
                              {proposal.proposal_type.replaceAll("_", " ")}
                            </strong>
                            <pre>
                              {JSON.stringify(proposal.payload, null, 2)}
                            </pre>
                            <small>
                              依据 · 章节版本{" "}
                              {String(proposal.evidence.version_number || "")}
                            </small>
                          </div>
                          <div className="proposal-actions">
                            <button
                              className="icon-button"
                              title="批准提案"
                              onClick={() =>
                                void decideAnalysisProposal(proposal, "approve")
                              }
                            >
                              <Check size={15} />
                            </button>
                            <button
                              className="icon-button"
                              title="拒绝提案"
                              onClick={() =>
                                void decideAnalysisProposal(proposal, "reject")
                              }
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </section>
                  )}
                </>
              ) : (
                null
              )}
            </section>
          ) : view === "guide" ? (
            <BookStoryGuide key={novel.id} novelId={novel.id} onLocate={locateMemory} premise={novel.premise} chapterId={chapter?.id}
              chapter={chapter && !selecting ? [chapter.title, (mode === "rich" ? serializeMarkdown(richContent) : markdown).slice(-3100)].join("\n") : undefined} />
          ) : view === "knowledge" ? (
            <KnowledgeWorkspace key={novel.id} novelId={novel.id} />
          ) : (
            <AgentWorkspace
              key={novel.id}
              novelId={novel.id}
              draftDirty={dirty}
            />
          )}
        </div>
      </div>
      <dialog
        ref={historyDialog}
        className="history-dialog"
        aria-labelledby="history-title"
        onClose={() => setHistoryOpen(false)}
      >
        <header className="dialog-header">
          <div><h2 id="history-title">版本历史</h2><p className="small muted">{chapter?.title}</p></div>
          <button className="icon-button" type="button" title="关闭版本历史" onClick={() => setHistoryOpen(false)}><X size={18} /></button>
        </header>
        {historyOpen && (
          <div className="history-content">
            {error && <p className="error history-error" role="alert">{error}</p>}
            <nav aria-label="保存的版本" className="history-list">
              {versions.map((version) => (
                <button key={version.id} type="button" className="history-entry" aria-pressed={version.id === selectedVersion?.id} onClick={() => setPreviewVersion(version.id)}>
                  <strong>版本 {version.version_number}{version.id === currentVersion?.id && <span>当前</span>}</strong>
                  <time dateTime={version.created_at}>{new Date(version.created_at).toLocaleString("zh-CN", {
                    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                  })}</time>
                </button>
              ))}
            </nav>
            <div className="history-preview">
              {selectedVersion ? (
                <>
                  <div className="history-comparison">
                    <VersionPreview version={selectedVersion} current={selectedVersion.id === currentVersion?.id} />
                    {currentVersion && selectedVersion.id !== currentVersion.id && <VersionPreview version={currentVersion} current />}
                  </div>
                  {selectedVersion.id !== currentVersion?.id && (
                    <div className="history-restore">
                      <p className="small muted">{dirty ? "请先把当前草稿存为版本。" : "恢复会创建一个新版本，现有记录仍可查看。"}</p>
                      <button className="primary" disabled={dirty || saving || !chapter} onClick={() => void restore(selectedVersion)}>
                        <RotateCcw size={15} /> 恢复为新版本
                      </button>
                    </div>
                  )}
                </>
              ) : <p className="muted">本章还没有可查看的版本。</p>}
            </div>
          </div>
        )}
      </dialog>
      {error && !historyOpen && (
        <div className="error toast" role="alert">
          <span>{error}</span>
          <button
            className="icon-button"
            title="关闭错误提示"
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {settingsOpen && (
        <SettingsDialog onClose={closeSettings} onSaved={refreshProvider} />
      )}
      <ProjectOnboarding
        open={onboardingOpen}
        startInGuide={startInGuide}
        onClose={closeOnboarding}
        onCreated={(created) => {
          setLibraryOpen(false);
          setNovels((items) => [
            created,
            ...items.filter((item) => item.id !== created.id),
          ]);
          setView("manuscript");
          setFocusMode(false);
          void loadProject(created, false, true);
        }}
      />
    </main>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [startupError, setStartupError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    initializeApi(attempt > 0)
      .then(async () => {
        if (!isDesktop()) return api<User>("/auth/me");
        const result = await api<User>("/auth/local", { method: "POST" });
        setSessionToken(
          result.response.headers.get("X-NovelForge-Session") || "",
        );
        return result;
      })
      .then((result) => {
        if (active) setUser(result.data);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) setUser(null);
        else
          setStartupError(
            error instanceof Error
              ? error.message
              : "无法启动 NovelForge。",
          );
      })
      .finally(() => {
        if (active) setChecked(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    const expired = () => setUser(null);
    window.addEventListener("novelforge:session-expired", expired);
    return () =>
      window.removeEventListener("novelforge:session-expired", expired);
  }, []);
  if (!checked)
    return (
      <main className="auth-shell">
        <p className="muted">正在启动 NovelForge…</p>
      </main>
    );
  if (startupError)
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>NovelForge 无法启动</h1>
          <p className="error" role="alert">
            {startupError}
          </p>
          <button
            className="primary"
            onClick={() => {
              setStartupError("");
              setChecked(false);
              setAttempt((value) => value + 1);
            }}
          >
            重试
          </button>
        </section>
      </main>
    );
  if (!user) return <AuthScreen onAuthenticated={setUser} />;
  return (
    <Workspace
      user={user}
      onLogout={async () => {
        await api("/auth/logout", { method: "POST", headers: csrfHeaders() });
        setSessionToken("");
        setUser(null);
      }}
    />
  );
}
