import { useState } from "react";
import { draftText } from "./draftStore";
import type { Draft } from "./draftStore";

function downloadDraft(draft: Draft) {
  const rich = draft.mode === "rich";
  const content = rich ? JSON.stringify(draft.richContent, null, 2) : draft.markdown;
  const address = URL.createObjectURL(new Blob([content], { type: rich ? "application/json" : "text/markdown;charset=UTF-8" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = rich ? "NovelForge-本机草稿.tiptap.json" : "NovelForge-本机草稿.md";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(address), 30_000);
}

export function DraftComparison({ local, latest, onMerge, onKeep, onDismiss }: {
  local: Draft;
  latest: Draft;
  onMerge: (text: string) => void;
  onKeep: () => void;
  onDismiss: () => void;
}) {
  const [merged, setMerged] = useState(() => draftText(local));
  return <section className="review-panel" aria-label="比较草稿与保存版本">
    <h2>比较草稿与保存版本</h2>
    <p>可以使用当前草稿的原格式，或手动合并两份内容。确认后用「保存」写入新版本，服务器版本仍保留在历史里。</p>
    <details open><summary>你的草稿</summary><pre>{draftText(local)}</pre></details>
    <details open><summary>服务器版本 {latest.base}</summary><pre>{draftText(latest)}</pre></details>
    <label>手动合并（Markdown）<textarea rows={8} value={merged} onChange={(event) => setMerged(event.target.value)} /></label>
    <div className="review-actions">
      <button type="button" className="secondary" onClick={onKeep}>以我的原格式继续编辑</button>
      <button type="button" className="secondary" onClick={() => onMerge(merged)}>将合并结果放入编辑器</button>
      <button type="button" className="secondary" onClick={() => downloadDraft(local)}>另存我的草稿文件</button>
      <button type="button" className="text-button" onClick={onDismiss}>稍后处理</button>
    </div>
  </section>;
}
