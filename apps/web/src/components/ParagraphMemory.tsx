import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, ChevronRight } from "lucide-react";
import { api, csrfHeaders } from "../api";
import { position, type Cursor } from "./memoryPosition";
import "./writing.css";

type Locate = (chapterId: string, paragraph: number, source: string) => void;
type Citation = { source: string; chapter_id?: string; paragraph?: number };
type Passage = Citation & { text: string };

type Packet = {
  prefix_matches: boolean;
  author_intent: string[];
  facts: (Citation & { kind: string; subject: string; value: string; source_excerpt?: string })[];
  character_states: {name: string; state: string; order: string}[];
  earlier_evidence: Passage[];
  previous_chapters: Passage[];
};
const kinds: Record<string, string> = { book: "全书状态", character: "人物状态", chapter: "章节状态", event: "事件时间线", thread: "伏笔与待解问题" };

function SourceLink({ citation, excerpt, onLocate }: { citation: Citation; excerpt: string; onLocate?: Locate }) {
  const { chapter_id: chapterId, paragraph, source } = citation;
  if (!chapterId || !onLocate) return <small className="memory-source-label">{source}</small>;
  return <button type="button" className="text-button memory-source-link"
    onClick={() => onLocate(chapterId, paragraph ?? 0, paragraph ? excerpt : "")}>
    {source}<ArrowUpRight size={13} aria-hidden="true" />
  </button>;
}

export function ParagraphMemory({ path, cursor, version, dirty, savedLines, onLocate, onResume }: {
  savedLines: string[];
  path: string;
  cursor: Cursor;
  version: number;
  dirty: boolean;
  onLocate?: Locate;
  onResume: () => void;
}) {
  const [open, setOpen] = useState(false);
  const section = useRef<HTMLDetailsElement>(null);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState("character");
  const [subject, setSubject] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef(false);
  const { completed, before } = cursor;
  const lookup = cursor.nearby.slice(-400);
  useEffect(() => {
    setPacket(null); setError("");
    if (!open) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const pos = await position({ completed, before, nearby: lookup, line: "" }, savedLines);
        const { data } = await api<Packet>(path + "/at", { method: "POST", headers: csrfHeaders(), signal: controller.signal, body: JSON.stringify(pos) });
        if (!controller.signal.aborted) setPacket(data);
      } catch (e) { if (!controller.signal.aborted) setError((e as Error).message); }
    };
    const timer = setTimeout(() => void load(), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, path, before, completed, version, refresh, lookup, savedLines]);
  useEffect(() => {setValue(""); setSubject(""); setMessage("");}, [path, before, completed, cursor.line]);
  const sourceKey = JSON.stringify([path, before, cursor.line, completed, version]);
  const currentKey = useRef(sourceKey);
  currentKey.current = sourceKey;
  async function act(suggest: boolean) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const anchor = { text: cursor.line, position: await position(cursor) };
      if (suggest) {
        const { data } = await api<{suggestion: string; mode: string}>(path + "/suggest", {method: "POST", headers: csrfHeaders(), body: JSON.stringify(anchor)});
        if (currentKey.current === sourceKey) {
          setValue(data.suggestion); setMessage(data.mode === "ai" ? "AI 候选 · 请核对原文" : "本地原文摘录 · 可编辑");
        }
      } else {
        await api(path + "/entries", {method: "POST", headers: csrfHeaders(), body: JSON.stringify({ ...anchor, kind, subject: subject.trim(), value: value.trim(), version, paragraph: before + 1 })});
        if (currentKey.current === sourceKey) { setRefresh(n => n+1); setMessage("已确认，下一段起可引用。"); }
      }
    } catch (e) { if (currentKey.current === sourceKey) setError((e as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  const hasFacts = packet && (packet.facts.length > 0 || packet.character_states.length > 0);
  const passages = packet ? [...packet.earlier_evidence, ...packet.previous_chapters.filter(({ text }) => text)] : [];
  const locate: Locate | undefined = onLocate && ((chapterId, paragraph, excerpt) => {
    if (section.current) section.current.open = false;
    onLocate(chapterId, paragraph, excerpt);
  });
  return <details ref={section} className="paragraph-memory" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>
      <BookOpen size={15} aria-hidden="true" />
      <span>查这里的设定</span>
      <span className="memory-location">第 {before + 1} 段</span>
      <ChevronRight className="writing-chevron" size={14} aria-hidden="true" />
    </summary>
    {open && <div className="memory-panel">
      <header className="memory-panel-heading">
        <h3>第 {before + 1} 段之前</h3>
        <button type="button" className="text-button" onClick={() => {
          if (section.current) section.current.open = false;
          onResume();
        }}>继续写作</button>
      </header>
      {packet ? <>
        {!packet.prefix_matches && <p className="memory-notice">前文草稿有改动，仅显示出处仍可核对的设定。</p>}
        {hasFacts ? <div className="memory-facts">
          {packet.facts.slice(-4).reverse().map((fact) => <article key={`${fact.kind}:${fact.subject}`}>
            <h4>{fact.subject}</h4>
            <p>{fact.value}</p>
            <SourceLink citation={fact} excerpt={fact.source_excerpt ?? ""} onLocate={locate} />
          </article>)}
        </div> : <p className="muted">此处以前还没有已确认的设定。</p>}
        {(packet.facts.length > 4 || packet.character_states.length > 0) && <details className="writing-subsection">
          <summary>更多已确认的设定</summary>
          <div className="memory-facts">
            {packet.facts.slice(0, -4).reverse().map((fact) => <article key={`${fact.kind}:${fact.subject}`}>
              <h4>{fact.subject}</h4>
              <p>{fact.value}</p>
              <SourceLink citation={fact} excerpt={fact.source_excerpt ?? ""} onLocate={locate} />
            </article>)}
            {packet.character_states.map((state) => <article key={`${state.name}:${state.order}`}>
              <h4>{state.name}</h4><p>{state.state}</p>
            </article>)}
          </div>
        </details>}
        {passages.length > 0 && <details className="writing-subsection">
          <summary>相关原文（{passages.length}）</summary>
          <div className="memory-facts">{passages.map((passage) => <article key={`${passage.chapter_id ?? ""}:${passage.source}:${passage.paragraph ?? ""}`}>
            <SourceLink citation={passage} excerpt={passage.text} onLocate={locate} />
            <blockquote>{passage.text}</blockquote>
          </article>)}</div>
        </details>}
        {packet.author_intent.some(Boolean) && <details className="writing-subsection">
          <summary>作者构思</summary>
          <ul>{packet.author_intent.filter(Boolean).map((intent, index) => <li key={index}>{intent}</li>)}</ul>
        </details>}
      </> : !error && <p className="muted" role="status">正在查找此处的设定…</p>}
      {cursor.nearby.trim() && <details className="writing-subsection"><summary>此处之前的草稿</summary><blockquote>{cursor.nearby}</blockquote></details>}
      {cursor.line && <details key={sourceKey} className="writing-subsection"><summary>记下本段发生的变化</summary>
        <div className="writing-disclosure-content">
          <blockquote>{cursor.line}</blockquote>
          {dirty ? <p className="small muted">正文存为版本后，即可把变化记到这一段。</p> : <>
            <label className="writing-field">类型<select value={kind} onChange={(event) => setKind(event.target.value)}>
              {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label className="writing-field">对象
              <input maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)}
                placeholder="例如：阿岚知道的秘密、铜钥匙的去向" />
            </label>
            <label className="writing-field">变化或结果
              <textarea rows={2} maxLength={600} value={value} onChange={(event) => setValue(event.target.value)} />
            </label>
            <div className="review-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => void act(true)}>从原文提取</button>
              <button type="button" className="primary" disabled={busy || !subject.trim() || !value.trim()}
                onClick={() => void act(false)}>确认记入</button>
            </div>
          </>}
        </div>
      </details>}
      {message && <p className="small" role="status">{message}</p>}
      {error && <div className="memory-error">
        <p className="error" role="alert">{error}</p>
        {!packet && <button type="button" className="text-button" onClick={() => setRefresh((value) => value + 1)}>重试</button>}
      </div>}
    </div>}
  </details>;
}

export function MemoryFiles({ novelId, onLocate }: { novelId: string; onLocate?: Locate }) {
  const [files, setFiles] = useState<Record<string,string>>({});
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [name, setName] = useState("全书状态.md");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    api<Record<string,string>>(`/novels/${novelId}/memory/files`).then(({data}) => {if (active) setFiles(data);})
      .catch(e => {if(active) setError(e.message);});
    return () => { active = false; };
  }, [novelId, open, refresh]);
  return <details className="guide-notes" onToggle={e=>setOpen(e.currentTarget.open)}><summary>这本书的记忆文件</summary>
    {open && <div className="settings-form"><label>文件<select value={name} onChange={e=>setName(e.target.value)}>{Object.keys(files).map(k=><option key={k}>{k}</option>)}</select></label>
    <MemoryReview key={novelId} novelId={novelId} onLocate={onLocate} onResolved={() => setRefresh(value => value + 1)} />
    <pre>{files[name] || (name in files ? "尚无段落记录" : "读取中…")}</pre>{error && <p role="alert">{error}</p>}</div>}
  </details>;
}


type ReviewEntry = {
  key: string;
  chapter_title: string;
  chapter_id: string;
  version: number;
  paragraph: number;
  original_paragraph: number;
  source: string;
  subject: string;
  value: string;
};

function MemoryReview({ novelId, onResolved, onLocate }: { onLocate?: Locate; novelId: string; onResolved: () => void }) {
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/novels/${novelId}/memory/review`;
  useEffect(() => {
    const controller = new AbortController();
    api<ReviewEntry[]>(path, { signal: controller.signal })
      .then(({ data }) => setEntries(data))
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [path]);

  async function resolve(entry: ReviewEntry, action: "confirm" | "discard", fields: FormData) {
    setBusy(true);
    setError("");
    try {
      await api(`${path}/${entry.key}`, {
        method: "PATCH",
        headers: csrfHeaders(),
        body: JSON.stringify({
          action, version: entry.version, paragraph: entry.paragraph,
          subject: fields.get("subject"), value: fields.get("value"),
        }),
      });
      setEntries(items => items.filter(item => item.key !== entry.key));
      onResolved();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <details><summary>待核记忆（{entries.length}）</summary>
    {error && <p role="alert">{error}</p>}
    {entries.map(entry => <form className="settings-form" key={entry.key}
      onSubmit={event => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
        void resolve(entry, submitter?.value === "discard" ? "discard" : "confirm", new FormData(event.currentTarget));
      }}>
      <p>原出处：{entry.chapter_title} · 第 {entry.original_paragraph} 段</p>
      {onLocate && <button type="button" className="text-button" onClick={() => onLocate(
        entry.chapter_id, entry.paragraph, entry.source,
      )}>{entry.paragraph ? "定位到当前正文" : "打开来源章节"}</button>}
      {entry.paragraph > 0 && <blockquote>当前第 {entry.paragraph} 段：{entry.source}</blockquote>}
      <label>对象<input name="subject" defaultValue={entry.subject} required maxLength={120} /></label>
      <label>状态<textarea name="value" defaultValue={entry.value} required maxLength={5000} /></label>
      <div className="guide-actions">
        <button type="submit" className="primary" value="confirm" disabled={busy || !entry.paragraph}>按当前出处确认</button>
        <button type="submit" className="secondary" value="discard" formNoValidate disabled={busy}>弃用</button>
      </div>
    </form>)}
  </details>;
}
