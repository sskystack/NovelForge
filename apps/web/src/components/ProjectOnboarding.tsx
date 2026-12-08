import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Check, ChevronDown, ChevronLeft, LoaderCircle, X } from "lucide-react";
import { api, csrfHeaders } from "../api";

import { StoryGuidePanel, type Guide } from "./StoryGuide";

import "./entry-dialogs.css";

type Novel = { id: string; title: string; premise: string; status: string };
type Chapter = {
  id: string;
  title: string;
  chapter_number: number | null;
  current_version: number;
  status: string;
  summary: string;
};
type Props = {
  open: boolean;
  startInGuide?: boolean;
  initialTitle?: string;
  onClose: () => void;
  onCreated: (novel: Novel, chapter?: Chapter) => void;
};

export function ProjectOnboarding({ open, ...props }: Props) {
  return open ? <OnboardingForm {...props} /> : null;
}

function OnboardingForm({ onClose, onCreated, startInGuide = false, initialTitle = "" }: Omit<Props, "open">) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const guideHeading = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const savedNovel = useRef<Novel | null>(null);
  const callbacks = useRef({ onClose, onCreated });
  callbacks.current = { onClose, onCreated };
  const [guiding, setGuiding] = useState(startInGuide);
  const [guide, setGuide] = useState<Guide>({ revision: 0, notes: [] });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [title, setTitle] = useState(initialTitle);
  const [premise, setPremise] = useState("");
  const [genre, setGenre] = useState("");
  const [language, setLanguage] = useState("zh-CN");
  const [customLanguage, setCustomLanguage] = useState("");
  const [createChapter, setCreateChapter] = useState(true);
  const [chapterTitle, setChapterTitle] = useState("第一章");
  const [chapterGoal, setChapterGoal] = useState("");
  const [busy, setBusy] = useState(false);
  const [projectSaved, setProjectSaved] = useState(false);
  const [error, setError] = useState("");

  const finish = (novel?: Novel, chapter?: Chapter) => {
    if (novel) callbacks.current.onCreated(novel, chapter);
    callbacks.current.onClose();
  };

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;

    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current) {
          if (savedNovel.current)
            callbacks.current.onCreated(savedNovel.current);
          callbacks.current.onClose();
        }
      }
      if (event.key !== "Tab" || !dialog.current) return;
      const elements = [...dialog.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
      )].filter(element => element.checkVisibility?.() ?? true);
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      const focusOutside = !dialog.current.contains(active) || active === dialog.current;
      if (
        event.shiftKey &&
        (active === first || focusOutside)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === last || focusOutside)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    if (guiding) guideHeading.current?.focus();
    else titleField.current?.focus();
  }, [guiding]);

  // The API has separate project/chapter transactions. Retain the first response
  // so retrying a chapter failure never submits a second project creation.
  const create = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    let novel = savedNovel.current;
    let chapter: Chapter | undefined;
    try {
      if (!novel) {
        const genres = [
          ...new Set(
            genre
              .split(/[,，]/)
              .map((value) => value.trim())
              .filter(Boolean),
          ),
        ];
        if (!title.trim())
          throw new Error("请先填写作品名称。");
        if (genres.length > 30) throw new Error("最多填写 30 个题材。");
        const writingLanguage = language === "other" ? customLanguage.trim() : language;
        if (writingLanguage.length < 2)
          throw new Error("请输入写作语言代码，例如 fr 或 es。");
        const { data } = await api<Novel>("/novels", {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({
            ...(guide.notes.length ? { story_guide: guide } : {}),
            title: title.trim(),
            premise: premise.trim(),
            genre: genres,
            language: writingLanguage,
            writing_preferences:
              createChapter && chapterGoal.trim()
                ? { first_chapter_goal: chapterGoal.trim() }
                : {},
          }),
        });
        novel = data;
        savedNovel.current = data;
        setProjectSaved(true);
      }
      if (createChapter) {
        const { data } = await api<Chapter>(`/novels/${novel.id}/chapters`, {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({
            title: chapterTitle.trim() || "第一章",
            chapter_number: 1,
            status: "draft",
          }),
        });
        chapter = data;
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "创建失败，输入内容已保留。",
      );
      busyRef.current = false;
      setBusy(false);
      return;
    }
    busyRef.current = false;
    setBusy(false);
    finish(novel, chapter);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void create();
  };

  return (
    <div className="modal-backdrop">
      <div
        className={`settings-dialog onboarding-dialog entry-dialog ${guiding ? "onboarding-guide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby={guiding ? undefined : "onboarding-description"}
        tabIndex={-1}
        ref={dialog}
      >
        <header className="dialog-header">
          <h1 id="onboarding-title" ref={guideHeading} tabIndex={-1}>
            {guiding ? "构思新书" : "新建作品"}
          </h1>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭新建作品"
            disabled={busy}
            onClick={() => finish(savedNovel.current || undefined)}
          >
            <X size={19} />
          </button>
        </header>
        {guiding ? (
          <div className="dialog-content">
            <button className="text-button entry-back" type="button" onClick={() => setGuiding(false)}>
              <ChevronLeft size={16} aria-hidden="true" /> 直接建书
            </button>
            <StoryGuidePanel guide={guide} premise={premise} save={async notes => {
              const next = { revision: 0, notes };
              setGuide(next);
              return next;
            }} finish={saved => {
              setGuide(saved);
              if (!title.trim()) setTitle("未命名故事");
              if (!premise.trim()) setPremise(saved.notes.find(n => n.topic === "seed")?.answer ?? "");
              if (!chapterGoal.trim()) setChapterGoal(saved.notes.find(n => n.topic === "opening")?.answer ?? "");
              setGuiding(false);
            }} />
          </div>
        ) : (
          <form className="onboarding-form" onSubmit={submit} aria-busy={busy}>
            <div className="dialog-content settings-form">
              <p id="onboarding-description" className="field-hint">
                {projectSaved ? "作品已创建。你可以重试创建第一章。" : createChapter ? "给书起个名字，就可以写第一章。" : "先建立作品，稍后添加章节。"}
              </p>
              <label>
                书名
                <input
                  ref={titleField}
                  autoComplete="off"
                  required
                  maxLength={200}
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  disabled={busy || projectSaved}
                  placeholder="例如《雾港来信》"
                />
              </label>
              {guide.notes.length > 0 && (
                <p className="field-hint">已带入 {guide.notes.length} 条构思笔记。</p>
              )}
              {!projectSaved && (
                <div className="entry-options">
                  <button
                    type="button"
                    className="entry-options-toggle"
                    aria-expanded={detailsOpen}
                    aria-controls="onboarding-options"
                    onClick={() => setDetailsOpen(current => !current)}
                    disabled={busy}
                  >
                    <ChevronDown size={16} aria-hidden="true" /> 更多作品设置
                  </button>
                  {detailsOpen && (
                    <fieldset id="onboarding-options" className="entry-options-fields settings-form" disabled={busy}>
                      <label>
                        故事构思 <span className="muted">可选</span>
                        <textarea
                          rows={3}
                          maxLength={20000}
                          value={premise}
                          onChange={event => setPremise(event.target.value)}
                          placeholder="谁想达成什么？又有什么阻碍？"
                        />
                      </label>
                      <div className="form-columns">
                        <label>
                          题材 <span className="muted">可选，用逗号分隔</span>
                          <input
                            value={genre}
                            onChange={event => setGenre(event.target.value)}
                            placeholder="奇幻，悬疑"
                          />
                        </label>
                        <label>
                          写作语言
                          <select value={language} onChange={event => setLanguage(event.target.value)}>
                            <option value="zh-CN">简体中文</option>
                            <option value="zh-TW">繁體中文</option>
                            <option value="en">English</option>
                            <option value="ja">日本語</option>
                            <option value="ko">한국어</option>
                            <option value="other">其他</option>
                          </select>
                        </label>
                      </div>
                      {language === "other" && (
                        <label>
                          其他语言代码
                          <input value={customLanguage} maxLength={32} onChange={event => setCustomLanguage(event.target.value)} placeholder="例如 fr 或 es" />
                        </label>
                      )}
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={createChapter}
                          onChange={event => setCreateChapter(event.target.checked)}
                        />
                        同时创建第一章
                      </label>
                      {createChapter && (
                        <>
                          <label>
                            第一章标题
                            <input
                              maxLength={200}
                              value={chapterTitle}
                              onChange={event => setChapterTitle(event.target.value)}
                            />
                          </label>
                          <label>
                            首章目标 <span className="muted">可选</span>
                            <textarea
                              rows={2}
                              maxLength={20000}
                              value={chapterGoal}
                              onChange={event => setChapterGoal(event.target.value)}
                              placeholder="例如：让守塔人发现第一封信。"
                            />
                          </label>
                        </>
                      )}
                    </fieldset>
                  )}
                </div>
              )}
              {projectSaved && error && (
                <p className="success-notice" role="status">
                  <Check size={16} /> 作品已保存，但首章创建失败。可以重试或先进入作品。
                </p>
              )}
              {error && <p className="inline-error" role="alert">{error}</p>}
            </div>
            <footer className="entry-actions">
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => finish(savedNovel.current || undefined)}
              >
                {projectSaved ? "先进入作品" : "取消"}
              </button>
              <button className="primary" type="submit" disabled={busy || !title.trim()}>
                {busy ? (
                  <>
                    <LoaderCircle size={15} className="spin" aria-hidden="true" />
                    {projectSaved ? "正在创建第一章…" : "正在创建作品…"}
                  </>
                ) : projectSaved ? "重试创建第一章" : createChapter ? (
                  <>开始写作 <ArrowRight size={16} aria-hidden="true" /></>
                ) : "创建作品"}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
}
