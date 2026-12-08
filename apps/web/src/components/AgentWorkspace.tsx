import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Check,
  ChevronDown,
  CircleStop,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, csrfHeaders } from "../api";
import { sourceTypeLabel } from "./sourceTypes";
import "./workspace-panels.css";

export type Source = {
  chunk_id?: string;
  document_id?: string;
  title?: string;
  source_type?: string;
  source_id?: string;
  source_revision?: number;
  content?: string;
  score?: number;
};
type Step = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  tool_name?: string | null;
  arguments?: Record<string, unknown>;
  result?: unknown;
  error?: string | null;
};
type Run = {
  id: string;
  prompt: string;
  status: string;
  output: string;
  error?: string | null;
  provider: string;
  is_mock: boolean;
  model: string;
  steps: Step[];
  sources?: Source[];
  created_at: string;
};
const activeStates = new Set(["queued", "running", "waiting_approval"]);
const runLabels: Record<string, string> = {queued:"排队中",running:"执行中",waiting_approval:"等待审批",succeeded:"已完成",failed:"失败",cancelled:"已取消",interrupted:"已中断",rejected:"已拒绝",pending:"待执行"};
const statusLabel = (status: string) => runLabels[status] || status;
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "请求失败，请重试。";

const taskIdeas = [
  ["核对前后设定", "核对最新一章和前文的设定是否一致，列出有冲突的句子及出处。"],
  ["回顾人物变化", "整理主要人物在最近几章中的变化，并说明每条判断来自哪段。"],
  ["找未解决的线索", "列出故事中尚未解决的线索，以及各自最后一次出现的位置。"],
];

export function SourceList({ sources }: { sources: Source[] }) {
  return (
    <div className="source-list">
      {sources.map((source, index) => (
        <details
          className="source-card"
          key={source.chunk_id || `${source.document_id}-${index}`}
        >
          <summary>
            <span className="source-number">{index + 1}</span>
            <span>
              {source.title || "故事来源"}
              <small>
                {sourceTypeLabel(source.source_type)}
                {source.source_revision != null && ` · 修订 ${source.source_revision}`}
              </small>
            </span>
            <ChevronDown size={14} />
          </summary>
          <p>{source.content || "未返回来源摘要。"}</p>
          <small className="source-id">
            来源{" "}
            {source.source_id ||
              source.document_id ||
              source.chunk_id ||
              "无来源标识"}
          </small>
        </details>
      ))}
    </div>
  );
}

export function AgentWorkspace({
  novelId,
  draftDirty,
}: {
  novelId: string;
  draftDirty: boolean;
}) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [useMcp, setUseMcp] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const base = `/novels/${novelId}/agent/runs`;
  const refresh = useCallback(async () => {
    setError("");
    try {
      const result = await api<Run[]>(base);
      setRuns(result.data);
      setRun((current) =>
        current
          ? result.data.find((item) => item.id === current.id) || current
          : result.data[0] || null,
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setLoading(false);
    }
  }, [base]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const activeRun = runs.find((item) => activeStates.has(item.status));
  const activeRunId = activeRun?.id;
  useEffect(() => {
    if (!activeRunId || busy) return;
    let active = true;
    let timer = window.setTimeout(poll, 1200);

    async function poll() {
      try {
        const { data } = await api<Run>(`${base}/${activeRunId}`);
        if (!active) return;
        setRun((current) => current?.id === data.id ? data : current);
        setRuns((items) => items.map((item) => item.id === data.id ? data : item));
        if (!activeStates.has(data.status)) return;
      } catch (error) {
        if (active) setError(message(error));
      }
      if (active) timer = window.setTimeout(poll, 1200);
    }

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [base, activeRunId, busy]);
  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (
      !prompt.trim() ||
      busy ||
      draftDirty ||
      activeRun
    )
      return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api<Run>(base, {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          prompt: prompt.trim(),
          max_rounds: 6,
          max_tool_calls: 12,
          max_seconds: 60,
          max_tokens: 12000,
          use_mcp: useMcp,
        }),
      });
      setRun(data);
      setRuns((items) => [data, ...items]);
      setPrompt("");
      setUseMcp(false);
      setComposerOpen(false);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  };
  const act = async (path: string, payload?: unknown) => {
    if (
      !run ||
      busy ||
      (draftDirty &&
        Boolean((payload as { approve?: boolean } | undefined)?.approve))
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api(`${base}/${run.id}/${path}`, {
        method: "POST",
        headers: csrfHeaders(),
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      const { data } = await api<Run>(`${base}/${run.id}`);
      setRun((current) => current?.id === data.id ? data : current);
      setRuns((items) =>
        items.map((item) => (item.id === data.id ? data : item)),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  };
  const selectRun = async (selected: Run) => {
    setRun(selected);
    setError("");
    try {
      const { data } = await api<Run>(`${base}/${selected.id}`);
      setRun((current) => (current?.id === selected.id ? data : current));
      setRuns((items) => items.map((item) => item.id === data.id ? data : item));
    } catch (error) {
      setError(message(error));
    }
  };
  const showComposer = !loading && (runs.length === 0 || composerOpen);
  const pendingSteps = run?.steps.filter((step) => step.status === "waiting_approval") ?? [];
  const completedSteps = run?.steps.filter((step) => step.status !== "waiting_approval") ?? [];

  return (
    <section className="tool-workspace agent-workspace" aria-labelledby="agent-title">
      <header className="section-header">
        <div>
          <h1 id="agent-title">检查与任务</h1>
          <p className="muted">检查故事线索和前后设定。你可以核对出处并审核建议。</p>
        </div>
        {runs.length > 0 && (
          <div className="agent-header-actions">
            <button className="icon-button" aria-label="刷新任务" title="刷新任务" onClick={() => void refresh()}>
              <RefreshCw size={17} aria-hidden="true" />
            </button>
            <button className="secondary" aria-expanded={showComposer} aria-controls="agent-composer"
              onClick={() => setComposerOpen((open) => !open)}>
              {showComposer ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
              {showComposer ? "收起" : "新任务"}
            </button>
          </div>
        )}
      </header>
      <form className="agent-composer" id="agent-composer" onSubmit={start} hidden={!showComposer}>
        <label htmlFor="agent-prompt">描述这次任务</label>
        <textarea
          id="agent-prompt"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="例如，核对开篇提到的灯塔设定和后文是否一致。"
          rows={2}
          required
          maxLength={20000}
        />
        {runs.length === 0 && (
          <div className="task-ideas" aria-label="任务示例">
            {taskIdeas.map(([label, idea]) => (
              <button className="secondary" type="button" key={label} disabled={Boolean(prompt.trim())} onClick={() => setPrompt(idea)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="composer-footer">
          <small role={draftDirty || activeRun ? "status" : undefined}>
            {draftDirty ? "请先将正文存为版本，再开始任务或批准操作。" : activeRun ? "有一项任务正在进行。" : "助手会读取已保存的章节版本。"}
          </small>
          <button className="primary" disabled={busy || draftDirty || !prompt.trim() || Boolean(activeRun)}>
            <Play size={14} aria-hidden="true" /> 开始任务
          </button>
        </div>
        <details className="workspace-disclosure task-options">
          <summary>高级选项</summary>
          <label className="checkbox-label">
            <input type="checkbox" checked={useMcp} onChange={(event) => setUseMcp(event.target.checked)} />
            仅为本次任务启用已授权的 MCP 工具
          </label>
          <p className="field-hint">每项任务最多运行 60 秒，最多调用工具 12 次。</p>
        </details>
      </form>
      {error && (
        <div className="inline-error" role="alert">
          {error}
          <button className="text-button" onClick={() => void refresh()}>重试</button>
        </div>
      )}
      {loading ? (
        <p className="loading-state" role="status"><LoaderCircle size={18} className="spin" /> 正在加载任务…</p>
      ) : (
        <div className={`agent-layout ${run ? "" : "agent-idle"}`}>
          <nav className="task-list" aria-label="助手任务记录">
            <h2>最近任务 <span>{runs.length}</span></h2>
            {runs.length === 0 && <p className="muted small">任务记录会显示在这里。</p>}
            {runs.map((item) => (
              <button
                key={item.id}
                className={`task-item ${item.id === run?.id ? "active" : ""}`}
                aria-current={item.id === run?.id ? true : undefined}
                onClick={() => void selectRun(item)}
              >
                <span>{item.prompt}</span>
                <small>
                  <i className={`status-dot ${item.status}`} aria-hidden="true" />
                  {statusLabel(item.status)}
                </small>
              </button>
            ))}
          </nav>
          {run && (
            <article className="task-detail">
              <header className="task-heading">
                <div>
                  <span className={`badge ${run.is_mock ? "warning" : ""}`}>
                    {run.is_mock ? "演示模型 · 固定输出" : `${run.provider} · ${run.model}`}
                  </span>
                  <h2>{run.prompt}</h2>
                  <p className="muted small" role="status">
                    {statusLabel(run.status)} · {new Date(run.created_at).toLocaleString()}
                  </p>
                </div>
                {activeStates.has(run.status) && (
                  <button className="secondary" disabled={busy} onClick={() => void act("cancel")}>
                    <CircleStop size={15} aria-hidden="true" /> 取消任务
                  </button>
                )}
              </header>
              {run.error && <p className="inline-error" role="alert">{run.error}</p>}
              {run.output && (
                <section className="agent-output">
                  <h3>检查结果</h3>
                  {run.is_mock ? (
                    <>
                      <p>{run.sources?.length ? "演示任务已完成。你可以核对下方引用的来源。" : "演示任务已完成，可查看固定示例输出。"}</p>
                      <details className="workspace-disclosure">
                        <summary>查看示例输出</summary>
                        <p>{run.output}</p>
                      </details>
                    </>
                  ) : <p>{run.output}</p>}
                </section>
              )}
              {run.sources && run.sources.length > 0 && (
                <section className="agent-sources">
                  <h3>引用的故事来源</h3>
                  <SourceList sources={run.sources} />
                </section>
              )}
              {pendingSteps.length > 0 && (
                <section className="agent-pending">
                  <h3>需要你审核</h3>
                  {pendingSteps.map((step) => (
                    <article className="approval-card" key={step.id}>
                      <div className="step-heading">
                        <strong><ShieldCheck size={16} aria-hidden="true" /> {step.tool_name || "待审操作"}</strong>
                        <span className="badge warning">{statusLabel(step.status)}</span>
                      </div>
                      {step.arguments && <pre aria-label="本次调用的准确参数">{JSON.stringify(step.arguments, null, 2)}</pre>}
                      <p>批准仅授权上面这一次调用。设定提案仍需单独采纳。</p>
                      <div className="review-actions">
                        <button className="primary" disabled={busy || draftDirty} onClick={() => void act(`steps/${step.id}/decision`, { approve: true })}>
                          <Check size={14} aria-hidden="true" /> 批准操作
                        </button>
                        <button className="secondary" disabled={busy} onClick={() => void act(`steps/${step.id}/decision`, { approve: false })}>
                          <X size={14} aria-hidden="true" /> 拒绝
                        </button>
                      </div>
                    </article>
                  ))}
                </section>
              )}
              {completedSteps.length > 0 && (
                <details className="workspace-disclosure agent-trace">
                  <summary>执行记录 · {completedSteps.length} 步</summary>
                  <ol className="step-list">
                    {completedSteps.map((step) => (
                      <li key={step.id} className={`agent-step ${step.status}`}>
                        <div className="step-marker" aria-hidden="true">
                          {step.status === "succeeded" ? <Check size={14} /> :
                            step.status === "running" ? <LoaderCircle size={14} className="spin" /> : step.sequence}
                        </div>
                        <div className="step-content">
                          <div className="step-heading">
                            <strong>{step.tool_name || "模型处理"}</strong>
                            <span className="badge">{statusLabel(step.status)}</span>
                          </div>
                          {step.arguments && (
                            <details>
                              <summary>操作参数</summary>
                              <pre>{JSON.stringify(step.arguments, null, 2)}</pre>
                            </details>
                          )}
                          {step.result != null && (
                            <details>
                              <summary>执行结果</summary>
                              <pre>{typeof step.result === "string" ? step.result : JSON.stringify(step.result, null, 2)}</pre>
                            </details>
                          )}
                          {step.error && <p className="error">{step.error}</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </article>
          )}
        </div>
      )}
    </section>
  );
}
