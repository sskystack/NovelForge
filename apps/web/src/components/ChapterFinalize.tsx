import { useState } from "react";
import { api, csrfHeaders } from "../api";
import { position } from "./memoryPosition";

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
  return <section className="review-panel" aria-label="定稿前核对">
    <h2>定稿前核对</h2>
    <p>确认哪些变化要带给下一章。只写原文已经发生的事实，留给后续的想法可以写进下一章计划。</p>
    <button type="button" className="secondary" disabled={busy || blocked || !lines.length}
      onClick={() => void run(readFacts)}>查看本章结束时的已确认记忆</button>
    {facts && (facts.length ? <ul>{facts.map((fact) => <li key={`${fact.kind}:${fact.subject}`}>
      <strong>{fact.subject}</strong>　{fact.value} <small>· {fact.source}</small>
    </li>)}</ul> : <p>这个位置暂时没有已确认的记忆条目。</p>)}
    <fieldset disabled={busy || blocked || !lines.length}>
      <legend>确认一条本章变化</legend>
      <label>类型<select value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="character">人物状态</option><option value="event">事件</option><option value="thread">伏笔</option>
        <option value="book">全书设定</option>
      </select></label>
      <label>来源段落<input type="number" min={1} max={lines.length} value={paragraph}
        onChange={(event) => setParagraph(Number(event.target.value))} /></label>
      {validParagraph && <blockquote>{lines[paragraph - 1]}</blockquote>}
      <label>名称<input maxLength={120} value={subject} onChange={(event) => { setSubject(event.target.value); setReviewed(false); }} /></label>
      <label>变化或结果<textarea rows={2} maxLength={600} value={value}
        onChange={(event) => { setValue(event.target.value);setReviewed(false); }} /></label>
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
    <label className="checkbox-label">
      <input type="checkbox" checked={reviewed} disabled={!facts || busy || blocked || Boolean(subject.trim() || value.trim())}
        onChange={(event) => setReviewed(event.target.checked)} />我已核对人物状态、事件和伏笔
    </label>
    <button type="button" className="primary"
      disabled={!reviewed || busy || blocked || Boolean(subject.trim() || value.trim())}
      onClick={() => void run(onFinalize)}>确认定稿</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
