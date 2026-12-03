import { serializeMarkdown } from "../markdown";

export type Draft = {
  mode: "rich" | "markdown";
  markdown: string;
  richContent: Record<string, unknown>;
  base: string;
  updated: number;
};

const tabId = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(36).slice(2);

export function draftKey(user: string, chapter: string) {
  return `novelforge.draft:${user}:${chapter}:`;
}

export function storeDraft(prefix: string, draft: Draft) {
  const key = prefix + tabId;
  localStorage.setItem(key, JSON.stringify(draft));
  return key;
}

export function readDrafts(prefix: string) {
  const found: { key: string; draft: Draft; raw: string }[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const draft = JSON.parse(raw) as Draft | null;
        if (draft?.base && typeof draft.markdown === "string" && draft.richContent &&
          (draft.mode === "rich" || draft.mode === "markdown")) found.push({ key, draft, raw });
      } catch { /* Ignore a malformed draft without affecting the rest. */ }
    }
  } catch {
    // The current editor remains accessible when local storage is blocked.
  }
  return found.sort((left, right) => right.draft.updated - left.draft.updated);
}

export function clearUnchangedDraft(entry: { key: string; raw: string }) {
  if (localStorage.getItem(entry.key) === entry.raw) localStorage.removeItem(entry.key);
}

export function draftText(draft: Pick<Draft, "mode" | "markdown" | "richContent">) {
  return draft.mode === "markdown" ? draft.markdown : serializeMarkdown(draft.richContent);
}
