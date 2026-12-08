import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Check, Library, Plus, Search, X } from "lucide-react";
import { api, csrfHeaders } from "../api";
import type { Source } from "./AgentWorkspace";
import { sourceTypeLabel } from "./sourceTypes";
import "./workspace-panels.css";
type KnowledgeDocument = {
  id: string;
  title: string;
  source_revision: number;
  visibility: string;
  status: string;
  error_message?: string | null;
};

const documentGroups = [
  { visibility: "approved", title: "已确认可检索" },
  { visibility: "draft", title: "待核实" },
  { visibility: "private", title: "私有资料" },
];

const documentStatus: Record<string, string> = {
  ready: "可用",
  pending: "等待索引",
  indexing: "索引中",
  failed: "索引失败",
};

export function KnowledgeWorkspace({ novelId }: { novelId: string }) {
  const [query, setQuery] = useState("");
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [sources, setSources] = useState<Source[]>([]);
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [searched, setSearched] = useState<{ query: string; includeDrafts: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState("draft");
  const [notice, setNotice] = useState("");
  const loadDocuments = useCallback(async () => {
    const { data } = await api<KnowledgeDocument[]>(
      `/novels/${novelId}/knowledge/documents`,
    );
    setDocuments(Array.isArray(data) ? data : []);
  }, [novelId]);
  useEffect(() => {
    void loadDocuments().catch((error) =>
      setError(
        error instanceof Error
          ? error.message
          : "无法加载资料列表。",
      ),
    ).finally(() => setLoading(false));
  }, [loadDocuments]);
  const ingest = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !content.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api<KnowledgeDocument>(
        `/novels/${novelId}/knowledge/documents`,
        {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({
            title: title.trim(),
            content: content.trim(),
            visibility,
            source_revision: 1,
          }),
        },
      );
      setDocuments((items) => [
        data,
        ...items.filter((item) => item.id !== data.id),
      ]);
      if (data.status === "failed")
        throw new Error(
          data.error_message ||
            "索引失败，已保存的资料显示在下方，请检查。",
        );
      setTitle("");
      setContent("");
      setAdding(false);
      setNotice(
        "资料已保存并索引，可按可见范围筛选检索。",
      );
      try {
        await loadDocuments();
      } catch {
        setError(
          "资料已保存，但列表刷新失败。重新进入知识与设定可再次加载。",
        );
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "索引失败，输入内容已保留。",
      );
    } finally {
      setBusy(false);
    }
  };
  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api<{ results: Source[] }>(
        `/novels/${novelId}/knowledge/search?query=${encodeURIComponent(query.trim())}&include_drafts=${includeDrafts}&limit=20`,
      );
      setSources(data.results);
      setSelectedSource(data.results[0] || null);
      setSearched({ query: query.trim(), includeDrafts });
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "检索失败，请缩小关键词范围后重试。",
      );
    } finally {
      setBusy(false);
    }
  };
  const firstSource = !loading && documents.length === 0;
  const sourceStatus = (source: Source) =>
    documentGroups.find(
      (group) => group.visibility === documents.find((document) => document.id === source.document_id)?.visibility,
    )?.title;

  return (
    <section className="tool-workspace knowledge-workspace" aria-labelledby="knowledge-title">
      <header className="section-header">
        <div>
          <h1 id="knowledge-title">知识与设定</h1>
          <p className="muted">查人物、地点与事件，回看每条设定的来源。</p>
        </div>
        {!firstSource && !adding && (
          <button className="primary" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" /> 添加资料
          </button>
        )}
      </header>
      {firstSource && !adding && !searched && (
        <section className="knowledge-start" aria-labelledby="knowledge-start-title">
          <span className="knowledge-start-icon"><Library size={23} aria-hidden="true" /></span>
          <div>
            <h2 id="knowledge-start-title">把容易忘的设定放在这里</h2>
            <p>从一条人物笔记、一份时间线，或一段场景参考开始。</p>
          </div>
          <button className="primary" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" /> 添加第一份资料
          </button>
        </section>
      )}
      {adding && (
        <form className="material-form settings-form" onSubmit={ingest}>
          <div className="material-form-header">
            <h2>添加故事资料</h2>
            <button className="icon-button" type="button" aria-label="关闭资料表单" disabled={busy} onClick={() => setAdding(false)}>
              <X size={17} aria-hidden="true" />
            </button>
          </div>
          <label>
            资料标题
            <input
              autoFocus
              required
              maxLength={500}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：阿岚的人物笔记"
            />
          </label>
          <label>
            资料正文
            <textarea
              required
              maxLength={200000}
              rows={6}
              value={content}
              onChange={(event) => setContent(event.target.value)}
            />
          </label>
          <label>
            检索范围
            <select value={visibility} onChange={(event) => setVisibility(event.target.value)}>
              <option value="draft">待核实 · 搜索时可选择包含</option>
              <option value="approved">已确认 · 默认参与搜索</option>
              <option value="private">私有 · 不参与搜索</option>
            </select>
          </label>
          <p className="field-hint">建立索引时，资料可能会交给已配置的嵌入服务处理。</p>
          <button className="primary" disabled={busy || !title.trim() || !content.trim()}>
            <Check size={15} aria-hidden="true" />
            {busy ? "正在建立索引…" : "保存资料"}
          </button>
        </form>
      )}
      {notice && <p className="success-notice" role="status"><Check size={15} aria-hidden="true" />{notice}</p>}
      <form className="knowledge-search" onSubmit={search}>
        <label htmlFor="knowledge-query" className="field-label">检索故事资料</label>
        <div className="search-input">
          <Search size={17} aria-hidden="true" />
          <input
            id="knowledge-query"
            type="search"
            placeholder="输入人物、地点或事件"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            required
            maxLength={2000}
          />
          <button className="secondary" disabled={busy || !query.trim()}>
            {busy ? "正在检索…" : "搜索"}
          </button>
        </div>
        <label className="checkbox-label">
          <input type="checkbox" checked={includeDrafts} onChange={(event) => setIncludeDrafts(event.target.checked)} />
          包含待核实的资料
        </label>
      </form>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {searched && (
        <p className="muted small search-count" role="status">
          “{searched.query}” · {sources.length} 条结果 · {searched.includeDrafts ? "含待核实资料" : "仅已确认资料"}
        </p>
      )}
      {sources.length > 0 && (
        <div className="knowledge-results">
          <div className="result-list" aria-label="检索结果">
            {sources.map((source, index) => (
              <button
                key={source.chunk_id || index}
                className={`result-card ${selectedSource === source ? "active" : ""}`}
                onClick={() => setSelectedSource(source)}
                aria-pressed={selectedSource === source}
              >
                <strong>{source.title || "故事来源"}</strong>
                <p>{source.content || "暂无摘要"}</p>
                <small>
                  {sourceTypeLabel(source.source_type)}{source.source_revision != null && ` · 修订 ${source.source_revision}`}
                  {sourceStatus(source) && ` · ${sourceStatus(source)}`}
                </small>
              </button>
            ))}
          </div>
          {selectedSource && (
            <aside className="source-detail" aria-label="来源详情">
              <h2>来源详情</h2>
              <h3>{selectedSource.title || "故事来源"}</h3>
              <div className="source-meta">
                <span className="badge">{sourceTypeLabel(selectedSource.source_type)}</span>
                {selectedSource.source_revision != null && <span className="badge">修订 {selectedSource.source_revision}</span>}
                {sourceStatus(selectedSource) && <span className="badge">{sourceStatus(selectedSource)}</span>}
              </div>
              <p>{selectedSource.content || "暂无来源摘要。"}</p>
              {(selectedSource.source_id || selectedSource.document_id || selectedSource.chunk_id) && (
                <details className="workspace-disclosure">
                  <summary>来源标识</summary>
                  <small className="source-id">{selectedSource.source_id || selectedSource.document_id || selectedSource.chunk_id}</small>
                </details>
              )}
            </aside>
          )}
        </div>
      )}
      {searched && sources.length === 0 && (
        <div className="knowledge-empty-result">
          <h2>没有找到匹配资料</h2>
          <p>试试更短的关键词，或包含待核实的资料。</p>
          {firstSource && !adding && <button className="secondary" onClick={() => setAdding(true)}>添加第一份资料</button>}
        </div>
      )}
      {loading && <p className="muted small" role="status">正在读取资料…</p>}
      {documents.length > 0 && (
        <section className="indexed-material" aria-labelledby="library-materials">
          <h2 id="library-materials">已保存资料 <span>{documents.length} 份</span></h2>
          {documentGroups.map((group) => {
            const items = documents.filter((document) => document.visibility === group.visibility);
            if (!items.length) return null;
            return (
              <section className="material-group" key={group.visibility}>
                <h3>{group.title} <span>{items.length}</span></h3>
                {items.map((document) => (
                  <article className="material-row" key={document.id}>
                    <div>
                      <strong>{document.title}</strong>
                      <small>修订 {document.source_revision}</small>
                      {document.error_message && <p className="error">{document.error_message}</p>}
                    </div>
                    <span className={`badge ${document.status === "failed" ? "warning" : ""}`}>
                      {documentStatus[document.status] || document.status}
                    </span>
                  </article>
                ))}
              </section>
            );
          })}
        </section>
      )}
    </section>
  );
}
