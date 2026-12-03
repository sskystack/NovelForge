import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { BookOpen, FileText, LoaderCircle, X } from "lucide-react";

import { api, ApiError, csrfHeaders } from "../api";
import { importTask } from "./importTaskStore";

type Novel = { id: string; title: string; premise: string; status: string };
type Mode = "reference" | "continue";
type Analysis = {
  plot: string;
  setting: string;
  variants: { title: string; premise: string; setting: string }[];
  chapters: { title: string; summary: string }[];
  characters: { name: string; state: string }[];
  threads: string[];
};
type Props = { open?: boolean; owner?: string; onOpen?: () => void; onAgentRuns?: () => void; onClose: () => void; onCreated: (novel: Novel) => void };
type Boundary = { offset: number; title: string };
type AnalysisProgress = { completed: number; total: number; analysis: Analysis | null };
type Manuscript = { title: string; text: string; mode: Mode; boundaries?: Boundary[] };

type SavedImport = {
  source: Manuscript;
  progress?: AnalysisProgress | null;
  variantIndex?: number | null;
  requests?: [number, string][];
};

const characterLimit = 2_000_000;
const batchTimeout = 10 * 60 * 1000;
const epubExtension = /\.epub$/i;
const textExtension = /\.(txt|md|markdown)$/i;

function characterCount(text: string) {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "_").length;
}

function message(error: unknown) {
  if (error instanceof ApiError && error.code === "MODEL_REQUIRED")
    return "请先在「设置与连接」中连接真实写作模型，再回来分析书稿。演示模型无法完成此操作。";
  return error instanceof Error ? error.message : "请重试。";
}

export function BookImport({ open = true, owner, onOpen, onAgentRuns, onClose, onCreated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const activeAnalysis = useRef<AbortController | null>(null);
  const creating = useRef(false);
  const mounted = useRef(false);
  const epubBoundaries = useRef<Boundary[] | null>(null);
  const requestIds = useRef(new Map<number, string>());
  const [saved, setSaved] = useState<SavedImport>();
  const [loaded, setLoaded] = useState(!owner);
  const [storageError, setStorageError] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("continue");
  const [boundaries, setBoundaries] = useState<Boundary[] | null>(null);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [variantIndex, setVariantIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState<"file" | "preview" | "analyze" | "create" | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const previewing = boundaries !== null;
  const codepoints = useMemo(() => previewing ? Array.from(text) : [], [text, previewing]);
  const count = useMemo(() => characterCount(text), [text]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeAnalysis.current?.abort();
      activeAnalysis.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open || !loaded) return;
    const panel = dialog.current;
    const priorFocus = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (priorFocus instanceof HTMLElement) priorFocus.focus();
    };
  }, [open, loaded]);

  useEffect(() => {
    if (!open || !loaded) return;
    if (analysis) reviewHeading.current?.focus();
    else titleField.current?.focus();
  }, [analysis, open, loaded]);

  useEffect(() => {
    if (!owner) return;
    let active = true;
    importTask<SavedImport>(owner).then(task => {
      if (!active || !task) return;
      setSaved(task);
      setTitle(task.source.title);
      setText(task.source.text);
      setMode(task.source.mode);
      setBoundaries(task.source.boundaries ?? null);
      setProgress(task.progress ?? null);
      setAnalysis(task.progress?.analysis ?? null);
      setVariantIndex(task.variantIndex ?? null);
      requestIds.current = new Map(task.requests);
    }).catch(() => { if (active) setStorageError(true); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [owner]);

  async function saveTask(task: SavedImport | null) {
    if (!owner) return;
    setSaved(task ?? undefined);
    try {
      await importTask(owner, { value: task });
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  const draft = (): Manuscript => ({ title: title.trim(), text, mode, ...(boundaries ? { boundaries } : {}) });
  const canAnalyze = title.trim() && text.trim() && count <= characterLimit;

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    const epub = epubExtension.test(file.name);
    if (!epub && !textExtension.test(file.name)) {
      setError("请选择 EPUB、TXT 或 Markdown 文件。");
      return;
    }
    if (file.size > (epub ? 32 * 1024 * 1024 : characterLimit * 4 + 3)) {
      setError(epub ? "EPUB 文件超过 32 MiB。" : "文件超过 200 万字符的导入上限。请拆分后导入。");
      return;
    }
    setBusy("file");
    try {
      if (epub) {
        const { data } = await api<{ title: string; text: string; boundaries: Boundary[] }>("/book-import/epub", {
          method: "POST", headers: { ...csrfHeaders(), "Content-Type": "application/epub+zip" }, body: file,
        });
        if (mounted.current) {
          epubBoundaries.current = data.boundaries;
          setText(data.text);
          setTitle(value => value || data.title || file.name.replace(epubExtension, "").slice(0, 200));
          setFileName(file.name);
          setNotice("已在本机提取 EPUB 正文。分章按书籍阅读顺序排列。");
        }
        return;
      }
      const bytes = await file.arrayBuffer();
      const contents = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (characterCount(contents) > characterLimit) {
        setError("文件超过 200 万字符的导入上限。请拆分后导入。");
        return;
      }
      if (!contents.trim() || contents.includes("\0")) {
        setError("所选文件没有可导入的文本。");
        return;
      }
      if (mounted.current) {
        epubBoundaries.current = null;
        setText(contents);
        setTitle((value) => value || file.name.replace(textExtension, "").slice(0, 200));
        setFileName(file.name);
      }
    } catch (error) {
      if (mounted.current) setError(epub ? message(error) : "无法读取该文件。请另存为 UTF-8 文本后重试。");
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const preview = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !canAnalyze) return;
    if (epubBoundaries.current) {
      updateBoundaries(epubBoundaries.current);
      return;
    }
    setBusy("preview");
    setError("");
    try {
      const { data } = await api<Boundary[]>("/book-import/preview", {
        method: "POST", headers: csrfHeaders(), body: JSON.stringify(draft()),
      });
      if (mounted.current) {
        setBoundaries(data);
        setProgress(null);
        requestIds.current.clear();
      }
    } catch (error) {
      if (mounted.current) setError(message(error));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const analyze = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || activeAnalysis.current || !canAnalyze) return;
    const controller = new AbortController();
    activeAnalysis.current = controller;
    setBusy("analyze");
    setError("");
    setNotice("");
    try {
      let completed: number | undefined;
      const source = draft();
      await saveTask({ source, progress });
      while (!controller.signal.aborted) {
        const timer = window.setTimeout(() => controller.abort("timeout"), batchTimeout);
        try {
          const { data } = await api<AnalysisProgress>("/book-import/analyze/step", {
            method: "POST", headers: csrfHeaders(),
            body: JSON.stringify({ ...source, completed }), signal: controller.signal,
          });
          if (controller.signal.aborted) break;
          setProgress(data);
          void saveTask({ source, progress: data });
          if (data.analysis) {
            requestIds.current.clear();
            setVariantIndex(null);
            setAnalysis(data.analysis);
            break;
          }
          completed = data.completed;
        } finally {
          window.clearTimeout(timer);
        }
      }
    } catch (error) {
      if (activeAnalysis.current !== controller) return;
      if (controller.signal.reason === "timeout") {
        setError("本批等待超时，可重试并接着已完成的批次继续。");
      } else if (!controller.signal.aborted) {
        setError(message(error));
      }
    } finally {
      if (activeAnalysis.current === controller) {
        activeAnalysis.current = null;
        setBusy(null);
      }
    }
  };

  const stopAnalysis = () => {
    activeAnalysis.current?.abort();
    activeAnalysis.current = null;
    setBusy(null);
    setNotice("已停止请求后续批次。当前已发送的批次可能完成，下次可继续。");
  };

  const create = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    const key = mode === "reference" ? variantIndex : -1;
    if (!boundaries || creating.current || key === null || (mode === "reference" && !analysis)) return;
    creating.current = true;
    setBusy("create");
    setError("");
    try {
      let requestId = requestIds.current.get(key);
      if (!requestId) {
        requestId = crypto.randomUUID();
        requestIds.current.set(key, requestId);
      }
      await saveTask({
        source: draft(),
        progress: progress ? { ...progress, analysis } : null,
        variantIndex,
        requests: [...requestIds.current],
      });
      const { data } = await api<Novel>("/book-import/create", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          ...draft(),
          analysis,
          ...(mode === "reference" ? { variant_index: variantIndex } : {}),
          request_id: requestId,
        }),
      });
      if (mounted.current) {
        await saveTask(null);
        reset();
        onCreated(data);
        onClose();
      }
    } catch (error) {
      if (mounted.current) setError(message(error));
    } finally {
      creating.current = false;
      if (mounted.current) setBusy(null);
    }
  };

  function updateAnalysis(patch: Partial<Analysis>) {
    setAnalysis(current => current ? { ...current, ...patch } : current);
    requestIds.current.clear();
  }

  function updateBoundaries(updated: Boundary[]) {
    setBoundaries(updated);
    setProgress(null);
    requestIds.current.clear();
  }

  function reset() {
    requestIds.current.clear();
    epubBoundaries.current = null;
    setTitle("");
    setText("");
    setBoundaries(null);
    setMode("continue");
    setAnalysis(null);
    setProgress(null);
    setVariantIndex(null);
    setFileName("");
    setError("");
    setNotice("");
  }

  function dismiss() {
    if (creating.current) return;
    if (!busy && boundaries) void saveTask({
      source: draft(), progress: progress ? { ...progress, analysis } : null,
      variantIndex, requests: [...requestIds.current],
    });
    onClose();
  }

  return (<>
    {owner && <details className="writing-task-center">
      <summary>任务中心{busy === "analyze" ? " · 分析中" : ""}</summary>
      {!loaded && <p>正在读取本机任务…</p>}
      {storageError && <p role="status">本机任务存储不可用。当前任务仅在本次运行中保留。</p>}
      {saved && <p role="status">{saved.source.title} · {busy === "analyze" ? "分析中" :
        saved.progress?.analysis ? "等待核对" : "可继续"}
        {saved.progress && `（${saved.progress.completed}/${saved.progress.total} 批）`}</p>}
      {error && !open && <p role="alert">{error}</p>}
      {saved && <button type="button" className="text-button" onClick={onOpen}>打开导入任务</button>}
      {busy === "analyze" && <button type="button" className="text-button" onClick={stopAnalysis}>暂停分析</button>}
      {saved && !busy && <button type="button" className="text-button" onClick={() => {
        if (window.confirm("从本机任务中心移除这份书稿和分析预览？")) {
          void saveTask(null);
          reset();
        }
      }}>移除导入任务</button>}
      {onAgentRuns && <button type="button" className="text-button" onClick={onAgentRuns}>打开当前作品的 Agent 任务</button>}
    </details>}
    <dialog
      ref={dialog}
      className="book-import-dialog"
      aria-labelledby="book-import-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header className="dialog-header">
        <div>
          <h1 id="book-import-title"><BookOpen size={19} aria-hidden="true" /> 导入书稿</h1>
          <p className="field-hint">选择导入方式，先核对分章。可直接导入旧稿，也可使用模型分析。</p>
        </div>
        <button className="icon-button" type="button" aria-label="关闭导入书稿" onClick={dismiss} disabled={Boolean(busy && busy !== "analyze")}>
          <X size={18} />
        </button>
      </header>
      <form className="book-import-form" onSubmit={analysis ? create : boundaries ? analyze : preview}>
        <div className="dialog-content">
          {analysis ? (
            <div className="book-import-review">
              <h2 ref={reviewHeading} tabIndex={-1}>核对分析结果</h2>
              {mode === "reference" ? (
                <fieldset className="book-import-options">
                  <legend>选择原创构思</legend>
                  {analysis.variants.map((variant, index) => (
                    <label className="book-import-option" key={index}>
                      <input type="radio" name="import-variant" checked={variantIndex === index}
                        onChange={() => setVariantIndex(index)} disabled={Boolean(busy)} />
                      <span><strong>{variant.title}</strong><small>{variant.premise}</small><small>{variant.setting}</small></span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <p className="book-import-outcome">将导入 {analysis.chapters.length} 章，并在末尾创建一章空白续写。分析会随书稿保存，供后续写作参考。</p>
              )}
              <section aria-label="剧情和世界设定" className="settings-form">
                <label>剧情概览<textarea value={analysis.plot} rows={3} maxLength={5000} onChange={event => updateAnalysis({ plot: event.target.value })} /></label>
                <label>世界设定<textarea value={analysis.setting} rows={3} maxLength={5000} onChange={event => updateAnalysis({ setting: event.target.value })} /></label>
              </section>
              <details>
                <summary>章节摘要（{analysis.chapters.length}）</summary>
                {analysis.chapters.map((chapter, index) => <label key={index}>{chapter.title}
                  <textarea rows={2} maxLength={3000} value={chapter.summary} onChange={event => updateAnalysis({
                    chapters: analysis.chapters.map((item, i) => i === index ? { ...item, summary: event.target.value } : item),
                  })} />
                </label>)}
              </details>
              <details>
                <summary>人物现状（{analysis.characters.length}）</summary>
                {analysis.characters.map((person, index) => <div className="settings-form" key={index}>
                  <label>人物名<input required maxLength={120} value={person.name} onChange={event => updateAnalysis({
                    characters: analysis.characters.map((item, i) => i === index ? { ...item, name: event.target.value } : item),
                  })} /></label>
                  <label>状态<textarea required rows={2} maxLength={600} value={person.state} onChange={event => updateAnalysis({
                    characters: analysis.characters.map((item, i) => i === index ? { ...item, state: event.target.value } : item),
                  })} /></label>
                  <button type="button" className="secondary" onClick={() => updateAnalysis({
                    characters: analysis.characters.filter((_, i) => i !== index),
                  })}>移除人物</button>
                </div>)}
              </details>
              <details>
                <summary>未解线索（{analysis.threads.length}）</summary>
                {analysis.threads.map((thread, index) => <div className="settings-form" key={index}>
                  <label>线索 {index + 1}<textarea rows={2} maxLength={600} value={thread} onChange={event => updateAnalysis({
                    threads: analysis.threads.map((item, i) => i === index ? event.target.value : item),
                  })} /></label>
                  <button type="button" className="secondary" onClick={() => updateAnalysis({
                    threads: analysis.threads.filter((_, i) => i !== index),
                  })}>移除线索</button>
                </div>)}
              </details>
            </div>
          ) : boundaries ? (
            <div className="settings-form">
              <h2>核对分章（{boundaries.length} 章）</h2>
              <p className="field-hint">起始位置从 0 开始，按 Unicode 字符计数。删掉一个分界会合并相邻章节，正文不会删除。</p>
              {boundaries.map((boundary, index) => <fieldset key={index} disabled={Boolean(busy)}>
                <legend>第 {index + 1} 章</legend>
                <label>章名<input required maxLength={200} value={boundary.title}
                  onChange={event => updateBoundaries(boundaries.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} /></label>
                <label>起始位置<input type="number" min={(boundaries[index - 1]?.offset ?? -1) + 1}
                  max={(boundaries[index + 1]?.offset ?? count) - 1} value={boundary.offset} disabled={index === 0}
                  onChange={event => updateBoundaries(boundaries.map((item, i) => i === index ? { ...item, offset: Number(event.target.value) } : item))} /></label>
                {codepoints.slice(boundary.offset, Math.min(boundary.offset + 60, boundaries[index + 1]?.offset ?? count)).join("")}
                {index > 0 && <button className="secondary" type="button" onClick={() => updateBoundaries(boundaries.filter((_, i) => i !== index))}>与上章合并</button>}
              </fieldset>)}
              <button className="secondary" type="button" disabled={Boolean(busy) || count <= boundaries[boundaries.length - 1].offset + 1}
                onClick={() => {
                  const last = boundaries[boundaries.length - 1];
                  updateBoundaries([...boundaries, { offset: Math.floor((last.offset + count) / 2), title: `第 ${boundaries.length + 1} 章` }]);
                }}>增加分界</button>
            </div>
          ) : (
            <div className="settings-form book-import-inputs">
              <fieldset className="book-import-options">
                <legend>导入方式</legend>
                <label className="book-import-option">
                  <input type="radio" name="import-mode" checked={mode === "continue"}
                    onChange={() => setMode("continue")} disabled={Boolean(busy)} />
                  <span><strong>续写已有书稿</strong><small>保留原文，整理章节摘要、人物状态和线索，创建一个空白续写章节。</small></span>
                </label>
                <label className="book-import-option">
                  <input type="radio" name="import-mode" checked={mode === "reference"}
                    onChange={() => setMode("reference")} disabled={Boolean(busy)} />
                  <span><strong>参考书稿构思新作</strong><small>从题材和冲突结构出发生成原创构思。新作品从空白首章开始。</small></span>
                </label>
              </fieldset>
              <label htmlFor="book-import-name">书名
                <input ref={titleField} id="book-import-name" maxLength={200} value={title}
                  onChange={(event) => setTitle(event.target.value)} disabled={Boolean(busy)} required />
              </label>
              <div className="book-import-file">
                <FileText size={17} aria-hidden="true" />
                <label htmlFor="book-import-file">选择文件
                  <input id="book-import-file" type="file" accept=".txt,.md,.markdown,.epub" onChange={loadFile} disabled={Boolean(busy)} />
                </label>
                {fileName && <p className="field-hint">已读取 {fileName}</p>}
              </div>
              <label htmlFor="book-import-text">书稿正文
                <textarea id="book-import-text" rows={7} value={text} placeholder="可在此粘贴正文，或读取文件后检查内容。"
                  aria-describedby="book-import-limit"
                  onChange={(event) => { epubBoundaries.current = null; setText(event.target.value); setFileName(""); }}
                  disabled={Boolean(busy)} required />
              </label>
              <p className="field-hint" id="book-import-limit">
                UTF-8 TXT／Markdown／EPUB · {count.toLocaleString("zh-CN")} / 2,000,000 字符
                {count > characterLimit && " · 已超过导入上限"}
              </p>
              <p className="field-hint">分析会把正文分批发送给已配置的写作模型。长篇书稿可能需要较长时间。</p>
            </div>
          )}
          {busy === "analyze" && <p className="book-import-status" role="status"><LoaderCircle className="spin" size={16} /> 正在分批分析书稿… {progress && `${progress.completed} / ${progress.total}`}</p>}
          {notice && <p className="book-import-status" role="status">{notice}</p>}
          {error && <p className="inline-error" role="alert">{error}</p>}
        </div>
        <footer className="book-import-actions">
          {busy === "analyze" ? (
            <button className="secondary" type="button" onClick={stopAnalysis}>停止等待</button>
          ) : analysis ? (
            <button className="secondary" type="button" disabled={Boolean(busy)} onClick={() => { setAnalysis(null); setError(""); }}>
              返回分章
            </button>
          ) : boundaries ? (
            <button className="secondary" type="button" disabled={Boolean(busy)} onClick={() => { setBoundaries(null); setError(""); }}>返回书稿</button>
          ) : (
            <button className="secondary" type="button" disabled={Boolean(busy)} onClick={onClose}>取消</button>
          )}
          {boundaries && !analysis && mode === "continue" && <button className="secondary" type="button" disabled={Boolean(busy)}
            onClick={event => { if (event.currentTarget.form?.reportValidity()) void create(event); }}>直接导入原稿</button>}
          <button
            className="primary"
            type="submit"
            disabled={Boolean(busy) || (analysis ? mode === "reference" && variantIndex === null : !canAnalyze)}
          >
            {busy === "create" ? "正在创建…" : analysis ? (mode === "reference" ? "创建原创作品" : "导入并创建续写") : boundaries ? (progress ? "继续分析" : "分析书稿") : "预览分章"}
          </button>
        </footer>
      </form>
    </dialog>
  </>);
}
