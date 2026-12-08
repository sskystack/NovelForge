import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Sparkles } from "lucide-react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor, JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { api, csrfHeaders } from "../api";

import { ParagraphMemory } from "./ParagraphMemory";
import { richCursor, textCursor, position, type Cursor } from "./memoryPosition";
import "./writing.css";

type Selection = {
  cursor: Cursor;
  text: string;
  from: number;
  to: number;
  valid: () => boolean;
  richNodes?: (replacement: string) => JSONContent[];
  replace: (text: string) => boolean;
  anchor?: { left: number; top: number };
};

type Props = {
  mode: "rich" | "markdown";
  richContent: Record<string, unknown>;
  markdown: string;
  onRichChange: (value: Record<string, unknown>) => void;
  onMarkdownChange: (value: string) => void;
  novelId: string;
  chapterId: string;
  demo: boolean;
  version: number;
  savedLines: string[];
  dirty: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  onLocate?: (chapterId: string, paragraph: number, source: string, origin: {
    paragraph: number;
    source: string;
    selectionStart: number;
    mode: Props["mode"];
  }) => void;
  memoryTarget?: { paragraph: number; source: string; click: number; excerpt?: boolean; selectionStart?: number; mode?: Props["mode"] };
};

function matchesSource(text: string, target: NonNullable<Props["memoryTarget"]>) {
  return target.excerpt
    ? text.trim().startsWith(target.source.trim())
    : text.trim() === target.source.trim();
}

function richSelection(editor: Editor, container: HTMLDivElement | null): Selection | null {
  const { doc, selection } = editor.state;
  const { from, to, $from } = selection;
  if (selection.empty) return null;
  const text = doc.textBetween(from, to, "\n", "\n");
  if (!text.trim()) return null;
  const bounds = container?.getBoundingClientRect();
  const caret = bounds && editor.view.coordsAtPos(to);
  const valid = () => !editor.isDestroyed && editor.state.doc.eq(doc);
  const richNodes = (replacement: string): JSONContent[] => {
    const lines = replacement.split("\n");
    if ($from.parent.type.spec.code || lines.length === 1)
      return replacement ? [{ type: "text", text: replacement }] : [];
    return lines.flatMap((line, index) => {
      const nodes: JSONContent[] = [];
      if (index > 0) nodes.push({ type: "hardBreak" });
      if (line) nodes.push({ type: "text", text: line });
      return nodes;
    });
  };
  return {
    text, from, to, valid, richNodes, cursor: richCursor(editor),
    anchor: bounds && caret ? {
      left: Math.max(0, Math.min(caret.left - bounds.left, bounds.width - 165)),
      top: caret.bottom - bounds.top + 6,
    } : undefined,
    replace: (replacement) => valid() && editor.commands.insertContentAt({ from, to }, richNodes(replacement)),
  };

}

export function ManuscriptEditor(props: Props) {
  const { mode, richContent, markdown, onRichChange, onMarkdownChange } = props;
  const container = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const focused = useRef(false);
  const navigationSelection = useRef<{ from: number; to: number } | null>(null);
  const [cursor, setCursor] = useState(() => textCursor("", markdown));
  const [selected, setSelected] = useState<Selection | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [annotations, setAnnotations] = useState<Selection[]>([]);
  const [annotationError, setAnnotationError] = useState("");
  const [editing, setEditing] = useState<Selection | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit,
      Markdown.configure({ markedOptions: { gfm: true } }),
    ],
    content: richContent,
    editable: !props.readOnly,
    editorProps: {
      attributes: {
        "aria-label": "章节正文",
        role: "textbox",
        "aria-multiline": "true",
        "aria-placeholder": "从第一句话开始……",
      },
    },
    onCreate: ({ editor }) => {
      if (mode === "rich") setCursor(richCursor(editor));
    },
    onFocus: ({ editor }) => setCursor(richCursor(editor)),
    onSelectionUpdate: ({ editor }) => {
      setCursor(richCursor(editor));
      const { from, to } = editor.state.selection;
      const located = navigationSelection.current;
      navigationSelection.current = null;
      setSelected(located?.from === from && located.to === to ? null : richSelection(editor, container.current));
    },
    onUpdate: ({ editor }) => {
      setSelected(null);
      setCursor(richCursor(editor));
      onRichChange(editor.getJSON() as Record<string, unknown>);
    },
  });
  useEffect(() => {
    if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(richContent)) {
      editor.commands.setContent(richContent, { emitUpdate: false });
      if (mode === "rich") setCursor(richCursor(editor));
    }
  }, [editor, mode, richContent]);

  useEffect(() => { editor?.setEditable(!props.readOnly, false); }, [editor, props.readOnly]);

  const target = props.memoryTarget;
  useEffect(() => {
    if (!props.autoFocus || focused.current || props.readOnly || target) return;
    if (mode === "rich" && !editor) return;
    // Wait until EditorContent has moved the Tiptap view into the document.
    const frame = requestAnimationFrame(() => {
      const field = mode === "rich" ? editor?.view.dom : textarea.current;
      if (!field?.isConnected) return;
      field.focus({ preventScroll: true });
      focused.current = document.activeElement === field;
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, mode, props.autoFocus, props.readOnly, target]);

  useEffect(() => {
    if (!target || !target.paragraph) return;
    const caret = target.mode === mode ? target.selectionStart : undefined;
    if (mode === "markdown" && textarea.current) {
      const input = textarea.current;
      const locate = (from: number, to: number) => {
        navigationSelection.current = { from, to };
        input.focus({ preventScroll: true });
        input.setSelectionRange(from, to);
        const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight) || 24;
        input.scrollTop = Math.max(0, input.value.slice(0, from).split("\n").length * lineHeight - input.clientHeight / 3);
        input.scrollIntoView?.({ block: "nearest" });
        setCursor(textCursor(input.value.slice(0, from), input.value.slice(from)));
        setSelected(null);
      };
      let paragraph = 0;
      let offset = 0;
      for (const line of input.value.split("\n")) {
        if (line.trim() && ++paragraph === target.paragraph) {
          if (!matchesSource(line, target)) break;
          if (caret !== undefined && caret >= offset && caret <= offset + line.length) locate(caret, caret);
          else locate(offset, offset + line.length);
          return;
        }
        offset += line.length + 1;
      }
      if (!target.source && caret !== undefined && caret >= 0 && caret <= input.value.length) locate(caret, caret);
    }
    if (mode === "rich" && editor) {
      let paragraph = 0;
      let range: { from: number; to: number } | undefined;
      editor.state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        if (range) return false;
        const text = node.textBetween(0, node.content.size, "", "\n");
        let start = pos + 1;
        for (const line of text.split("\n")) {
          if (line.trim() && ++paragraph === target.paragraph && matchesSource(line, target)) {
            range = { from: start, to: start + line.length };
            break;
          }
          start += line.length + 1;
        }
        return false;
      });
      if (caret !== undefined &&
        (range ? caret >= range.from && caret <= range.to : !target.source && caret > 0 && caret < editor.state.doc.content.size)) {
        range = { from: caret, to: caret };
      }
      if (range) {
        navigationSelection.current = range;
        editor.chain().focus().setTextSelection(range).scrollIntoView().run();
        setSelected(null);
      }
    }
  }, [editor, mode, target]);


  function addAnnotation(target: Selection) {
    const existing = annotations.filter((item) => item.valid());
    if (existing.some((item) => target.from < item.to && item.from < target.to)) {
      setAnnotationError("这处选区与已有批注重叠。先移除其中一处，再添加。");
      return;
    }
    setAnnotationError("");
    setAnnotations([...existing, target].sort((a, b) => a.from - b.from));
  }

  function applyAnnotations(items: { target: Selection; replacement: string }[]) {
    if (items.some(({ target }) => !target.valid())) return false;
    const changes = [...items].sort((a, b) => b.target.from - a.target.from);
    if (mode === "rich") {
      if (!editor || editor.isDestroyed) return false;
      const chain = editor.chain();
      for (const { target, replacement } of changes) {
        if (!target.richNodes) return false;
        chain.insertContentAt({ from: target.from, to: target.to }, target.richNodes(preserveWhitespace(target.text, replacement)));
      }
      if (!chain.run()) return false;
    } else {
      let result = markdown;
      for (const { target, replacement } of changes)
        result = result.slice(0, target.from) + preserveWhitespace(target.text, replacement) + result.slice(target.to);
      onMarkdownChange(result);
    }
    setSelected(null);
    setAnnotations([]);
    setBatchOpen(false);
    return true;
  }

  return (
    <div ref={container} className="selection-editor">
      <ParagraphMemory
        path={`/novels/${props.novelId}/chapters/${props.chapterId}/memory`}
        cursor={cursor}
        savedLines={props.savedLines}
        version={props.version}
        dirty={props.dirty}
        onLocate={props.onLocate && ((chapterId, paragraph, source) => props.onLocate?.(chapterId, paragraph, source, {
          paragraph: cursor.before + 1,
          source: cursor.line,
          selectionStart: mode === "rich" ? editor?.state.selection.from ?? 1 : textarea.current?.selectionStart ?? 0,
          mode,
        }))}
        onResume={() => {
          if (mode === "rich") editor?.view.dom.focus({ preventScroll: true });
          else textarea.current?.focus({ preventScroll: true });
        }}
      />
      {mode === "rich" ? (
        <EditorContent editor={editor} className="rich-editor" />
      ) : (
        <textarea
          ref={textarea}
          className="markdown-editor"
          aria-label="Markdown 源码"
          value={markdown}
          readOnly={props.readOnly}
          onChange={(event) => {
            setSelected(null);
            const field = event.currentTarget;
            setCursor(textCursor(field.value.slice(0, field.selectionStart), field.value.slice(field.selectionStart)));
            onMarkdownChange(event.target.value);
          }}
          onSelect={({ currentTarget: field }) => {
            const { selectionStart: from, selectionEnd: to, value } = field;
            const text = value.slice(from, to);
            const current = textCursor(value.slice(0, from), value.slice(from));
            const located = navigationSelection.current;
            navigationSelection.current = null;
            setCursor(current);
            setSelected(text.trim() && !(located?.from === from && located.to === to) ? {
              text, from, to, cursor: current,
              valid: () => textarea.current?.value === value,
              replace: (replacement) => {
                if (textarea.current?.value !== value) return false;
                onMarkdownChange(value.slice(0, from) + replacement + value.slice(to));
                return true;
              },
            } : null);
          }}
          placeholder="从第一句话开始……"
          spellCheck={false}
        />
      )}
      {selected && !editing && !props.readOnly && (
        <div className="selection-edit-trigger" style={selected.anchor && { ...selected.anchor, right: "auto" }}>
          <button type="button" className="secondary" onMouseDown={(event) => event.preventDefault()} onClick={() => setEditing(selected)}>
            <Sparkles size={15} /> AI 编辑选中文字
          </button>
          <button type="button" className="secondary" onMouseDown={(event) => event.preventDefault()} onClick={() => addAnnotation(selected)}>
            加入批注
          </button>
        </div>
      )}
      {annotationError && <p role="alert">{annotationError}</p>}
      {annotations.length > 0 && !props.readOnly && <div className="review-actions">
        <button type="button" className="secondary" onClick={() => setBatchOpen(true)}>统一审阅批注（{annotations.length}）</button>
        <button type="button" className="text-button" onClick={() => { setAnnotations([]); setAnnotationError(""); }}>清空批注</button>
      </div>}
      {batchOpen && <BatchEditDialog novelId={props.novelId} chapterId={props.chapterId} savedLines={props.savedLines}
        annotations={annotations} onClose={() => setBatchOpen(false)} onApply={applyAnnotations} />}
      {editing && (
        <SelectionEditDialog
          novelId={props.novelId}
          chapterId={props.chapterId}
          demo={props.demo}
          target={editing} savedLines={props.savedLines}
          onClose={() => setEditing(null)}
          onApplied={() => {
            setEditing(null);
            setSelected(null);
            requestAnimationFrame(() => {
              if (mode === "rich" && editor && !editor.isDestroyed) editor.commands.focus();
              else textarea.current?.focus();
            });
          }}
        />
      )}
    </div>
  );
}

function SelectionEditDialog({
  novelId, chapterId, demo, target, onClose, onApplied, savedLines,
}: Pick<Props, "novelId" | "chapterId" | "demo" | "savedLines"> & {
  target: Selection;
  onClose: () => void;
  onApplied: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const instruction = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [useMemory, setUseMemory] = useState(true);
  const [instructions, setInstructions] = useState("");
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tooLong = Array.from(target.text.trim()).length > 8_000;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    instruction.current?.focus();
    return () => {
      pending.current?.abort();
      pending.current = null;
      element?.close();
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || tooLong || !instructions.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setReplacement("");
    try {
      const { data } = await api<{ replacement: string }>(
        `/novels/${novelId}/ai/generations/edit-selection`,
        {
          method: "POST",
          headers: csrfHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            chapter_id: chapterId,
            ...(useMemory ? { position: await position(target.cursor, savedLines) } : {}),
            selected_text: target.text.trim(),
            instructions: instructions.trim(),
          }),
        },
      );
      if (!controller.signal.aborted) setReplacement(data.replacement);
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : "未能生成修改建议，请重试。");
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  };

  const apply = () => {
    if (!replacement || busy) return;
    if (target.replace(preserveWhitespace(target.text, replacement))) {
      onApplied();
    } else {
      setReplacement("");
      setError("选区所在的正文已变更，请关闭后重新选取。");
    }
  };

  return (
    <dialog
      ref={dialog}
      className="selection-edit-dialog"
      aria-labelledby="selection-edit-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="selection-edit-title">AI 编辑选区</h2>
        <p className="muted">
          {demo ? "演示模式。修改建议仅用于体验流程。" : "修改会提交给当前配置的模型。"}
        </p>
        <label><input type="checkbox" checked={useMemory} disabled={busy} onChange={e => {setUseMemory(e.target.checked);setReplacement("");}} />参考此处之前的书稿与已确认状态</label>
        <div className="selection-edit-comparison">
          <section>
            <h3>原文</h3>
            <pre>{target.text}</pre>
          </section>
          {replacement && (
            <section>
              <h3>修改建议</h3>
              <pre>{replacement}</pre>
            </section>
          )}
        </div>
        <label>
          编辑要求
          <textarea
            ref={instruction}
            value={instructions}
            maxLength={2_000}
            rows={3}
            disabled={busy}
            placeholder="例如：让这段对白更克制，保留原意。"
            onChange={(event) => {
              setInstructions(event.target.value);
              setReplacement("");
            }}
          />
        </label>
        {tooLong && <p role="alert">选区超过 8,000 字，请缩短后重试。</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="selection-edit-actions">
          <button type="button" className="secondary" onClick={onClose}>关闭</button>
          <button type="submit" className={replacement ? "secondary" : "primary"}
            disabled={busy || tooLong || !instructions.trim()}>
            {busy ? "正在生成…" : replacement ? "重新生成" : "生成修改建议"}
          </button>
          {replacement && (
            <button type="button" className="primary" onClick={apply}>替换选区</button>
          )}
        </div>
        {replacement && <p className="muted">替换会更新当前草稿，保存后才会创建版本。</p>}
      </form>
    </dialog>
  );
}


function preserveWhitespace(original: string, replacement: string) {
  const leading = original.match(/^\s*/)?.[0] || "";
  const trailing = original.match(/\s*$/)?.[0] || "";
  return leading + replacement.replace(/\r\n?/g, "\n") + trailing;
}

function BatchEditDialog({ annotations, novelId, chapterId, savedLines, onClose, onApply }: Pick<Props, "novelId" | "chapterId" | "savedLines"> & {
  annotations: Selection[];
  onClose: () => void;
  onApply: (items: { target: Selection; replacement: string }[]) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [rows, setRows] = useState(() => annotations.map((target) => ({
    target, instruction: "", replacement: "", accepted: false, error: "",
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { pending.current?.abort(); element?.close(); };
  }, []);

  async function suggest() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      for (const [i, row] of rows.entries()) {
        if (!row.instruction.trim() || row.replacement || controller.signal.aborted) continue;
        try {
          if (!row.target.valid()) throw new Error("选区已变化，请重新选择正文。");
          const { data } = await api<{ replacement: string }>(`/novels/${novelId}/ai/generations/edit-selection`, {
            method: "POST", headers: csrfHeaders(), signal: controller.signal,
            body: JSON.stringify({ chapter_id: chapterId, position: await position(row.target.cursor, savedLines),
              selected_text: row.target.text.trim(), instructions: row.instruction.trim() }),
          });
          if (!controller.signal.aborted) setRows((current) => current.map((item, index) => index === i
            ? { ...item, replacement: data.replacement, error: "" } : item));
        } catch (err) {
          if (!controller.signal.aborted) setRows((current) => current.map((item, index) => index === i
            ? { ...item, error: err instanceof Error ? err.message : "无法生成修改建议。" } : item));
        }
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const accepted = rows.filter((row) => row.accepted && row.replacement);
  return <dialog ref={dialog} className="selection-edit-dialog" aria-labelledby="batch-edit-title"
    onCancel={(event) => {event.preventDefault();onClose();}}>
    <h2 id="batch-edit-title">统一审阅批注</h2>
    {rows.map((row, i) => <section className="review-panel" key={row.target.from}>
      <h3>批注 {i + 1}</h3><pre>{row.target.text}</pre>
      <label>修改要求<textarea rows={2} maxLength={2000} disabled={busy} value={row.instruction}
        onChange={(event) => setRows((current) => current.map((item, index) => index === i
          ? { ...item, instruction: event.target.value, replacement: "", accepted: false, error: "" } : item))} /></label>
      {row.replacement && <>
        <label>修改建议<textarea rows={3} disabled={busy} value={row.replacement}
          onChange={(event) => setRows((current) => current.map((item, index) => index === i
            ? { ...item, replacement: event.target.value } : item))} /></label>
        <label><input type="checkbox" disabled={busy} checked={row.accepted} onChange={(event) =>
          setRows((current) => current.map((item, index) => index === i ? { ...item, accepted: event.target.checked } : item))} />采纳这处</label>
      </>}
      {row.error && <p role="alert">{row.error}</p>}
    </section>)}
    {error && <p role="alert">{error}</p>}
    <div className="selection-edit-actions">
      <button type="button" className="secondary" onClick={onClose}>关闭</button>
      <button type="button" className="secondary" disabled={busy || !rows.some((row) => row.instruction.trim() && !row.replacement)}
        onClick={() => void suggest()}>{busy ? "正在生成…" : "生成批注建议"}</button>
      <button type="button" className="primary" disabled={busy || !accepted.length}
        onClick={() => { if (!onApply(accepted)) setError("正文已变化，本次修改未应用。请重新选区。"); }}>应用已采纳修改（{accepted.length}）</button>
    </div>
  </dialog>;
}
