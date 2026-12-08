import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { api, csrfHeaders } from "../api";
import { position } from "./memoryPosition";
import "./writing.css";

type Fact = { kind: string; subject: string; value: string; source: string };
type Props = {
  path: string;
  version: number;
  lines: string[];
  blocked: boolean;
  onFinalize: () => Promise<void>;
};

export function ChapterFinalize({ path, version, lines, blocked, onFinalize }: Props) {
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [paragraph, setParagraph] = useState(lines.length);
  const [kind, setKind] = useState("character");
  const [subject, setSubject] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function point(before: number) {
    const completed = lines.slice(0, before).join("\n");
    return position({ before, completed, nearby: completed.slice(-1200), line: lines[before] || "" });
  }

  async function readFacts() {
    const { data } = await api<{ facts: Fact[] }>(path + "/at", {
      method: "POST", headers: csrfHeaders(), body: JSON.stringify(await point(lines.length)),
    });
    setFacts(data.facts);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : "操作未完成，请重试。"); }
    finally { setBusy(false); }
  }

  const validParagraph = Number.isInteger(paragraph) && paragraph > 0 && paragraph <= lines.length;
  const hasPendingFact = Boolean(subject.trim() || value.trim());
  return <section className="review-panel chapter-finalize" aria-label="定稿前核对">
    <header>
      <h2>定稿前核对</h2>
      <p className="muted">核对本章结束时的人物状态、事件与伏笔。</p>
    </header>
    {blocked && <p className="small muted">请先保存正文并处理待审核的改动。</p>}
    <div>
      <button type="button" className="secondary" disabled={busy || blocked || !lines.length}
        onClick={() => void run(readFacts)}>{facts ? "刷新章末设定" : "查看章末设定"}</button>
    </div>
    {facts && (facts.length ? <div className="memory-facts">{facts.map((fact) => <article key={`${fact.kind}:${fact.subject}`}>
      <h3>{fact.subject}</h3><p>{fact.value}</p><small className="memory-source-label">{fact.source}</small>
    </article>)}</div> : <p className="muted">本章结束时，没有已确认的设定需要核对。</p>)}
    <details className="writing-disclosure">
      <summary><span>记录一处变化</span><ChevronRight className="writing-chevron" size={15} aria-hidden="true" /></summary>
      <fieldset className="writing-disclosure-content" disabled={busy || blocked || !lines.length}>
        <legend className="sr-only">确认一条本章变化</legend>
        <div className="finalize-source-fields">
          <label className="writing-field">类型<select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="character">人物状态</option><option value="event">事件</option><option value="thread">伏笔</option>
            <option value="book">全书设定</option>
          </select></label>
          <label className="writing-field">来源段落<input type="number" min={1} max={lines.length} value={paragraph}
            onChange={(event) => setParagraph(Number(event.target.value))} /></label>
        </div>
        {validParagraph && <blockquote>{lines[paragraph - 1]}</blockquote>}
        <label className="writing-field">对象
          <input maxLength={120} value={subject} onChange={(event) => { setSubject(event.target.value); setReviewed(false); }} />
        </label>
        <label className="writing-field">变化或结果
          <textarea rows={2} maxLength={600} value={value}
            onChange={(event) => { setValue(event.target.value); setReviewed(false); }} />
        </label>
        <button type="button" className="secondary" disabled={!validParagraph || !subject.trim() || !value.trim()}
          onClick={() => void run(async () => {
            await api(path + "/entries", {
              method: "POST", headers: csrfHeaders(),
              body: JSON.stringify({ position: await point(paragraph - 1), text: lines[paragraph - 1], paragraph,
                kind, subject: subject.trim(), value: value.trim(), version }),
            });
            setSubject(""); setValue(""); setReviewed(false);
            await readFacts();
          })}>核对原文并记入</button>
      </fieldset>
    </details>
    {facts && <label className="checkbox-label">
      <input type="checkbox" checked={reviewed} disabled={busy || blocked || hasPendingFact}
        onChange={(event) => setReviewed(event.target.checked)} />我已核对人物状态、事件和伏笔
    </label>}
    {facts && <div>
      <button type="button" className="primary" disabled={!reviewed || busy || blocked || hasPendingFact}
        onClick={() => void run(onFinalize)}>确认定稿</button>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
