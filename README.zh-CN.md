<p align="center">
  <img src="docs/assets/hero.svg" alt="NovelForge — 你的故事，由你决定" width="100%" />
</p>

<h3 align="center">把书稿、故事资料和可审核的 Agent 放在一起的 macOS 创作工作台</h3>

<p align="center">
  在同一个空间写章节、查设定、核对助手的执行过程。哪些建议进入正文，哪些事实成为正式设定，始终由你决定。
</p>

<p align="center">
  <a href="README.md">English</a> | <b>简体中文</b>
</p>

<p align="center">
  <a href="https://github.com/sskystack/NovelForge/actions/workflows/ci.yml"><img alt="CI 状态" src="https://img.shields.io/github/actions/workflow/status/sskystack/NovelForge/ci.yml?branch=main&amp;style=for-the-badge&amp;labelColor=171A21&amp;color=5368F4"></a>
  <a href="docs/RELEASE_0.2.1.md"><img alt="源码版本 0.2.1" src="https://img.shields.io/badge/version-0.2.1-5368F4?style=for-the-badge&amp;labelColor=171A21"></a>
  <a href="apps/desktop/README.md"><img alt="macOS Apple Silicon" src="https://img.shields.io/badge/macOS-Apple%20Silicon-5368F4?style=for-the-badge&amp;logo=apple&amp;labelColor=171A21"></a>
  <a href="https://github.com/sskystack/NovelForge/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/sskystack/NovelForge?style=for-the-badge&amp;logo=github&amp;color=E3B341&amp;labelColor=171A21"></a>
</p>

<p align="center">
  <a href="#核心功能">核心功能</a> · <a href="#界面预览">界面预览</a> · <a href="#快速开始">快速开始</a> · <a href="#项目文档">项目文档</a> · <a href="https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS">Figma 设计稿</a>
</p>

---

## 界面预览

### 从一个问题开始构思新书

点「开新书，先聊灵感」进入「陪我理故事」。可以选一个想继续聊的方向，也可以用自己的话写下脑海里的画面。

<p align="center">
  <img src="docs/assets/onboarding.webp" alt="新书的「陪我理故事」界面，显示一个问题、备选回答和自由输入框" width="100%" />
</p>

### 在第三段回看第二段发生的变化

第二段里，小满拿走了铜钥匙。光标移到第三段时，正文下方的「写到这里的记忆」会显示钥匙在小满手里，并标出这条状态来自第二段。

<p align="center">
  <img src="docs/assets/paragraph-memory.webp" alt="书稿第三段及其下方的记忆面板，一条已确认状态标明来自第二段" width="100%" />
</p>

### 选择本机 Gemma 模型

打开「设置与连接 → 模型服务」，选用本地 Ollama 服务，从列表选择 Gemma 对话模型，再保存设置。截图使用模拟的模型列表，选中的是 `gemma3:4b`。

<p align="center">
  <img src="docs/assets/settings.webp" alt="模型设置中的本地 Ollama 服务与选中的 Gemma 对话模型" width="100%" />
</p>

<details>
<summary><b>查看较窄 Mac 窗口中的工作台</b></summary>

已检查 1440、1100 和 900 像素宽度。较窄窗口中可按需打开检查器，正文区域独立滚动。

<p align="center">
  <img src="docs/assets/compact.webp" alt="900 像素 Mac 窗口中的故事检查器" width="85%" />
</p>

</details>

应用界面目前以简体中文为主。小窗口示例及下方的版本历史、知识检索和创作助手截图保留了早期侧栏布局。[Figma 设计稿](https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS) · [UI 设计说明](docs/UI_DESIGN.md)

---

## 为什么做 NovelForge

写长篇小说，积累的不只是章节。人物经历、世界规则、尚未回收的线索和旧稿，都影响着下一幕能发生什么。这些资料散落在文档和聊天窗口里，保持一致就变成了额外工作。

- **上下文散落各处。** 把书稿与可检索的参考资料放到同一工作台。
- **AI 建议可能违背已有设定。** 展示检索来源和修订版本，让作者有据可查。
- **改稿应该是作者的决定。** 生成先预览，工具操作先审核，提案与正式设定分开。
- **修改需要留下来路。** 保存不可变章节版本，恢复旧稿也不抹去后续历史。

你负责创作和判断故事事实，助手负责检索上下文、核对细节和准备建议。

---

## 核心功能

### 1. 带版本历史的写作工作台

- **富文本与 Markdown 写作。** 管理作品和章节，进入专注模式，用 `⌘S` 保存。
- **从一个画面或一句对白开书。**「陪我理故事」每次只问一个问题。可以带着思路笔记进入三步建书向导，已有构思也可以直接填写作品信息。
- **带着现有书稿开工。** 导入 TXT 或 Markdown，把原文、章节摘要和故事记忆带进续写，也可以从参考书稿中构思一部新作。[书稿导入步骤](#从已有书稿开始)
- **保留每次保存的版本。** 查看章节历史；恢复会创建新版本。未保存导航保护和版本校验帮助避免意外覆盖。
- **只改选中的文字。** 在富文本或 Markdown 正文中划选文字，点「AI 编辑选中文字」，写下修改要求，对照原文与建议后点「替换选区」。替换先进入草稿，保存时才创建版本。整章「生成预览」则在点「采纳为新版本」时直接创建版本。

<p align="center">
  <img src="docs/assets/writing.webp" alt="NovelForge 写作工作台：章节导航、书稿和版本检查器" width="100%" />
  <br/>
  <sub>石墨色导航、白色正文页，以及独立的故事检查器。</sub>
</p>

---

### 2. 有来源可查的故事知识库与 RAG

- **查看写到这一段时已经发生了什么。** 把光标放进某段，在正文下方展开「第 N 段 · 写到这里的记忆」，可查看前章结尾、此前已确认的变化与来源段落，作者构思单独列出。例如，主角在第 4 段才知道的秘密，改写第 5 段时就可以引用。改动来源段落或其前文后，受影响的旧记录会在全书记忆文件中标为待核对。
- **记下本段发生的变化。** 保存正文后展开「记下本段发生的变化」，填写追踪对象及新状态，也可以点「从本段提取候选」。演示模式摘录原文，连接模型后可以生成候选。核对后点「确认记入」。划词修改默认参考选区之前的记忆，可在编辑对话框中关闭。
- **整理自己的参考资料。** 导入文本资料，管理已索引来源和修订版本。
- **检索相关故事细节。** 可按文本检索并使用 SQLite FTS5 加速，配置嵌入模型后还可检索语义相近的段落。Codex CLI 和 DeepSeek 配置使用文本检索。
- **查看命中依据。** 在来源详情中核对段落、来源标识和修订版本。
- **控制进入上下文的内容。** 检索遵守小说归属、资料可见性与当前章节版本；近期章节上下文排除当前章和未来章节。

<p align="center">
  <img src="docs/assets/knowledge.webp" alt="故事知识检索结果及所选来源的内容与修订详情" width="95%" />
  <br/>
  <sub>先读命中的原文与出处，再判断它能支持什么建议。</sub>
</p>

---

### 3. 可查看过程的 Agent、Function Calling 与 MCP

- **查看助手的执行过程。** 持久化任务记录模型步骤、函数调用、工具观察结果和引用来源。
- **给任务设定边界。** 限制轮数、工具调用次数、时间和 token 预算，支持取消与明确的结束状态。
- **审核会产生改动的操作。** 写工具审批绑定确切参数；正式设定提案仍需作者单独采纳。
- **连接可信的 MCP 服务。** 使用官方 SDK，支持 stdio 与 Streamable HTTP。在「设置与连接 → MCP 工具」点「添加 DeepWiki」，可添加查询公开 GitHub 仓库资料的预设，初始禁用，白名单包含三项读取或提问工具。启用连接、允许本次任务使用 MCP 并批准调用后，查询才会发给 DeepWiki。
- **选择写作模型。** 可以先用内置演示，再按需复用本机 Codex CLI 的登录、连接 DeepSeek 官方 API，或用 Ollama 在 Mac 上运行 Gemma。也支持自定义 OpenAI 兼容服务。

<p align="center">
  <img src="docs/assets/agent.webp" alt="Agent 任务历史、模型步骤、工具参数、结果及已取消操作" width="95%" />
  <br/>
  <sub>记录区分已完成与已取消的操作。截图使用虚构故事和本地测试模型。</sub>
</p>

NovelForge 当前是 **MCP 客户端**。向外提供小说资料的 MCP 服务端、ACP Agent 连接、社区 Skill 市场尚未实现。

---

### 4. 本地存储与完整桌面运行链路

- **项目保存在 Mac 上。** 桌面应用自带本地 API，使用 SQLite；普通用户无需单独运行 Python、数据库服务或 Docker。
- **直接打开本地工作台。** Mac 应用无需注册或输入 NovelForge 密码。同一桌面数据库中原来分属不同账户的作品会汇集到一个书库。浏览器开发环境仍使用账户登录。
- **升级时保留资料。** 对已识别的旧数据库先备份再执行版本迁移；工程归档支持备份及导入导出。
- **查看或导出一本书的记忆。** 打开「陪我理故事 → 这本书的记忆文件」，可查看全书状态、人物状态、章节状态、事件时间线、伏笔与待解问题五份 Markdown 文档，以及已保存正文的 JSONL 段落索引。在侧栏点「作品导出与恢复 → 备份工程 ZIP」即可导出。六份文件都在 ZIP 的 `memory/` 目录。
- **服务只在本机运行。** sidecar 使用动态 loopback 端口和每次启动的请求凭证，随应用退出。
- **了解一次请求会把书稿发到哪里。** 使用 DeepSeek 时，选入的写作上下文会发给 DeepSeek。Codex CLI 在本机启动，由它连接的模型服务处理请求。如需在 Mac 上推理，可使用本机服务中已安装的 Gemma 模型。MCP 工具也可能将参数发送给对应服务。

在 NovelForge 中填写的 API 密钥和保存的 MCP 凭据会在 API 响应中隐藏，并以明文保存在权限受限的本地数据库中。这些凭据尚未接入系统钥匙串。Codex 的登录凭据由 CLI 单独管理。配置的 stdio 服务以你的系统权限执行；工具审批网关不提供操作系统沙箱隔离。

---

## 快速开始

### 桌面版 · macOS Apple Silicon

当前源码版本为 **0.2.1**。要体验「陪我理故事」和逐段记忆，可按下方步骤从源码构建。**2026-12-02** 的 Apple Silicon 开发构建已生成 `NovelForge.app`，签名与包内 sidecar 检查均已通过。下方 11 月验证记录中的 DMG 对应当时的构建。

本次开发构建使用 ad-hoc 临时签名，Developer ID 签名、Apple 公证和干净机器分发验证尚未完成。**仅维护 macOS**；Intel Mac 尚未验证，历史 Android/Windows 脚手架不再提供支持。

### 从源码构建并运行

准备一台 Apple Silicon Mac，并安装 Xcode Command Line Tools、Rust 工具链、Python 3.12+、[uv](https://docs.astral.sh/uv/)，以及带 npm 的 Node.js 20.19+ 或 22.12+。

```sh
git clone https://github.com/sskystack/NovelForge.git
cd NovelForge
./scripts/setup.sh
npm ci --prefix apps/desktop
./script/build_and_run.sh
```

运行脚本会构建冻结 API 和原生应用、验证包完整性，再使用被 Git 忽略的 `.local-data/` 开发资料启动。需要独立 DMG 时执行：

```sh
npm run tauri:build --prefix apps/desktop -- --bundles dmg
uv run --project apps/api python scripts/verify_macos_bundle.py \
  apps/desktop/src-tauri/target/release/bundle/dmg/NovelForge_0.2.1_aarch64.dmg
```

正常安装的应用将数据保存在 `~/Library/Application Support/dev.novelforge.desktop`。存储位置、日志和隔离测试实例说明见 [桌面开发指南](apps/desktop/README.md)。

桌面应用会在数据目录的 `memory/<作者 UUID>/<作品 UUID>/` 下写出六份可读文件。保存正文会刷新段落索引，确认状态变化会刷新对应的 Markdown 文件。请在 NovelForge 内修改内容，应用会根据 SQLite 中保存的数据重新生成这些副本。

### 连接写作模型

打开「设置与连接 → 模型服务」，选择服务提供方。

| 提供方 | 接入准备 |
| --- | --- |
| 本机 Codex CLI | 在 Mac 上安装 Codex，打开终端运行 `codex login`，可用 `codex login status` 检查登录状态。NovelForge 沿用 CLI 已有登录，使用 `--ignore-user-config` 启动 `codex exec`。保留 `default` 即采用 CLI 内置默认选型，也可以指定模型 ID。自定义中转请选「OpenAI 兼容服务 / 中转站」。[Codex 登录说明](https://learn.chatgpt.com/docs/auth) |
| DeepSeek | 获取 DeepSeek API 密钥，填入 DeepSeek 配置。官方 API 基址为 `https://api.deepseek.com`，选择你的账户可用的模型。[DeepSeek 官方接入文档](https://api-docs.deepseek.com/zh-cn/) |
| 本地 Gemma | 在 Mac 上启动 Ollama，下载 Gemma 模型，例如运行 `ollama pull gemma3:4b`。保留预填地址 `http://127.0.0.1:11434/v1`，或填写其他本机 OpenAI 兼容服务的回环地址，然后选择已安装的模型标签。[Ollama 兼容接口](https://docs.ollama.com/openai) · [Gemma 模型标签](https://ollama.com/library/gemma3) |
| 自定义 OpenAI 兼容服务 | 填写服务基址、服务要求的凭据，以及对话模型 ID。 |

点「读取模型列表」可获取可选 ID，也可在「对话模型」中手动填写。选择 Codex 或 Ollama 时会自动读取一次列表。「测试当前连接」会按当前表单发送一条简短测试请求。点「保存模型设置」后，下次写作请求才使用这个提供方。每个本地作者的各个提供方单独保存配置，切回时会恢复该提供方上次保存的模型与设置。

### 开始第一个故事

1. 打开 Mac 应用即可进入本地工作台。侧栏点「开新书，先聊灵感」，还没想好书名也能开始。每次可以选一个方向、用自己的话回答，或先留白。如果不喜欢某个走向，写下原因并点「请 AI 换个角度问」，就能记下这条想法，换个角度接着聊同一话题。点「带着这些想法去建书」，核对构思、按需添加首章，创建后笔记随作品保存。
2. 给已有作品接着理思路，在侧栏打开「陪我理故事」，选择「接下来的发展」等话题。想从当前章节结尾往下聊，可以勾选「追问时参考当前章末尾」。在「我的思路笔记」里可回看并修改答案，改动较早的回答后，后续笔记会标为「待核对」。
3. 默认演示模式使用内置问题，无需模型密钥。在「设置与连接」中连接写作模型后，点「记下，接着聊」或「请 AI 换个角度问」可获得个性化追问。模型会收到构思、相关笔记及本次输入。勾选参考章末时，还会收到章末片段和该处的记忆。
4. 在「书稿」写下并保存章节，用逐段记忆追踪变化，在「知识与设定」添加参考文本，也可以到「创作助手」核对来源并审批操作。

### 接着写、审稿与交付

- 重新打开工作台时，会回到上次仍可访问的作品与章节。若本机草稿与已保存版本冲突，可先对照两份内容，再沿用草稿原格式或用 Markdown 手动合并。点「保存」才会形成新版本。
- 在「本章计划」比较或合并写作方向，确认场景计划。保存正文，点「开始审稿与定稿」，处理尚待审核的分析提案。在「定稿前核对」中查看章末已确认记忆，可按来源段落补记变化，再勾选核对项并点「确认定稿」。之后可用「重开修改」回到草稿状态。需一次修改多处时，把互不重叠的选区加入「统一审阅批注」，分别填写要求，勾选建议后一起应用。
- 在侧栏「作品导出与恢复」下载已保存的整书 TXT、Markdown 或工程 ZIP。点「从工程 ZIP 恢复副本」，可将不超过 25 MiB 的 NovelForge 工程 ZIP 恢复为独立作品。
- 在「陪我理故事 → 这本书的记忆文件 → 待核记忆」点「定位到当前正文」。编辑器会打开来源章节，段落文字与所示出处一致时会选中该段。条目没有对应的当前段落时，可点「打开来源章节」查看。回到条目，可按当前出处重新确认，或将其弃用。

在「设置与连接 → 模型服务 → 按写作阶段选择模型」中，可以为规划、写稿、审稿、改稿和书稿分析填写同一服务商的不同模型 ID。每项可单独测试。留空使用当前服务商的默认对话模型。

### 从已有书稿开始

1. 从侧栏打开「导入书稿 / 参考书构思」。填写书名，粘贴正文，或选择 UTF-8 编码的 TXT、Markdown 文件，也可以打开不超过 32 MiB 的 EPUB。正文最多 200 万字符。EPUB 的文字按阅读顺序在本机提取，图片和脚本不会导入。
2. 预览分章，按需修正章节标题或边界。未配置模型时也可以保留原文并直接导入。
3. 如需 AI 分析，点「分析书稿」。所选模型会按阅读顺序分批接收正文，建书前可修改或移除分析中的人物状态与未解线索。「参考书稿构思新作」需要连接模型。

**稍后继续导入。** 保持应用运行，关掉导入窗口即可让分析在后台继续。侧栏「任务中心」会显示书名与批次进度。点「暂停分析」会停止请求后续批次，已发出的批次仍可能完成。退出再启动应用后，从「任务中心 → 打开导入任务」可接着分析，或核对已保存的结果。

本机为每个作者保留一个导入任务。开始分析时，书稿和分章会存入本机 IndexedDB。从分章预览或核对结果页关闭窗口，也会保存该阶段的任务。建书成功会清空任务，点「移除导入任务」可从任务中心移除其书稿与预览。如果本机任务存储不可用，任务仅在本次运行中保留。

| 想怎么用这份书稿 | 新作品里有什么 |
| --- | --- |
| 「续写已有书稿」 | 核对分章后点「直接导入原稿」，无需模型即可保存原文并打开空白续写章。若还需要章节摘要、人物状态与未解线索，先运行分析，核对后点「导入并创建续写」。 |
| 「参考书稿构思新作」 | 模型给出两到三个新故事方向。选一个，点「创建原创作品」，按该方案的书名、构思与设定建书，从空白第一章开写。 |

---

## 验证情况与当前边界

2026-12-03 的写作流程更新通过 132 项后端测试、57 项前端测试和生产构建。Apple Silicon DMG 通过包内组件及临时签名验证。GitHub 发布工作流会在版本标签通过打包和 sidecar 冒烟测试后上传安装包与 SHA-256 校验文件。

**2026-12-02** 的开发构建通过 **123 项后端测试、49 项前端测试**。以下列出浏览器、包内 sidecar 和协议测试各自验证的行为。

| 检查 | 已验证的行为 |
| --- | --- |
| 浏览器界面 | 通过构思向导新建作品、重新打开已保存的笔记，在富文本和 Markdown 两种编辑器中移动光标，核对不同段落可见的记忆，并打开六份记忆文件的列表。 |
| Apple Silicon 应用包 | 验证临时签名并启动包内 sidecar。通过本机 OpenAI 兼容测试服务验证个性化追问。另验证建书时生成六份实体文件、保存章节后刷新索引、确认状态变化后按当前段落位置引用，以及项目 ZIP 包含记忆文件。 |
| Codex CLI | 包内 sidecar 通过测试 Mac 上已登录的 CLI 列出 4 个模型，选择 `gpt-5.6-sol` 后实际收到了模型回复。可选 ID 取决于本机安装和登录账户。 |
| 本地 Gemma 与 DeepSeek 配置 | 用本机回环测试服务验证 Gemma 配置可读取列表、发送选定的对话模型 ID 并恢复已保存的配置。DeepSeek 使用合成密钥进行了协议测试。本轮未启动 Gemma 模型推理，也未调用付费 DeepSeek 账户。 |
| 源码 API | 验证内置问题、思路笔记持久化、修改来源后旧记录标记待核对，以及预览划词建议时保留原有章节版本。 |

下表记录较早的 **2026-11-20** 版 0.2.1 构建验证。

| 检查 | 结果 |
| --- | --- |
| API / 前端测试 | 118 / 48 项通过 |
| 固定检索回归 | 6/6 通过 |
| 冻结 sidecar 工作流 | 16 项通过，含真实 MCP SDK 工具发现和调用 |
| 已安装原生应用 | 登录、保存版本、检索、Agent 执行与设置已检查 |
| 打包 | Apple Silicon DMG、图标资源及深度严格签名检查通过 |

流程测试使用虚构书稿、固定 mock 和本地协议替身。Codex 实际请求验证了模型连通性。商业模型写作质量、大规模 ANN 检索、重排和真实语义质量仍待评测。中断且执行结果不明确的工具操作不会自动重放。工程归档是备份，不是经过清理的 EPUB/PDF 出版导出。云同步与托管 SaaS 不属于当前版本范围。

完整证据与限制见 [0.2.1 发布记录](docs/RELEASE_0.2.1.md)和 [Agent/RAG/MCP 差距分析](docs/AGENT_GAP_ANALYSIS.md)。

## 项目文档

| 主题 | 文档 |
| --- | --- |
| 产品与设计 | [产品需求](docs/PRD.md) · [UI 设计](docs/UI_DESIGN.md) · [Figma](https://www.figma.com/design/DogOPwqSYvOJtzXnsGXSZS) |
| 架构与数据 | [架构](docs/ARCHITECTURE.md) · [数据库](docs/DATABASE.md) · [API](docs/API.md) |
| Agent 与知识 | [能力规格](docs/AGENT_SPEC.md) · [实现与差距](docs/AGENT_GAP_ANALYSIS.md) |
| 开发与打包 | [开发指南](docs/DEVELOPMENT.md) · [桌面指南](apps/desktop/README.md) · [图标打包](docs/MACOS_ICON_PACKAGING.md) |
| 调研与规划 | [开源项目借鉴](docs/OPEN_SOURCE_ADOPTION.md) · [路线图](docs/ROADMAP.md) |

早期规划文档保留了历史提案。当前开发以 [AGENTS.md](AGENTS.md) 的 macOS-only 决策及运行时约束为准。

## 参与贡献与致谢

欢迎通过 [Issues](https://github.com/sskystack/NovelForge/issues) 提交可复现的问题和具体功能建议。贡献前请阅读 [AGENTS.md](AGENTS.md)，不要在报告中上传真实书稿或密钥，并提供与修改相关的检查结果。

README 的展示结构参考了 [Agentero](https://github.com/poco-ai/Agentero)，截图与品牌资源均为 NovelForge 自有。小说创作流程的调研来源与借鉴记录见 [开源项目借鉴](docs/OPEN_SOURCE_ADOPTION.md)。

如果 NovelForge 对你的创作有帮助，欢迎点一个 [GitHub Star](https://github.com/sskystack/NovelForge/stargazers)，让更多作者发现它。

## 许可证状态

项目计划采用 Apache-2.0，但**尚未添加 LICENSE 文件**。本 README 不构成该许可证的授权；复用或分发代码前请核实仓库实际许可证状态。
