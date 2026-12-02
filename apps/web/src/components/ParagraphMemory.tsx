import { useEffect, useRef, useState } from "react";
import { api, csrfHeaders } from "../api";
import { position, type Cursor } from "./memoryPosition";

type Packet = {
  prefix_matches: boolean;
  author_intent: string[];
  facts: {kind: string; subject: string; value: string; source: string}[];
  character_states: {name: string; state: string; order: string}[];
  earlier_evidence: {source: string; text: string}[];
  previous_chapters: {source: string; text: string}[];
};
const kinds: Record<string, string> = { book: "全书状态", character: "人物状态", chapter: "章节状态", event: "事件时间线", thread: "伏笔与待解问题" };

export function ParagraphMemory({ path, cursor, version, dirty, savedLines }: { savedLines: string[]; path: string; cursor: Cursor; version: number; dirty: boolean }) {
  const [open, setOpen] = useState(false);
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
  return <details className="paragraph-memory" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>第 {before + 1} 段 · 写到这里的记忆</summary>
    {open && <div className="settings-form">
      {packet ? <div>
        {packet.author_intent.filter(Boolean).length > 0 && <p><strong>作者构思</strong>　{packet.author_intent.filter(Boolean).join(" · ")}</p>}
        {packet.previous_chapters.filter(r => r.text).map((r,i) => <details key={i}><summary>前文 · {r.source}</summary><p>{r.text}</p></details>)}
        {packet.earlier_evidence.map((r,i) => <details key={i}><summary>相关原文 · {r.source}</summary><p>{r.text}</p></details>)}
        {packet.facts.map((r,i) => <p key={i}><strong>{r.subject}</strong>　{r.value} <small>{r.source}</small></p>)}
        {packet.character_states.map((r,i) => <p key={i}><strong>{r.name}</strong>　{r.state}</p>)}
        {!packet.facts.length && !packet.character_states.length && <p className="muted">此处尚无已确认的状态变化。</p>}
        {!packet.prefix_matches && <p>前文草稿已改，只引用能够核对来源的记忆。</p>}
      </div> : !error && <small>正在读取此处的记忆…</small>}
      {cursor.nearby.trim() && <details><summary>此处之前的草稿</summary><p>{cursor.nearby}</p></details>}
      <details key={sourceKey}><summary>记下本段发生的变化</summary>
        <div className="settings-form"><p>{cursor.line || "先在正文中点选有内容的段落。"}</p>
          {dirty && <small>保存正文后，就能把变化标到这一段。</small>}
          <label>记到哪里<select value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(kinds).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>追踪谁或什么<input maxLength={120} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="例如：阿岚知道的秘密、铜钥匙的去向" /></label>
          <label>现在是什么状态<textarea rows={2} maxLength={600} value={value} onChange={e=>setValue(e.target.value)} /></label>
          <div className="guide-actions"><button className="secondary" disabled={busy || dirty || !cursor.line} onClick={() => void act(true)}>从本段提取候选</button>
          <button className="primary" disabled={busy || dirty || !cursor.line || !subject.trim() || !value.trim()} onClick={() => void act(false)}>确认记入</button></div>
        </div>
      </details>
      {message && <small role="status">{message}</small>}
      {error && <p role="alert">{error}</p>}
    </div>}
  </details>;
}

export function MemoryFiles({ novelId }: { novelId: string }) {
  const [files, setFiles] = useState<Record<string,string>>({});
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("全书状态.md");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    api<Record<string,string>>(`/novels/${novelId}/memory/files`).then(({data}) => {if (active) setFiles(data);})
      .catch(e => {if(active) setError(e.message);});
    return () => { active = false; };
  }, [novelId, open]);
  return <details className="guide-notes" onToggle={e=>setOpen(e.currentTarget.open)}><summary>这本书的记忆文件</summary>
    {open && <div className="settings-form"><label>文件<select value={name} onChange={e=>setName(e.target.value)}>{Object.keys(files).map(k=><option key={k}>{k}</option>)}</select></label>
    <pre>{files[name] || (name in files ? "尚无段落记录" : "读取中…")}</pre>{error && <p role="alert">{error}</p>}</div>}
  </details>;
}
