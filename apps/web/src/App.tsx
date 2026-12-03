import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  FileText,
  Focus,
  History,
  Library,
  LoaderCircle,
  LogOut,
  PanelRight,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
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

type Mode = "rich" | "markdown";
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
    <main className="auth-shell">
      <section className="auth-introduction">
        <div className="brand-mark">
          <BookOpen size={23} /> NovelForge
        </div>
        <p className="eyebrow">NovelForge · macOS</p>
        <h2>
          专注故事，
          <br />
          从这一章
          <br />
          <em>继续。</em>
        </h2>
        <p>
          在本地整理长篇书稿，检索故事资料，逐步审核助手建议。
        </p>
        <div className="auth-principles">
          <span>
            <FileText size={16} /> 版本记录
          </span>
          <span>
            <ShieldCheck size={16} /> 作者审核
          </span>
        </div>
      </section>
      <section className="auth-card">
        <span className="badge">本地创作工作空间</span>
        <h1>{register ? "创建本地账户" : "登录工作空间"}</h1>
        <p className="muted">
          书稿、设定与创作助手，都在这里。
        </p>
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
        <p className="auth-footnote">正文与设定始终由你决定。</p>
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
  const [newTitle, setNewTitle] = useState("");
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
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"history" | "assistant">(
    "history",
  );
  const [focusMode, setFocusMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryTarget, setMemoryTarget] = useState<{ chapterId: string; paragraph: number; source: string; click: number }>();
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
    async (selected: Novel, preferLast = false) => {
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
        if (target) await loadChapterFor(selected, target, requestId);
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
    if (novel && canNavigate()) await loadChapterFor(novel, selected);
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

  const createNovel = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim() || !canNavigate()) return;
    try {
      const result = await api<Novel>("/novels", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ title: newTitle }),
      });
      setNovels((items) => [result.data, ...items]);
      setNewTitle("");
      await loadProject(result.data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法创建作品。",
      );
    }
  };

  const createChapter = async () => {
    if (!novel || !canNavigate()) return;
    const chapterNumber =
      Math.max(0, ...chapters.map((item) => item.chapter_number || 0)) + 1;
    const title = `第 ${chapterNumber} 章`;
    try {
      const result = await api<Chapter>(`/novels/${novel.id}/chapters`, {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ title, chapter_number: chapterNumber }),
      });
      setChapters((items) => [...items, result.data]);
      await loadChapterFor(novel, result.data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "无法创建章节。",
      );
    }
  };

  const recordDraft = (document: Pick<Draft, "mode" | "markdown" | "richContent">, base = etag) => {
    setDocumentDirty(true);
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
        setNotice("已保存");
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
  return (
    <main
      className={`workspace ${focusMode ? "focus-mode" : ""} ${inspectorOpen ? "inspector-open" : ""} ${view !== "manuscript" ? "tools-view" : ""}`}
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
          <div className="brand-mark">
            <BookOpen size={20} /> NovelForge
          </div>
          <span className="topbar-divider" />
          <span className="workspace-label">创作工作台</span>
        </div>
        <div className="top-actions">
          <span className="service-label">
            <i
              className={`service-indicator ${serviceStatus}`}
              aria-label={`API ${serviceStatus}`}
              title={`API ${serviceStatus}`}
            />
            <span>
              {serviceStatus === "ready"
                ? "本地服务正常"
                : serviceStatus === "checking"
                  ? "正在连接…"
                  : "本地服务离线"}
            </span>
          </span>
          {serviceStatus === "unavailable" && (
            <button className="secondary" onClick={() => void reconnect()}>
              重新连接
            </button>
          )}
          <button
            className={`provider-button ${provider === "mock" ? "demo" : ""}`}
            onClick={() => setSettingsOpen(true)}
          >
            {provider === "mock"
              ? "演示模型"
              : provider
                ? (activeModel === "default" && provider === "codex-cli" ? "Codex 默认模型" : activeModel || "模型已配置")
                : "配置模型"}
          </button>
          <span className="user-label">{user.display_name || user.email}</span>
          <button
            className="icon-button"
            title="设置与连接"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 size={18} />
          </button>
          <button
            className="icon-button"
            title="退出登录"
            onClick={() => void signOut()}
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <div className="workspace-grid">
        <aside className="sidebar" aria-label="项目导航">
          <div className="sidebar-section">
            <div className="sidebar-heading">
              <span>作品库</span>
              <button
                className="icon-button"
                title="新建作品"
                onClick={() => {
                  if (canNavigate()) setOnboardingOpen(true);
                }}
              >
                <Plus size={16} />
              </button>
            </div>
            <form className="new-project" onSubmit={createNovel}>
              <input
                id="new-project"
                aria-label="快速新建作品名称"
                placeholder="快速新建作品…"
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
              />
              <button
                type="submit"
                className="icon-button"
                title="创建作品"
                disabled={!newTitle.trim()}
              >
                <Plus size={15} />
              </button>
            </form>
            <button type="button" className="text-button" onClick={() => {
              if (canNavigate()) { setStartInGuide(true); setOnboardingOpen(true); }
            }}>开新书，先聊灵感</button>
            <button type="button" className="text-button" onClick={() => {
              if (canNavigate()) setImportOpen(true);
            }}>导入书稿 / 参考书构思</button>
            <ProjectArchive novel={novel} onRestored={(created) => {
              setNovels((items) => [created, ...items.filter((item) => item.id !== created.id)]);
              if (!mutation.current && (!dirtyRef.current || draftStored)) {
                setView("manuscript");
                void loadProject(created);
              }
            }} />
            <BookImport key={user.id} owner={user.id} open={importOpen}
        onOpen={() => { if (canNavigate()) setImportOpen(true); }}
        onAgentRuns={novel ? () => { if (canNavigate()) setView("agent"); } : undefined}
        onClose={() => setImportOpen(false)} onCreated={(created) => {
        setImportOpen(false);
        setNovels((items) => [created, ...items.filter((item) => item.id !== created.id)]);
        setView("manuscript");
        setFocusMode(false);
        void loadProject(created, true);
      }} />
            <div className="project-list">
              {novels.map((item) => (
                <button
                  title={item.title}
                  className={`project-item ${novel?.id === item.id ? "selected" : ""}`}
                  key={item.id}
                  onClick={() => {
                    if (canNavigate()) void loadProject(item);
                  }}
                >
                  <BookOpen size={17} />
                  <span>{item.title}</span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          </div>
          {novel && (
            <>
              <nav className="workspace-nav" aria-label="工作区">
                <button
                  className={view === "manuscript" ? "active" : ""}
                  aria-current={view === "manuscript" ? "page" : undefined}
                  onClick={() => setView("manuscript")}
                >
                  <FileText size={17} />
                  书稿<span>{chapters.length}</span>
                </button>
                <button
                  className={view === "knowledge" ? "active" : ""}
                  aria-current={view === "knowledge" ? "page" : undefined}
                  onClick={() => setView("knowledge")}
                >
                  <Library size={17} />
                  知识与设定
                </button>
                <button className={view === "guide" ? "active" : ""}
                  aria-current={view === "guide" ? "page" : undefined}
                  onClick={() => setView("guide")}>
                  <Sparkles size={17} /> 陪我理故事
                </button>
                <button
                  className={view === "agent" ? "active" : ""}
                  aria-current={view === "agent" ? "page" : undefined}
                  onClick={() => setView("agent")}
                >
                  <Bot size={18} />
                  创作助手
                </button>
              </nav>
              <div className="chapter-navigation">
                <div className="sidebar-heading">
                  <span>章节目录</span>
                  <button
                    className="icon-button"
                    onClick={() => void createChapter()}
                    title="添加章节"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                <nav className="chapter-list" aria-label="章节目录">
                  {chapters.map((item) => (
                    <button
                      className={`chapter-item ${chapter?.id === item.id ? "active" : ""}`}
                      aria-current={
                        chapter?.id === item.id ? "true" : undefined
                      }
                      title={item.title}
                      aria-label={`${item.chapter_number ? `${item.chapter_number}. ` : ""}${item.title}`}
                      key={item.id}
                      onClick={() => {
                        setView("manuscript");
                        void loadChapter(item);
                      }}
                    >
                      <span className="chapter-number" aria-hidden="true">
                        {String(item.chapter_number || "—").padStart(2, "0")}
                      </span>
                      <span className="chapter-label">{item.title}</span>
                      {chapter?.id === item.id && (
                        <i
                          className={`chapter-dot ${dirty ? "dirty" : ""}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ))}
                </nav>
                {!chapters.length && (
                  <p className="small muted">
                    添加第一章，开始写作。
                  </p>
                )}
              </div>
            </>
          )}
          <footer className="sidebar-footer">
            <ShieldCheck size={16} />
            <span>
              本地保存 · 版本可追溯
              <small>所有改动由你审核。</small>
            </span>
          </footer>
        </aside>
        <div id="main-content" className="main-content" tabIndex={-1}>
          {view === "manuscript" || !novel ? (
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
                      <button
                        className={`icon-button inspector-toggle ${inspectorOpen ? "active" : ""}`}
                        title="打开故事检查器"
                        aria-expanded={inspectorOpen}
                        onClick={() => setInspectorOpen((value) => !value)}
                      >
                        <PanelRight size={17} />
                      </button>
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
                    <div className="editor-actions">
                      <span
                        className={`save-state ${dirty ? "unsaved" : ""}`}
                        role="status"
                      >
                        {saving
                          ? "正在保存…"
                          : dirty
                            ? "有未保存修改"
                            : notice || versionLabel}
                      </span>
                      <button
                        className="primary"
                        title="保存（⌘S）"
                        disabled={!dirty || !chapter || saving || Boolean(comparison)}
                        onClick={() => void save()}
                      >
                        <Save size={15} /> 保存
                      </button>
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
                          memoryTarget={memoryTarget?.chapterId === chapter.id ? memoryTarget : undefined}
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
                      <footer className="editor-bottomline">
                        <span>
                          {mode === "rich"
                            ? "富文本正文"
                            : "Markdown 源码"}
                        </span>
                        <span>
                          {dirty
                            ? draftStored ? "草稿已保存在本机，尚未写入版本历史" : "当前草稿尚未保存"
                            : "所有修改已保存到本地"}
                        </span>
                      </footer>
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
                  <div className="ai-actions" id="chapter-review-actions">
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
                  </div>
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
                <div className="empty-state">
                  <div className="empty-book">
                    <BookOpen size={35} strokeWidth={1.2} />
                  </div>
                  <p className="eyebrow">开始创作</p>
                  <h1>创建第一部作品</h1>
                  <p>
                    用一个项目收纳书稿、资料与创作记录。
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      if (canNavigate()) setOnboardingOpen(true);
                    }}
                  >
                    <Plus size={16} /> 新建作品向导
                  </button>
                </div>
              )}
            </section>
          ) : view === "guide" ? (
            <BookStoryGuide key={novel.id} novelId={novel.id} onLocate={(chapterId, paragraph, source) => {
              const selected = chapters.find(item => item.id === chapterId);
              if (!selected || !canNavigate()) return;
              setMemoryTarget(current => ({ chapterId, paragraph, source, click: (current?.click ?? 0) + 1 }));
              setView("manuscript");
              setFocusMode(false);
              void loadChapterFor(novel, selected);
            }} premise={novel.premise} chapterId={chapter?.id}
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
        {inspectorOpen && <button className="inspector-backdrop" aria-label="关闭故事检查器遮罩" onClick={() => setInspectorOpen(false)} />}
        <aside
          className={`history-panel ${view !== "manuscript" ? "context-panel" : ""}`}
          aria-label="故事检查器"
        >
          <div className="inspector-header">
            <span className="sidebar-heading">故事检查器</span>
            <button
              className="icon-button inspector-close"
              title="关闭故事检查器"
              onClick={() => setInspectorOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          <div
            className="inspector-tabs"
            role="tablist"
            aria-label="检查器分类"
          >
            <button
              role="tab"
              aria-selected={inspectorTab === "history"}
              onClick={() => setInspectorTab("history")}
            >
              <History size={14} />
              版本历史
            </button>
            <button
              role="tab"
              aria-selected={inspectorTab === "assistant"}
              onClick={() => setInspectorTab("assistant")}
            >
              <Sparkles size={14} />
              写作助手
            </button>
          </div>
          {inspectorTab === "history" ? (
            <>
              <div className="sidebar-heading history-title">
                <span>版本历史</span>
                <span>{versions.length}</span>
              </div>
              <p className="inspector-description">
                恢复历史会创建新版本，当前内容始终可追溯。
              </p>
              {versions.length === 0 && (
                <p className="muted small">
                  章节版本会显示在这里。
                </p>
              )}
              {versions.map((version) => (
                <div
                  className={`version-row ${version.version_number === chapter?.current_version ? "current" : ""}`}
                  key={version.id}
                >
                  <div className="version-timeline-dot" />
                  <div>
                    <strong>
                      版本 {version.version_number}
                      {version.version_number === chapter?.current_version && (
                        <span className="current-label">当前</span>
                      )}
                    </strong>
                    <small>
                      {new Date(version.created_at).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                    <small>
                      {version.content_format === "tiptap"
                        ? "富文本"
                        : "Markdown"}
                    </small>
                  </div>
                  <button
                    className="icon-button"
                    title={`恢复版本 ${version.version_number}`}
                    aria-label={`恢复版本 ${version.version_number}`}
                    disabled={
                      !chapter ||
                      dirty ||
                      saving ||
                      version.version_number === chapter.current_version
                    }
                    onClick={() => void restore(version)}
                  >
                    <RotateCcw size={15} />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className="assistant-intro">
              <div className="assistant-mark">
                <Sparkles size={22} strokeWidth={1.5} />
              </div>
              <h2>
                创作助手
                <br />
                由你把关。
              </h2>
              <p>
                生成续写预览，或分析已保存版本。审核之后再决定是否采纳。
              </p>
              <div className="inspector-note">
                <ShieldCheck size={16} />
                <span>
                  建议与正文分开保存，批准后才应用。
                </span>
              </div>
              <button
                className="secondary wide"
                disabled={!novel}
                onClick={() => {
                  setView("agent");
                  setInspectorOpen(false);
                }}
              >
                <Bot size={16} /> 进入创作助手 <ArrowUpRight size={14} />
              </button>
              <button
                className="text-button"
                onClick={() => setSettingsOpen(true)}
              >
                配置模型与工具
              </button>
            </div>
          )}
          <div className="inspector-note bottom">
            <ShieldCheck size={16} />
            <span>
              {dirty
                ? "请先保存草稿，再恢复历史版本。"
                : "正文始终由作者控制。"}
            </span>
          </div>
        </aside>
      </div>
      {error && (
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
        initialTitle={newTitle}
        onClose={closeOnboarding}
        onCreated={(created) => {
          setNewTitle("");
          setNovels((items) => [
            created,
            ...items.filter((item) => item.id !== created.id),
          ]);
          setView("manuscript");
          setFocusMode(false);
          void loadProject(created);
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
