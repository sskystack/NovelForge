import type { Editor } from "@tiptap/react";

export type Cursor = { completed: string; nearby: string; line: string; before: number };

export function textCursor(before: string, after: string): Cursor {
  const lines = before.split("\n");
  const typed = lines.pop() || "";
  const completed = lines.map(s => s.trim()).filter(Boolean);
  return { completed: completed.join("\n"), before: completed.length,
    nearby: before.slice(-1800), line: (typed + after.split("\n", 1)[0]).trim() };
}

export function richCursor(editor: Editor): Cursor {
  const prefix: string[] = [];
  const caret = editor.state.selection.from;
  let before = "", after = "";
  editor.state.doc.descendants((node, pos) => {
    if (pos >= caret) return false;
    if (!node.isTextblock) return true;
    const end = pos + 1 + node.content.size;
    const split = Math.min(caret - pos - 1, node.content.size);
    if (caret > end) prefix.push(node.textBetween(0, node.content.size, "", "\n"));
    else {
      before = node.textBetween(0, split, "", "\n");
      after = node.textBetween(split, node.content.size, "", "\n");
    }
    return false;
  });
  return textCursor([...prefix, before].join("\n"), after);
}

type TextNode = { type?: string; text?: string; content?: TextNode[] };
type SavedVersion = { content_format: string; markdown: string | null; tiptap_json: TextNode | null };
export function savedParagraphs(version?: SavedVersion) {
  if (!version) return [];
  const blocks: string[] = [];
  const inline = (node: TextNode): string => node.type === "hardBreak" ? "\n" : (node.text || "") + (node.content || []).map(inline).join("");
  const visit = (node: TextNode) => {
    if (["paragraph", "heading", "codeBlock"].includes(node.type || "")) blocks.push(inline(node));
    else node.content?.forEach(visit);
  };
  if (version.tiptap_json) visit(version.tiptap_json);
  return (version.markdown ?? blocks.join("\n")).split("\n").map(line => line.trim()).filter(Boolean);
}

async function hashText(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

export async function position(cursor: Cursor, saved?: string[]) {
  const point = { before: cursor.before, nearby: cursor.nearby, digest: await hashText(cursor.completed) };
  if (!saved) return point;
  const draft = cursor.completed ? cursor.completed.split("\n") : [];
  let common = 0;
  while (common < draft.length && common < saved.length && draft[common] === saved[common]) common++;
  if (common === draft.length) return point;
  return { ...point, stable_before: common, stable_digest: await hashText(draft.slice(0, common).join("\n")) };
}
