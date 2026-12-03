import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { BookOpen, FileText, LoaderCircle, X } from "lucide-react";

import { api, ApiError, csrfHeaders } from "../api";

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
type Props = { onClose: () => void; onCreated: (novel: Novel) => void };
type Manuscript = { title: string; text: string; mode: Mode };

const characterLimit = 2_000_000;
const analysisTimeout = 90 * 60 * 1000;
const textExtension = /\.(txt|md|markdown)$/i;

function characterCount(text: string) {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "_").length;
}

function message(error: unknown) {
  if (error instanceof ApiError && error.code === "MODEL_REQUIRED")
    return "请先在「设置与连接」中连接真实写作模型，再回来分析书稿。演示模型无法完成此操作。";
  return error instanceof Error ? error.message : "请重试。";
}

export function BookImport({ onClose, onCreated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const activeAnalysis = useRef<AbortController | null>(null);
  const creating = useRef(false);
  const mounted = useRef(false);
  const requestIds = useRef(new Map<number, string>());
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("continue");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [variantIndex, setVariantIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState<"file" | "analyze" | "create" | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const count = useMemo(() => characterCount(text), [text]);

  useEffect(() => {
    mounted.current = true;
    const panel = dialog.current;
    const priorFocus = document.activeElement;
    panel?.showModal();
    return () => {
      mounted.current = false;
      activeAnalysis.current?.abort();
      activeAnalysis.current = null;
      panel?.close();
      if (priorFocus instanceof HTMLElement) priorFocus.focus();
    };
  }, []);

  useEffect(() => {
    if (analysis) reviewHeading.current?.focus();
    else titleField.current?.focus();
  }, [analysis]);

  const draft = (): Manuscript => ({ title: title.trim(), text, mode });
  const canAnalyze = title.trim() && text.trim() && count <= characterLimit;

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    if (!textExtension.test(file.name)) {
      setError("请选择扩展名为 .txt、.md 或 .markdown 的 UTF-8 文件。");
      return;
    }
    if (file.size > characterLimit * 4 + 3) {
      setError("文件超过 200 万字符的导入上限。请拆分后导入。");
      return;
    }
    setBusy("file");
    try {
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
        setText(contents);
        setTitle((value) => value || file.name.replace(textExtension, "").slice(0, 200));
        setFileName(file.name);
      }
    } catch {
      if (mounted.current) setError("无法读取该文件。请另存为 UTF-8 文本后重试。");
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const analyze = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || activeAnalysis.current || !canAnalyze) return;
    const controller = new AbortController();
    activeAnalysis.current = controller;
    const timer = window.setTimeout(() => controller.abort("timeout"), analysisTimeout);
    setBusy("analyze");
    setError("");
    setNotice("");
    try {
      const { data } = await api<Analysis>("/book-import/analyze", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify(draft()),
        signal: controller.signal,
      });
      if (controller.signal.aborted || activeAnalysis.current !== controller) return;
      requestIds.current.clear();
      setVariantIndex(null);
      setAnalysis(data);
    } catch (error) {
      if (activeAnalysis.current !== controller) return;
      if (controller.signal.reason === "timeout") {
        setError("等待分析超时。请拆分书稿或检查模型连接后重试。");
      } else if (!controller.signal.aborted) {
        setError(message(error));
      }
    } finally {
      window.clearTimeout(timer);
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
    setNotice("已停止等待分析，书稿已保留在表单。");
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const key = mode === "reference" ? variantIndex : -1;
    if (!analysis || creating.current || key === null) return;
    creating.current = true;
    setBusy("create");
    setError("");
    try {
      let requestId = requestIds.current.get(key);
      if (!requestId) {
        requestId = crypto.randomUUID();
        requestIds.current.set(key, requestId);
      }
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

  function dismiss() {
    if (creating.current) return;
    if (activeAnalysis.current) stopAnalysis();
    else onClose();
  }

  return (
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
          <p className="field-hint">选择导入方式，分析书稿后再确认创建。</p>
        </div>
        <button className="icon-button" type="button" aria-label="关闭导入书稿" onClick={dismiss} disabled={Boolean(busy)}>
          <X size={18} />
        </button>
      </header>
      <form className="book-import-form" onSubmit={analysis ? create : analyze}>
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
              <section aria-label="剧情和世界设定" className="book-import-overview">
                <div><h3>剧情概览</h3><p>{analysis.plot || "暂无剧情摘要。"}</p></div>
                <div><h3>世界设定</h3><p>{analysis.setting || "暂无世界设定。"}</p></div>
              </section>
              <details>
                <summary>章节摘要（{analysis.chapters.length}）</summary>
                <ol>{analysis.chapters.map((chapter, index) => <li key={index}><strong>{chapter.title}</strong><p>{chapter.summary}</p></li>)}</ol>
              </details>
              <details>
                <summary>人物现状（{analysis.characters.length}）</summary>
                <ul>{analysis.characters.map((person, index) => <li key={index}><strong>{person.name}</strong><p>{person.state}</p></li>)}</ul>
              </details>
              <details>
                <summary>未解线索（{analysis.threads.length}）</summary>
                <ul>{analysis.threads.map((thread, index) => <li key={index}>{thread}</li>)}</ul>
              </details>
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
                  <input id="book-import-file" type="file" accept=".txt,.md,.markdown" onChange={loadFile} disabled={Boolean(busy)} />
                </label>
                {fileName && <p className="field-hint">已读取 {fileName}</p>}
              </div>
              <label htmlFor="book-import-text">书稿正文
                <textarea id="book-import-text" rows={7} value={text} placeholder="可在此粘贴正文，或读取文件后检查内容。"
                  aria-describedby="book-import-limit"
                  onChange={(event) => { setText(event.target.value); setFileName(""); }}
                  disabled={Boolean(busy)} required />
              </label>
              <p className="field-hint" id="book-import-limit">
                UTF-8 TXT／Markdown · {count.toLocaleString("zh-CN")} / 2,000,000 字符
                {count > characterLimit && " · 已超过导入上限"}
              </p>
              <p className="field-hint">分析会把正文分批发送给已配置的写作模型。长篇书稿可能需要较长时间。</p>
            </div>
          )}
          {busy === "analyze" && <p className="book-import-status" role="status"><LoaderCircle className="spin" size={16} /> 正在分批分析书稿…</p>}
          {notice && <p className="book-import-status" role="status">{notice}</p>}
          {error && <p className="inline-error" role="alert">{error}</p>}
        </div>
        <footer className="book-import-actions">
          {busy === "analyze" ? (
            <button className="secondary" type="button" onClick={stopAnalysis}>停止等待</button>
          ) : analysis ? (
            <button className="secondary" type="button" disabled={Boolean(busy)} onClick={() => { setAnalysis(null); setError(""); }}>
              返回书稿
            </button>
          ) : (
            <button className="secondary" type="button" disabled={Boolean(busy)} onClick={onClose}>取消</button>
          )}
          <button
            className="primary"
            type="submit"
            disabled={Boolean(busy) || (analysis ? mode === "reference" && variantIndex === null : !canAnalyze)}
          >
            {busy === "create" ? "正在创建…" : analysis ? (mode === "reference" ? "创建原创作品" : "导入并创建续写") : "分析书稿"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
