import { useEffect, useState } from "react";
import { api, csrfHeaders } from "../api";

type Direction = {
  title: string;
  purpose: string;
  conflict: string;
  thread: string;
  hook: string;
  scenes: string[];
};

type Chapter = {
  id: string;
  title: string;
  status: string;
  chapter_number: number | null;
  outline_node_id?: string | null;
};

export type ChapterChanges = {
  title?: string;
  chapter_number?: number;
  plan?: string;
  status?: string;
};

const localIdeas: Direction[] = [
  {
    title: "让主角补救",
    purpose: "把上一场造成的问题转化成一个现在就能行动的目标。",
    conflict: "让帮助主角的人对补救办法提出条件。",
    thread: "推动主角眼下最想解决的问题。",
    hook: "补救成功了一半，新条件迫使主角做选择。",
    scenes: ["写清上一场的直接后果，给主角一个小目标。", "让主角试着补救，遇到要求不同的人。", "用一个能看见的变化收尾。"],
  },
  {
    title: "让局外人先行动",
    purpose: "换一个人物推动局面，迫使主角重新判断形势。",
    conflict: "这个人物的安排与主角当前的目标冲突。",
    thread: "从已经埋下的疑问里挑一个，给出部分答案。",
    hook: "这条答案改变了主角对某人的判断。",
    scenes: ["让此前较少发言的角色完成一个具体动作。", "揭示这个动作和已出现的线索有什么关系。", "留下一件主角打算追问的事。"],
  },
];

function describe(idea: Direction) {
  return [idea.title, `本章作用：${idea.purpose}`, `冲突：${idea.conflict}`,
    `推进：${idea.thread}`, `留给后续：${idea.hook}`,
    ...idea.scenes.map((scene, i) => `场景 ${i + 1}：${scene}`)].join("\n");
}

export function ChapterPlan({ novelId, chapter, hasBody, dirty, offline, blocked, onUpdate, onNext, onReview }: {
  novelId: string;
  chapter: Chapter;
  hasBody: boolean;
  dirty: boolean;
  offline: boolean;
  blocked: boolean;
  onUpdate: (changes: ChapterChanges) => Promise<void>;
  onNext: () => void;
  onReview: () => void;
}) {
  const [plan, setPlan] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [title, setTitle] = useState(chapter.title);
  const [number, setNumber] = useState(chapter.chapter_number?.toString() || "");
  const [choiceText, setChoiceText] = useState("");
  const [choices, setChoices] = useState<Direction[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/novels/${novelId}`;
  useEffect(() => {
    const controller = new AbortController();
    if (chapter.outline_node_id) {
      api<{ synopsis: string }>(`${path}/outlines/${chapter.outline_node_id}`, { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) {
            setConfirmed(data.synopsis);
            setPlan((current) => current || data.synopsis);
          }
        })
        .catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    }
    return () => controller.abort();
  }, [chapter.outline_node_id, path]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : "操作暂时无法完成。"); }
    finally { setBusy(false); }
  }

  return <details className="review-panel" open={!hasBody && !confirmed || undefined}>
    <summary><strong>本章计划</strong> · {chapter.status === "completed" ? "已定稿" : chapter.status === "review" ? "待审阅" : confirmed ? "已有场景计划" : "待规划"}</summary>
    <p>确定本章怎么推进故事，再开始写正文。可以选一个方向，或者把几个方向合在一起。</p>
    <label>自己的方向或追问
      <textarea rows={2} maxLength={3000} value={choiceText} onChange={(event) => setChoiceText(event.target.value)} />
    </label>
    <div className="review-actions">
      {!offline && <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
        const { data } = await api<{ choices: Direction[] }>(`${path}/chapters/${chapter.id}/plan-options`, {
          method: "POST", headers: csrfHeaders(), body: JSON.stringify({ direction: choiceText || plan.slice(0, 3000) }),
        });
        setChoices(data.choices);
      })}>{choiceText || choices.length ? "按我的方向再构思" : "根据前文给我几个走向"}</button>}
      <button type="button" className="text-button" disabled={busy} onClick={() => setChoices(localIdeas)}>看本地构思卡</button>
    </div>
    {choices.map((idea) => <div className="review-panel" key={idea.title}>
      <strong>{idea.title}</strong>
      <p>{idea.purpose}</p><p>{idea.conflict}</p>
      <p>推进：{idea.thread}</p><p>后续：{idea.hook}</p>
      <button type="button" className="secondary" onClick={() => setPlan(describe(idea))}>选这个方向</button>
      <button type="button" className="text-button" onClick={() => setPlan((current) =>
        [current, describe(idea)].filter(Boolean).join("\n\n").slice(0, 12000))}>合并到我的计划</button>
    </div>)}
    <label>可编辑的场景计划
      <textarea rows={6} maxLength={12000} value={plan} onChange={(event) => setPlan(event.target.value)}
        placeholder="写下主角想做什么、谁阻止了他、事情如何改变、本章要推进哪条线。" />
    </label>
    <button type="button" className="primary" disabled={busy || blocked || dirty || !plan.trim() || plan === confirmed}
      onClick={() => void run(async () => {
        await onUpdate({ plan: plan.trim(), ...(chapter.status === "planned" ? { status: "draft" } : {}) });
        setConfirmed(plan.trim());
      })}>确认场景计划</button>
    {dirty && <p className="small muted">保存正文后，可以确认场景计划或进入审稿。</p>}
    <details>
      <summary>章节标题与顺序</summary>
      <label>标题<input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>章号<input type="number" value={number} min={1} max={2147483647} onChange={(event) => setNumber(event.target.value)} /></label>
      <button type="button" className="secondary" disabled={busy || blocked || dirty || !title.trim() ||
        (number !== "" && (!Number.isSafeInteger(Number(number)) || Number(number) < 1 || Number(number) > 2147483647))}
        onClick={() => void run(() => onUpdate({ title: title.trim(), ...(number ? { chapter_number: Number(number) } : {}) }))}>保存标题与章号</button>
    </details>
    <div className="review-actions">
      {chapter.status === "completed" ? <>
        <button type="button" className="secondary" disabled={busy || blocked || dirty} onClick={() => void run(() => onUpdate({ status: "draft" }))}>重开修改</button>
        <button type="button" className="primary" disabled={busy || blocked || dirty} onClick={onNext}>继续下一章</button>
      </> : <button type="button" className="secondary" disabled={busy || blocked || dirty || !hasBody}
        onClick={() => void run(async () => {
          if (chapter.status !== "review") await onUpdate({ status: "review" });
          onReview();
        })}>开始审稿与定稿</button>}
    </div>
    {busy && <p role="status">正在处理本章计划…</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </details>;
}
