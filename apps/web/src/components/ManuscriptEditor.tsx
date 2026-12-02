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

type Selection = {
  cursor: Cursor;
  text: string;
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
};

function richSelection(editor: Editor, container: HTMLDivElement | null): Selection | null {
  const { doc, selection } = editor.state;
  const { from, to, $from } = selection;
  if (selection.empty) return null;
  const text = doc.textBetween(from, to, "\n", "\n");
  if (!text.trim()) return null;
  const bounds = container?.getBoundingClientRect();
  const caret = bounds && editor.view.coordsAtPos(to);
  return {
    text, cursor: richCursor(editor),
    anchor: bounds && caret ? {
      left: Math.max(0, Math.min(caret.left - bounds.left, bounds.width - 165)),
      top: caret.bottom - bounds.top + 6,
    } : undefined,
    replace: (replacement) => {
      if (editor.isDestroyed || !editor.state.doc.eq(doc)) return false;
      const lines = replacement.split("\n");
      const nodes: JSONContent[] = [];
      if ($from.parent.type.spec.code || lines.length === 1) {
        nodes.push({ type: "text", text: replacement });
      } else {
        lines.forEach((line, index) => {
          if (index > 0) nodes.push({ type: "hardBreak" });
          if (line) nodes.push({ type: "text", text: line });
        });
      }
      return editor.commands.insertContentAt({ from, to }, nodes);
    },
  };
}

export function ManuscriptEditor(props: Props) {
  const { mode, richContent, markdown, onRichChange, onMarkdownChange } = props;
  const container = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(() => textCursor("", markdown));
  const [selected, setSelected] = useState<Selection | null>(null);
  const [editing, setEditing] = useState<Selection | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit,
      Markdown.configure({ markedOptions: { gfm: true } }),
    ],
    content: richContent,
    editorProps: {
      attributes: {
        "aria-label": "章节正文",
        role: "textbox",
        "aria-multiline": "true",
        "data-placeholder": "从第一句话开始……",
      },
    },
    onSelectionUpdate: ({ editor }) => { setCursor(richCursor(editor)); setSelected(richSelection(editor, container.current)); },
    onUpdate: ({ editor }) => {
      setSelected(null);
      setCursor(richCursor(editor));
      onRichChange(editor.getJSON() as Record<string, unknown>);
    },
  });
  useEffect(() => {
    if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(richContent))
      editor.commands.setContent(richContent, { emitUpdate: false });
  }, [editor, richContent]);

  return (
    <div ref={container} className="selection-editor">
      {mode === "rich" ? (
        <EditorContent editor={editor} className="rich-editor" />
      ) : (
        <textarea
          ref={textarea}
          className="markdown-editor"
          aria-label="Markdown 源码"
          value={markdown}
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
            setCursor(current);
            setSelected(text.trim() ? {
              text, cursor: current,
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
      {selected && !editing && (
        <button
          className="secondary selection-edit-trigger"
          style={selected.anchor && { ...selected.anchor, right: "auto" }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setEditing(selected)}
        >
          <Sparkles size={15} /> AI 编辑选中文字
        </button>
      )}
      <ParagraphMemory path={`/novels/${props.novelId}/chapters/${props.chapterId}/memory`} cursor={cursor} savedLines={props.savedLines} version={props.version} dirty={props.dirty} />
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
    const leading = target.text.match(/^\s*/)?.[0] ?? "";
    const trailing = target.text.match(/\s*$/)?.[0] ?? "";
    if (target.replace(leading + replacement.replace(/\r\n?/g, "\n") + trailing)) {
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
