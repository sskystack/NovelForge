import { useEffect, useRef, useState } from "react";
import { api, csrfHeaders } from "../api";

import { MemoryFiles } from "./ParagraphMemory";

const topics = {
  seed: ["最初的念头", "有没有一个画面、人物或一句话，让你愿意多看一眼？", "关门前的电影院，有人替一个空座买了票。", "她给去世的爸爸发语音，今天第一次收到回复。"],
  interest: ["我在意的事", "这个画面里，你最舍不得删掉哪个细节？", "我关心这个人为什么还在等。", "我好奇那个平常的动作为什么突然变了。"],
  cause: ["人物的下一步", "如果主角现在做一件小事，谁会最先受到影响？", "去问最亲近的人，却发现对方想瞒着自己。", "决定装作没事，结果错过了一次见面的机会。"],
  arc: ["整本书的牵挂", "假如结尾再次出现开头的画面，你希望哪里变了？", "主角终于能说出当初咽下的那句话。", "动作还是一样，读者却知道它有了另一层意思。"],
  opening: ["第一场戏", "从哪一个瞬间写起，你现在就想试两句？", "从一个熟悉的动作第一次出了差错写起。", "从两个人见了面，却都避开一句话写起。"],
  next: ["接下来的发展", "接住上一场戏的结尾，谁现在有一件躲不开的事？", "让刚才一直沉默的人先做决定。", "让主角试着补救，看看这会怎样改变两个人的关系。"],
} as const;

type Topic = keyof typeof topics;
type Note = { topic: Topic; question: string; answer: string; origin: "author" | "suggestion"; review: boolean };
export type Guide = { revision: number; notes: Note[] };
type Question = { question: string; choices: string[] };
const order = Object.keys(topics) as Topic[];

function following(topic: Topic): Topic {
  return order[Math.min(order.indexOf(topic) + 1, order.length - 1)];
}

function localQuestion(topic: Topic, notes: Note[] = [], previous = ""): Question {
  const seed = notes.find(n => n.topic === "seed")?.answer;
  if (!previous && topic === "interest" && seed === topics.seed[3])
    return { question: "点开爸爸的语音，你更想听见哪一句？", choices: ["你吃饭了吗？她最想念的只是一句日常问候。", "千万别回家。她要决定该不该相信这个声音。"] };
  if (!previous && topic === "interest" && seed === topics.seed[2])
    return { question: "哪件事让你更想知道答案？", choices: ["买票的人一直在等谁？", "如果有人坐上那个空位，会发生什么？"] };
  if (previous && !previous.startsWith("哪种写法"))
    return { question: "哪种写法最让你觉得不对劲？先从想避开的方向聊。", choices: ["我不希望靠一个突然出现的坏人推动情节。", "我想让人物慢一点决定，先留在眼前这一幕。"] };

  const [, question, ...choices] = topics[topic];
  return { question, choices };
}

function contextNotes(notes: Note[]) {
  // Keep the latest decision on each part of the book alongside recent turns.
  const keep = new Set(order.map((topic) => notes.map((n) => n.topic).lastIndexOf(topic)));
  return notes.filter((_, i) => keep.has(i) || i >= notes.length - 16);
}

type Props = {
  guide: Guide;
  save: (notes: Note[]) => Promise<Guide>;
  premise: string;
  chapter?: string;
  novelId?: string;
  chapterId?: string;
  finish?: (guide: Guide) => void;
};

export function StoryGuidePanel({ guide, save, premise, chapter, novelId, chapterId, finish }: Props) {
  const initial = guide.notes.at(-1);
  const [topic, setTopic] = useState<Topic>(initial ? following(initial.topic) : "seed");
  const [prompt, setPrompt] = useState(() => localQuestion(topic, guide.notes));
  const [source, setSource] = useState("本地问题");
  const [draft, setDraft] = useState("");
  const [choice, setChoice] = useState(false);
  const [edit, setEdit] = useState<number | null>(null);
  const [includeChapter, setIncludeChapter] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const alive = useRef(true);
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; cancel.current?.abort(); };
  }, []);

  function reset(next: Topic) {
    setTopic(next); setPrompt(localQuestion(next)); setSource("本地问题");
    setEdit(null); setChoice(false); setDraft(""); setError("");
  }

  async function ask(next: Topic, notes: Note[], thought = "", previous = "") {
    const controller = new AbortController();
    cancel.current = controller;
    const { data } = await api<{ mode: string; suggestion: Question | null }>("/story-guide/prompt", {
      method: "POST", headers: csrfHeaders(), signal: controller.signal,
      body: JSON.stringify({ topic: next, premise: premise.slice(0, 2000), notes: contextNotes(notes),
        ...(includeChapter ? { novel_id: novelId, chapter_id: chapterId } : {}),
        thought, previous_question: previous, chapter_excerpt: includeChapter ? chapter : "" }),
    });
    if (!alive.current) return;
    if (data.mode === "ai" && data.suggestion) {
      setPrompt(data.suggestion); setSource("AI 追问");
    } else {
      setPrompt(localQuestion(next, notes, previous)); setSource("本地问题 · 在模型设置中连接 AI 可获得个性化追问");
    }
  }

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (err) { if (alive.current) setError(err instanceof Error ? err.message : "暂时无法完成，请重试。"); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }

  async function record(done = false, changeAngle = false) {
    let saved = guide;
    if (draft.trim()) {
      const entry: Note = { topic, question: prompt.question, answer: draft.trim(), origin: choice ? "suggestion" : "author", review: false };
      const notes = edit === null ? [...guide.notes, entry] : guide.notes.map((note, i) => {
        if (i === edit) return entry;
        return i > edit && guide.notes[edit].answer !== entry.answer ? { ...note, review: true } : note;
      });
      saved = await save(notes);
      if (!alive.current) return;
    }
    if (done) { finish?.(saved); return; }
    const next = changeAngle ? topic : following(topic);
    const previous = changeAngle ? prompt.question : "";
    reset(next);
    await ask(next, saved.notes, changeAngle ? draft : "", previous);
  }

  function revisit(i: number) {
    const note = guide.notes[i];
    reset(note.topic); setEdit(i); setDraft(note.answer); setChoice(note.origin === "suggestion");
    setPrompt({ question: note.question, choices: [] }); setSource("回看笔记");
  }

  return <section className="story-guide settings-form" aria-label="陪我理故事" aria-busy={busy}>
    <header><h2>陪我理故事</h2><p className="muted small">{finish ? "从一个画面聊起，书名和结局都可以晚点再想。" : "接着这本书的思路，聊开头、整本书，或者下一章。"}</p></header>
    {guide.notes.length > 0 && <details className="guide-notes"><summary>我的思路笔记（{guide.notes.length}）</summary>
      <ol>{guide.notes.map((note, i) => <li key={i}><strong>{topics[note.topic][0]}</strong>
        <small>{note.origin === "author" ? "自己的话" : "选中的方向"}{note.review && " · 待核对"}</small>
        <p>{note.answer}</p><button className="text-button" type="button" disabled={busy || Boolean(draft.trim()) || edit !== null} onClick={() => revisit(i)}>回看并修改</button>
      </li>)}</ol></details>}
    <fieldset disabled={busy} className="guide-controls">
      <label>想聊什么<select value={topic} disabled={Boolean(draft.trim()) || edit !== null} onChange={e => reset(e.target.value as Topic)}>
        {order.map(t => <option key={t} value={t}>{topics[t][0]}</option>)}</select></label>
      {guide.notes.length > 0 && edit === null && <blockquote>{guide.notes.at(-1)?.answer}</blockquote>}
      <h3>{prompt.question}</h3><small className="muted">{source}</small>
      <div className="guide-choices">{prompt.choices.map((value, i) => <button type="button" className="secondary" key={i} aria-pressed={choice && draft === value} onClick={() => { setDraft(value); setChoice(true); }}>{value}</button>)}</div>
      <label>用自己的话说<textarea rows={3} maxLength={3000} value={draft} placeholder="也可以只说：我不喜欢这个走向，因为……" onChange={e => { setDraft(e.target.value); setChoice(false); }} /></label>
      {chapter && <label className="checkbox-label"><input type="checkbox" checked={includeChapter} onChange={e => setIncludeChapter(e.target.checked)} />追问时参考当前章末尾</label>}
      <div className="guide-actions">
        <button type="button" className="primary" disabled={!draft.trim()} onClick={() => void run(() => record())}>{edit !== null ? "保存修改，接着聊" : "记下，接着聊"}</button>
        {edit === null && <button type="button" className="secondary" onClick={() => void run(() => record(false, true))}>请 AI 换个角度问</button>}
        {edit !== null ? <button type="button" className="text-button" onClick={() => reset(initial ? following(initial.topic) : "seed")}>取消修改</button> :
          !draft && topic !== "next" && <button type="button" className="text-button" onClick={() => reset(following(topic))}>这一步先留白</button>}
      </div>
      {finish && <button type="button" className="secondary" onClick={() => void run(() => record(true))}>带着这些想法去建书</button>}
    </fieldset>
    {busy && <p role="status">正在处理…</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </section>;
}

export function BookStoryGuide({ novelId, premise, chapter, chapterId, onLocate }: { onLocate?: (chapterId: string, paragraph: number, source: string) => void; novelId: string; premise: string; chapter?: string; chapterId?: string }) {
  const path = `/novels/${novelId}/story-guide`;
  const [guide, setGuide] = useState<Guide | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<Guide>(path).then(({ data }) => { if (active) setGuide(data); }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [path, attempt]);
  return <div className="book-story-guide"><MemoryFiles novelId={novelId} onLocate={onLocate} />{guide ? <StoryGuidePanel guide={guide} premise={premise} chapter={chapter} novelId={novelId} chapterId={chapterId} save={async notes => {
    const { data } = await api<Guide>(path, { method: "PATCH", headers: csrfHeaders(), body: JSON.stringify({ revision: guide.revision, notes }) });
    setGuide(data); return data;
  }} /> : error ? <p role="alert">{error} <button className="secondary" onClick={() => {setError(""); setAttempt(attempt + 1);}}>重试</button></p> : <p role="status">正在读取思路笔记…</p>}</div>;
}
