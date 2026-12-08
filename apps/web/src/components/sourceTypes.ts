const sourceTypes: Record<string, string> = {
  chapter_version: "章节原文",
  story_event: "故事事件",
  manual: "手动资料",
};

export const sourceTypeLabel = (type?: string) =>
  (type && (sourceTypes[type] || type.replaceAll("_", " "))) || "故事资料";
