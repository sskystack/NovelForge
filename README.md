<p align="center">
  <img src="docs/assets/hero.svg" alt="NovelForge — Your story. Your call." width="100%" />
</p>

<h3 align="center">A macOS writing workspace for manuscripts, story knowledge, and an author-controlled agent</h3>

<p align="center">
  Keep your chapters and story facts together. Retrieve the details you need, inspect the assistant’s steps, and decide which changes become part of your story.
</p>

<p align="center">
  <b>English</b> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/sskystack/NovelForge/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/sskystack/NovelForge/ci.yml?branch=main&amp;style=for-the-badge&amp;labelColor=171A21&amp;color=5368F4"></a>
  <a href="docs/RELEASE_0.2.1.md"><img alt="Source version 0.2.1" src="https://img.shields.io/badge/version-0.2.1-5368F4?style=for-the-badge&amp;labelColor=171A21"></a>
  <a href="apps/desktop/README.md"><img alt="macOS Apple Silicon" src="https://img.shields.io/badge/macOS-Apple%20Silicon-5368F4?style=for-the-badge&amp;logo=apple&amp;labelColor=171A21"></a>
  <a href="https://github.com/sskystack/NovelForge/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/sskystack/NovelForge?style=for-the-badge&amp;logo=github&amp;color=E3B341&amp;labelColor=171A21"></a>
</p>

<p align="center">
  <a href="#core-features">Features</a> · <a href="#ui-preview">Preview</a> · <a href="#quick-start">Quick start</a> · <a href="#documentation">Documentation</a> · <a href="https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS">Figma</a>
</p>

---

## UI preview

### Start a book with a question

Choose **开新书，先聊灵感** to open the story guide. Pick one of the suggested directions or describe the scene in your own words.

<p align="center">
  <img src="docs/assets/onboarding.webp" alt="New-book story guide showing a question, suggested answers and a field for the author’s own idea" width="100%" />
</p>

### Recall a change from an earlier paragraph

In paragraph two, Xiaoman takes the brass key. With the cursor in paragraph three, **写到这里的记忆** shows who holds the key and cites the paragraph where it changed hands.

<p align="center">
  <img src="docs/assets/paragraph-memory.webp" alt="Paragraph three open in the manuscript, with a confirmed state change attributed to paragraph two" width="100%" />
</p>

### Choose a local Gemma model

In **设置与连接 → 模型服务**, select the local Ollama provider. Choose a Gemma model from the list, then save the settings. This screenshot uses a simulated model list with `gemma3:4b` selected.

<p align="center">
  <img src="docs/assets/settings.webp" alt="Local Ollama provider in model settings with a Gemma model selected for chat" width="100%" />
</p>

<details>
<summary><b>See the workspace in a smaller Mac window</b></summary>

The layout has been checked at widths of 1440, 1100, and 900 pixels. At narrower widths, open the inspector explicitly while the manuscript scrolls independently.

<p align="center">
  <img src="docs/assets/compact.webp" alt="900-pixel Mac-window layout with the story inspector open" width="85%" />
</p>

</details>

The app UI is primarily in Simplified Chinese. The smaller-window example and the version history, knowledge search and agent screenshots below show the earlier sidebar layout. [Figma designs](https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS) · [UI design notes](docs/UI_DESIGN.md)

---

## Why NovelForge

Long-form fiction accumulates more than chapters. Character histories, world rules, unresolved threads, and earlier drafts all shape what can happen next. When those details live across documents and chat windows, keeping them consistent takes work.

- **Story context gets scattered.** Bring manuscripts and searchable reference material into one workspace.
- **Suggestions can conflict with established facts.** Keep retrieved sources and revisions visible so you can check the evidence.
- **An AI edit should be a decision.** Preview generated prose, review tool actions, and keep accepted canon separate from proposals.
- **Revisions need a history.** Save immutable chapter versions and restore an older version without erasing what came after it.

You write the story and approve its facts. The assistant helps retrieve context, inspect details, and prepare suggestions.

---

## Core features

### 1. A writing desk with version history

- **Write in rich text or Markdown.** Navigate projects and chapters, enter focus mode, and save with `⌘S`.
- **Start with an image or a line of dialogue.** The optional story guide asks one question at a time. Carry your notes into the three-step project wizard, or go straight to the wizard if you already have a premise.
- **Bring an existing book to the desk.** Import a TXT or Markdown manuscript to continue it with chapter summaries and story memory, or use it as a reference for a new story. [Manuscript import](#start-from-an-existing-manuscript)
- **Keep every saved revision.** Inspect chapter history; restoring creates a new version. Unsaved-change guards and version checks help prevent accidental overwrites.
- **Revise a passage in place.** Select text in either editor, choose **AI 编辑选中文字**, and describe the change. Compare the suggestion with the original and choose **替换选区** to update the draft. Save to create a version. For a whole-chapter generation preview, **采纳为新版本** creates the version directly.

<p align="center">
  <img src="docs/assets/writing.webp" alt="Writing workspace with chapter navigation, manuscript, and version inspector" width="100%" />
  <br/>
  <sub>Graphite navigation, a white manuscript surface, and a separate story inspector.</sub>
</p>

---

### 2. Searchable story knowledge with RAG

- **See what was true at this paragraph.** Place the cursor in a paragraph and expand **第 N 段 · 写到这里的记忆** below the manuscript. The panel shows earlier chapter excerpts, confirmed changes and their sources, with author plans labeled separately. For example, a discovery recorded in paragraph four can inform a rewrite in paragraph five. Changing the source or the text leading up to it flags the old record for review in the book’s memory files.
- **Record a change as you write.** Save the chapter, open **记下本段发生的变化**, and name what you want to track. Enter the new state yourself or use **从本段提取候选**. The demo copies an excerpt and a connected model can suggest a change. Review it, then choose **确认记入**. Selection edits include memory from before the selection by default. You can turn this off in the edit dialog.
- **Add your reference material.** Ingest text documents and manage indexed source revisions.
- **Find relevant details.** Retrieval searches the text, with optional SQLite FTS5 acceleration. A configured embedding model can add vector matches. The Codex CLI and DeepSeek profiles use text retrieval.
- **Check the source.** Search results expose the passage, source identifier, and revision in a dedicated detail panel.
- **Control the context.** Retrieval respects novel ownership, source visibility, and current chapter versions. Recent-chapter context excludes the current and future chapters.

<p align="center">
  <img src="docs/assets/knowledge.webp" alt="Knowledge search results beside the selected source and revision" width="95%" />
  <br/>
  <sub>Read the retrieved passage and its provenance before relying on it.</sub>
</p>

---

### 3. An inspectable agent, function calling, and MCP

- **Follow the execution.** Persistent tasks record model steps, function calls, observations, and cited sources.
- **Keep tasks bounded.** Runs have round, tool-call, time, and token budgets, with cancellation and visible terminal states.
- **Approve consequential actions.** Write tools require approval bound to the exact arguments. A canon proposal still needs separate author adoption.
- **Connect trusted MCP servers.** The official SDK supports stdio and Streamable HTTP. In **设置与连接 → MCP 工具**, **添加 DeepWiki** adds a disabled preset for public GitHub repositories, with three read/query tools on its allowlist. Enable the connection, opt into MCP for the task, and approve the call before sending the query to DeepWiki.
- **Choose the model that helps write your book.** Start with the built-in demo, use your Codex CLI login, connect to the DeepSeek API, or run Gemma through Ollama on your Mac. A custom OpenAI-compatible endpoint is also available.

<p align="center">
  <img src="docs/assets/agent.webp" alt="Agent history with model steps, tool parameters, results, and a cancelled action" width="95%" />
  <br/>
  <sub>Records show what completed and what was cancelled. Screenshots use synthetic stories and local test providers.</sub>
</p>

NovelForge currently acts as an **MCP client**. An MCP server exposing your library, ACP agent connections, and a community Skill marketplace are not implemented.

---

### 4. Local storage and a self-contained desktop runtime

- **Keep projects on your Mac.** The app bundles its local API and uses SQLite; end users do not need to run Python, a database server, or Docker.
- **Open your local workspace directly.** The Mac app opens without registering or entering a NovelForge password. It brings novels from earlier accounts in the same desktop database into one library. Browser development sessions still use account sign-in.
- **Preserve data across upgrades.** Recognized legacy databases are backed up before versioned migrations. Project archives support engineering backup and import/export.
- **Read or export a book’s memory.** Open **陪我理故事 → 这本书的记忆文件** for five Markdown documents covering the book, characters, chapters, events and open threads, plus a JSONL index of saved paragraphs. The project ZIP includes all six under `memory/`. Choose **作品导出与恢复 → 备份工程 ZIP** in the sidebar to save it.
- **Keep the service local.** The sidecar uses a dynamic loopback port and per-launch authorization, and shuts down with the app.
- **Know where a request goes.** DeepSeek receives the writing context sent in an API request. The Codex CLI launches on your Mac and its model service receives the request. To run inference on your Mac, select a locally installed Gemma model on a local server. MCP tools can also send arguments to their configured servers.

API keys entered in NovelForge and saved MCP credentials are masked in API responses and stored as plaintext in the permission-restricted local database. macOS Keychain storage for those credentials is still planned. Codex manages its own login separately. A configured stdio server runs with your OS privileges; the approval gateway is not an OS sandbox.

---

## Quick start

### Desktop app · macOS Apple Silicon

The current source version is **0.2.1**. To try the story guide and paragraph memory, build from source using the steps below. The **2026-12-02** Apple Silicon development build produced `NovelForge.app` and passed signature and bundled-sidecar checks. The DMG checks in the November verification record apply to that earlier build.

The development bundle uses an ad-hoc signature. Developer ID signing, Apple notarization, and clean-machine distribution validation remain unfinished. **macOS is the only maintained platform**; Intel Macs have not been validated, and historical Android/Windows scaffolds are unsupported.

### Build and run from source

Prerequisites: an Apple Silicon Mac, Xcode Command Line Tools, a Rust toolchain, Python 3.12+, [uv](https://docs.astral.sh/uv/), and Node.js 20.19+ or 22.12+ with npm.

```sh
git clone https://github.com/sskystack/NovelForge.git
cd NovelForge
./scripts/setup.sh
npm ci --prefix apps/desktop
./script/build_and_run.sh
```

The run script builds the frozen API and native app, verifies bundle integrity, and launches with ignored `.local-data/` development storage. To create a standalone DMG:

```sh
npm run tauri:build --prefix apps/desktop -- --bundles dmg
uv run --project apps/api python scripts/verify_macos_bundle.py \
  apps/desktop/src-tauri/target/release/bundle/dmg/NovelForge_0.2.1_aarch64.dmg
```

Installed-app data normally lives in `~/Library/Application Support/dev.novelforge.desktop`. See the [desktop guide](apps/desktop/README.md) for storage, logs, and isolated test instances.

The desktop app writes the six readable memory files under `memory/<author-uuid>/<novel-uuid>/` inside that data directory. Saving the manuscript refreshes the paragraph index, and confirming a change refreshes its Markdown file. Make changes in NovelForge. SQLite holds the source data used to regenerate these copies.

### Connect a writing model

Open **设置与连接 → 模型服务** (Settings → Model service) and select a provider.

| Provider | What to prepare |
| --- | --- |
| 本机 Codex CLI | Install Codex on your Mac and run `codex login` in Terminal. Check the account with `codex login status`. NovelForge reuses that login and starts `codex exec` with `--ignore-user-config`. Keep `default` for the CLI’s built-in model choice or select a model ID. For a custom relay, use the OpenAI-compatible profile. [Codex authentication](https://learn.chatgpt.com/docs/auth) |
| DeepSeek | Get a DeepSeek API key and enter it in the DeepSeek profile. Its official API base is `https://api.deepseek.com`. Choose a model available to your account. [DeepSeek API setup](https://api-docs.deepseek.com/) |
| Local Gemma | Start Ollama on your Mac and download a Gemma model, for example with `ollama pull gemma3:4b`. Keep the preset `http://127.0.0.1:11434/v1` or enter the loopback URL of another local OpenAI-compatible server. Choose the installed model tag. [Ollama’s OpenAI-compatible API](https://docs.ollama.com/openai) · [Gemma model tags](https://ollama.com/library/gemma3) |
| Custom OpenAI-compatible service | Enter the service’s base URL, credentials if required, and its chat model ID. |

Choose **读取模型列表** to fetch the available IDs, or type one directly in **对话模型**. Selecting Codex or Ollama also fetches the list automatically. **测试当前连接** sends a short test prompt using the settings on screen. Choose **保存模型设置** to use this provider for your next writing request. Each local author’s saved provider settings are kept separately, so switching back restores that provider’s model and configuration.

### Your first story

1. Open the Mac app to enter your local workspace. Choose **开新书，先聊灵感** in the sidebar to start without a title. Pick a direction, answer in your own words, or skip a question. If a suggestion feels wrong, say why and choose **请 AI 换个角度问** to record your answer and explore the same topic from another angle. Choose **带着这些想法去建书**, review the premise and optional first chapter, then create the project to save its notes.
2. To resume an existing book, open **陪我理故事**. Choose a topic such as **接下来的发展** (what happens next). To include the selected chapter’s ending in follow-ups, check **追问时参考当前章末尾**. Revisit an answer under **我的思路笔记**. Changing an earlier answer flags later notes for review.
3. The default demo uses built-in questions without a model key. Connect a writing model under **设置与连接** for personalized follow-ups. Recording an answer and continuing, or choosing **请 AI 换个角度问**, can then send your premise, relevant notes and current input to that provider. Opting into chapter context also includes the chapter ending and its memory.
4. Write and save a chapter in **书稿**. Use paragraph memory to track changes, **知识与设定** to add reference text, and **创作助手** to inspect sources and approve proposed actions.

### Resume, review and deliver your work

- Reopen the workspace to return to the last available book and chapter. If a local draft conflicts with a saved version, compare the two, continue in the draft’s original format or merge them in Markdown. Choose **保存** to create a version.
- In **本章计划**, compare or combine directions and confirm your scene plan. Save the chapter, choose **开始审稿与定稿**, and resolve any pending analysis proposals. In **定稿前核对**, load the confirmed end-of-chapter memory, optionally record a change against its source paragraph, tick the review checkbox and choose **确认定稿**. Use **重开修改** to return it to draft status. For batch edits, add non-overlapping selections to **统一审阅批注**, enter an instruction for each, and apply the suggestions you accept.
- Use **作品导出与恢复** in the sidebar to export saved chapters as TXT or Markdown, or download a project ZIP. Restore a NovelForge ZIP (up to 25 MiB) as a separate project using **从工程 ZIP 恢复副本**.
- Open **陪我理故事 → 这本书的记忆文件 → 待核记忆** and choose **定位到当前正文**. The editor opens the source chapter and selects the paragraph when its text matches the displayed excerpt. If the entry has no current paragraph, **打开来源章节** opens the chapter for inspection. Return to the entry to confirm it against a current source or discard it.

Under **设置与连接 → 模型服务 → 按写作阶段选择模型**, assign separate model IDs from the same provider for planning, drafting, reviewing, editing, and manuscript analysis. Test each assignment individually. Empty fields use the provider’s default chat model.

### Start from an existing manuscript

1. Open **导入书稿 / 参考书构思** in the sidebar. Enter the title, then paste text, select a UTF-8 TXT or Markdown file, or open an EPUB (up to 32 MiB). The manuscript text limit is 2,000,000 characters. EPUB text is extracted locally in reading order, with images and scripts omitted.
2. Preview the chapter split and adjust titles or boundaries. You can import the original text without configuring a model.
3. Choose **分析书稿** for optional AI analysis. The selected model receives the text in batches, in reading order. Before creating the project, you can edit or remove proposed character states and unresolved threads. Reference-book ideation requires a model.

**Continue an import later.** While the app stays open, close the import dialog to keep the analysis running. The sidebar’s **任务中心** shows the book title and batch progress. **暂停分析** stops further batches, though an in-flight request may still finish. Once you quit and reopen the app, choose **任务中心 → 打开导入任务** and resume analysis or review the saved result.

Each local author can keep one import task on this device. Starting analysis saves the manuscript and chapter boundaries in IndexedDB. Closing the dialog from the chapter preview or review also saves that stage. Creating the book clears the task, and **移除导入任务** removes its local manuscript and preview from the task center. If local task storage is unavailable, the app can keep the task only for the current session.

| What you want to do | What the new book contains |
| --- | --- |
| **续写已有书稿** (continue your manuscript) | After checking the chapter split, choose **直接导入原稿** to import the text and open a blank continuation chapter without a model. To include reviewed summaries, character states and unresolved threads, run the analysis first and choose **导入并创建续写**. |
| **参考书稿构思新作** (use a book as a reference) | The model proposes two or three new story directions. Pick one and choose **创建原创作品**. The new book has the selected title, premise and setting, and opens with a blank first chapter. |

---

## Verification and current limits

The 2026-12-03 writing workflow update passed 132 backend tests, 57 frontend tests, and the production build. The Apple Silicon DMG passed bundled component and ad-hoc signature checks. The GitHub release workflow uploads the installer and its SHA-256 checksum after packaging and sidecar smoke tests pass for a version tag.

The **2026-12-02** development build passed **123 backend and 49 frontend tests**. The following checks used the browser, the packaged app’s sidecar, or protocol test fixtures as indicated.

| Check | What was verified |
| --- | --- |
| Browser UI | Started a book through the guide, reopened its saved notes, moved between paragraphs in both the rich-text and Markdown editors to verify which changes were visible, and opened the six-file memory list. |
| Apple Silicon app bundle | Verified the ad-hoc signature and started the bundled sidecar. Against a local OpenAI-compatible test service, the sidecar requested a personalized follow-up. It also wrote six files on book creation, refreshed the index after a chapter save, recorded an author-confirmed change, respected the current paragraph boundary and exported the memory files in the project ZIP. |
| Codex CLI | The bundled sidecar discovered four models through the CLI signed in on the test Mac and received a model response after selecting `gpt-5.6-sol`. The available IDs depend on the installation and account. |
| Local Gemma and DeepSeek profiles | A loopback test server verified model discovery, the ID sent in the chat request, and restoration of saved settings for the Gemma profile. DeepSeek protocol tests used a synthetic key. Live Gemma inference and a paid DeepSeek account were outside these checks. |
| Source API | Checked built-in questions, persisted notes, stale-source handling after a revision, and selection-edit previews that preserve the saved chapter version. |

The checks below cover the earlier **2026-11-20** build of 0.2.1.

| Check | Result |
| --- | --- |
| API / frontend tests | 118 / 48 passed |
| Deterministic retrieval regressions | 6/6 passed |
| Frozen-sidecar workflows | 16 passed, including actual MCP SDK discovery and calls |
| Native installed app | Login, saved versions, retrieval, agent execution, and settings checked |
| Packaging | Apple Silicon DMG, icon resources, and deep strict signatures checked |

Workflow tests use synthetic manuscripts, deterministic mocks, and local protocol fixtures. The live Codex request checked connectivity. Commercial-model writing quality, large-corpus ANN retrieval, reranking, and semantic-quality evaluation remain open. Interrupted ambiguous tool effects are not automatically replayed. Project archives are backups, not sanitized EPUB/PDF publication exports. Cloud sync and hosted SaaS are outside the current release scope.

See [0.2.1 release notes](docs/RELEASE_0.2.1.md) and the [Agent/RAG/MCP gap analysis](docs/AGENT_GAP_ANALYSIS.md) for evidence and limitations.

## Documentation

| Topic | Documents |
| --- | --- |
| Product and design | [Requirements](docs/PRD.md) · [UI design](docs/UI_DESIGN.md) · [Figma](https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS) |
| Architecture and data | [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) |
| Agent and knowledge | [Specification](docs/AGENT_SPEC.md) · [Implementation and gaps](docs/AGENT_GAP_ANALYSIS.md) |
| Development and packaging | [Development](docs/DEVELOPMENT.md) · [Desktop](apps/desktop/README.md) · [Icon packaging](docs/MACOS_ICON_PACKAGING.md) |
| Research and planning | [Open-source adoption](docs/OPEN_SOURCE_ADOPTION.md) · [Roadmap](docs/ROADMAP.md) |

Older planning documents retain historical proposals. The macOS-only policy and runtime invariants in [AGENTS.md](AGENTS.md) govern current development.

## Contributing and acknowledgements

Use [Issues](https://github.com/sskystack/NovelForge/issues) for reproducible bugs and focused feature proposals. Read [AGENTS.md](AGENTS.md) before contributing, keep real manuscripts and secrets out of reports, and include checks relevant to your change.

The README’s presentation is inspired by [Agentero](https://github.com/poco-ai/Agentero). Screenshots and branding are NovelForge’s own. Writing-workflow research and attributions are recorded in [Open-source adoption](docs/OPEN_SOURCE_ADOPTION.md).

If NovelForge helps your writing, a [GitHub star](https://github.com/sskystack/NovelForge/stargazers) helps others find it.

## License status

Apache-2.0 is the intended license, but **no LICENSE file has been added yet**. This README does not grant that license; verify the repository’s license status before redistributing or reusing its code.
