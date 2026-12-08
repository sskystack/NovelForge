import { useState } from "react";
import { Archive, MoreHorizontal } from "lucide-react";
import { api, csrfHeaders, download } from "../api";
import { serializeMarkdown } from "../markdown";

type Novel = { id: string; title: string; status: string; premise: string };
type Format = "zip" | "md" | "txt";
type Manuscript = {
  title: string;
  chapters: {
    title: string;
    markdown: string | null;
    tiptap_json: Record<string, unknown> | null;
    plain_text: string;
  }[];
};

async function manuscriptFile(novelId: string, format: "md" | "txt") {
  const { data } = await api<Manuscript>(`/novels/${novelId}/manuscript`);
  const markdown = format === "md";
  const sections = [markdown ? `# ${data.title}` : data.title];
  for (const chapter of data.chapters) {
    sections.push(markdown ? `## ${chapter.title}` : chapter.title);
    const body = markdown
      ? chapter.markdown ?? (chapter.tiptap_json && serializeMarkdown(chapter.tiptap_json))
      : chapter.plain_text;
    if (body) sections.push(body);
  }
  return new Blob([sections.join("\n\n"), "\n"], {
    type: markdown ? "text/markdown;charset=UTF-8" : "text/plain;charset=UTF-8",
  });
}

export function ProjectArchive({
  novel,
  onRestored,
}: {
  novel: Pick<Novel, "id" | "title"> | null;
  onRestored: (novel: Novel) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function exportBook(format: Format) {
    if (!novel || busy) return;
    setBusy(true);
    setStatus("");
    try {
      const blob = format === "zip"
        ? await download(`/novels/${novel.id}/export`)
        : await manuscriptFile(novel.id, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${novel.title.replace(/[\\/:*?"<>|]/g, "_")}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setStatus("已请求保存导出文件。");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "导出失败。");
    } finally {
      setBusy(false);
    }
  }

  async function restore(file: File) {
    setBusy(true);
    setStatus("");
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("工程 ZIP 不能超过 25 MiB。");
      const result = await api<Novel>("/novels/import", {
        method: "POST",
        headers: { ...csrfHeaders(), "Content-Type": "application/zip" },
        body: file,
      });
      setStatus("已恢复为一份独立作品。");
      onRestored(result.data);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "恢复失败。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="workspace-menu project-archive">
      {novel ? (
        <summary className="icon-button" aria-label="作品菜单"><MoreHorizontal size={18} /></summary>
      ) : (
        <summary className="subtle-button"><Archive size={15} /> 恢复工程备份</summary>
      )}
      <div className="workspace-popover">
        {novel && <>
          <button type="button" disabled={busy} onClick={() => void exportBook("md")}>导出整书 Markdown</button>
          <button type="button" disabled={busy} onClick={() => void exportBook("txt")}>导出整书 TXT</button>
          <button type="button" disabled={busy} onClick={() => void exportBook("zip")}>备份工程 ZIP</button>
        </>}
        <label>
          从工程 ZIP 恢复副本
          <input type="file" accept=".zip,application/zip" disabled={busy} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void restore(file);
          }} />
        </label>
        {(busy || status) && <p role="status">{busy ? "正在处理…" : status}</p>}
      </div>
    </details>
  );
}
