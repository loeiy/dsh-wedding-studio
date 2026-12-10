# Changelog

## 0.3.2

仅保留中文界面与文档，并完成上轮评审剩下的体验/清理项。

### 仅保留中文

- 删除 `README.en.md` 与 `locale/en.json`；`package.json` 的 `files` / 描述同步改为中文。
- `client.js` 只注册 `zh` 字典，移除英文 UI 文案与语言探测；Host 的渠道 label、提示、参数 label 改为中文字符串（单测断言标签不再返回双语对象）。
- 文档、CHANGELOG、README 不再引用英文版本。

### 继续编辑链上限

- 新增 `MAX_PROTECTED = 20`：裁剪仍保护收藏与 `baseImageId` / `parentId` 引用，但续作链最多额外保护 20 条；超出预算时按时间丢弃最旧的非收藏受保护记录，并把幸存元数据中指向被丢弃记录的引用置空。
- `/history` 最多返回「60 条最新 + 20 条受保护记录」（收藏另计），磁盘上限重新可控。

### 成本与耗时提示

- `/options` 新增 `costs`：Seedream 参考价（含 2 张输入参考图，声明以控制台为准）。
- 工作台模式区按当前计划（候选数 / 对比 2 张 / 套系场景数）显示「参考成本：约 X 元（Seedream N 张…）」与预计耗时（每张约 20–60 秒）；兼容渠道单独出图时显示「以平台控制台为准」。

### 体验与清理

- 收藏筛选下的「第 n 版」改为按整组原始位置编号，不再因过滤子集而错位。
- 参数预设支持「导出 / 导入」JSON：导出写入文本框并尝试复制剪贴板，导入接受最多 8 条合法预设。
- 清理未使用 i18n key（`result.loadFail`、`settings.help`、`loadFailed`、`retryGenerate`）与未使用常量/导出（`DEFAULT_COMPATIBLE_BASE_URL`、`optionLabel`）。
- 测试：Host 增加成本字段与长续作链裁剪/悬空引用用例；单测增加标签为中文的断言；UI 增加成本/耗时提示、收藏筛选版号、预设导出/导入用例。

### 体验修复（UI/UX 评审）

- **校验反馈可见**：缺照片/未授权/对比缺 Key 等错误除区域内联显示外，同时在生成按钮上方显示，并自动滚动到对应区域；刷新后历史存在但照片不在时，照片区提示「参考照片不会保留」。
- **结果可放大**：点击结果缩略图打开全屏大图遮罩，可在其中下载或关闭。
- **提示词预览不中断**：预览展开时参数变化会自动重新拉取，不再出现「展开着但空白」。
- **取消不再当失败**：主动取消改为信息态提示；后台错误仍保留错误块、Host suggestion 与恢复按钮。
- **二次确认会过期**：清空记录确认 6 秒、单张删除确认 4 秒后自动取消；单张删除按钮会变为「确认删除」。
- **收藏空态与筛选**：没有收藏时显示专用空态和「查看全部」；收藏筛选下版号仍按整组原始位置计算，且只在多版本时显示「第 n 版」。
- **文案消歧**：卡片「重拍」改为「重拍这张」，组标题改为「本组补拍」，套系按钮改为「生成套系」；导入面板按钮改「确认导入」，展开时隐藏行内「导入」；授权校验改为「请先勾选下方授权确认再生成」；进度文案不再出现「正在生成：生成婚纱照」。
- **预设导入更安全**：按名称合并而不是整体替换，空数组/无效 JSON 报错并保留原预设，成功提示导入条数。
- **时间与成本**：跨天历史显示月-日 + 时间；单张任务显示「预计耗时约 1 分钟」；试拍/成片按钮 tooltip 显示对应档位的参考成本。
- **无障碍**：收藏按钮补 aria-label，结果图 alt 带上场景/版本，按钮与链接补 `:focus-visible` 焦点环。
- 长任务时禁用单张「重拍这张」；套系场景达到上限后禁用未选 chip 并提示上限。

## 0.3.1

安全与存储加固版本；UI 行为不变，仍适配 DSH `0.2.2-rc.5`（`engines.dsh` 不变）。

### 结果 URL 下载：DNS 钉扎

- 新增 `resolvePublicImageURL` / `createPinnedLookup`：先 HTTPS-only 解析并校验**所有** DNS 答案（含 IPv4-mapped / IPv4-compatible / NAT64 / 6to4 / IPv4 保留段等可绕回内网的写法），再把校验过的地址通过自定义 `lookup` 交给 `https.request`，连接阶段不再重新解析域名，消除 DNS rebinding 的 TOCTOU 窗口。
- URL 下载改为原生 `https.request`：不跟随 3xx（直接按失败处理）、`content-length` 超限提前拒绝、流式读取 24 MiB 硬上限、content-type 与 magic bytes 复判、支持 `AbortSignal` 取消；IP 字面量地址直接连接，不设置 SNI/lookup。
- `downloadImageBytes` 保留 `fetchFn` / `requestFn` 注入点仅用于单测；生产路径一律走 pinned HTTPS。

### 存储：串行化与孤儿清理

- 新增 `storeQueue` + `withStoreLock`：生成落盘 + 裁剪、收藏、单删、清空以及 `/history` 读取全部串行化，避免多标签页/并发请求下 favorite 与裁剪交错导致图片与元数据 JSON 不匹配。
- 新增 `sweepOrphans`：每次落盘后清理孤儿图片、临时文件（`*.tmp`）与无法解析的元数据；保留集仍涵盖收藏与被引用的记录，磁盘占用回到真实上限。
- 元数据继续使用临时文件 + rename 原子写入。

### 测试与文档

- `tests/unit.test.mjs` 新增 pinned lookup、pinned HTTPS 下载（钉扎地址、3xx 拒绝、content-length 超限、IP 字面量路径）等用例。
- `tests/host.test.mjs` 新增孤儿/临时/损坏文件清理、4 路并发生成、并发「落盘 + 收藏」、413 请求体、收藏保留等用例。
- README / ARCHITECTURE / PROVIDERS 同步：移除旧的「未做地址钉扎」残余风险说明，补充 store 队列与孤儿清理；版本号升级到 `0.3.1`。

## 0.3.0

本版本仍面向 DSH `0.2.2-rc.5` 的 rc API 开发验证：`package.json` 顶层 `engines.dsh` 保持 `>=0.2.2-rc.5 <0.3.0`（0.3.0 起从无效的 `dsh.engines` 移到 DSH 实际读取的 `engines.dsh`），侧栏插槽与 Host 路由的适配方式未变。新增能力全部在插件内部：Host 仍是 9 个同源路由，浏览器负责多张请求的编排。

### 生成能力

- **多候选**：一次拍摄可生成 1–4 张同参数候选（`prompt.js` 的 `MAX_CANDIDATES = 4`），浏览器按顺序逐张请求并即时追加到历史；同一次规划共用 `shootId`，历史里显示为同一拍摄组的「第 n 版」。
- **双模型对比**：新增「双模型对比」开关，用同一套参数分别在火山方舟 Seedream 与 OpenAI 兼容渠道各出一张；要求两个渠道都已配置 Key，结果归入同一拍摄组，组标题显示两个渠道，单张卡片标注渠道。
- **套系生成**：新增「套系生成」模式，可从 7 个场景中勾选最多 4 个（`MAX_SUITE_SCENES = 4`），排队为每个场景出一张；结果带「套系 · N 张」徽章与场景名，共用 `suiteId` 与 `shootId`。
- **继续编辑（底图）**：任意本机历史结果都可以作为「参考图 3」复用。浏览器只传 `baseImageId`，Host 从 `$DSH_HOME/wedding-studio/images/` 读盘、转成 data URL 后作为第三张参考图；提示词自动追加底图指令（保持构图、场景、光影与画幅，只按额外要求修改），并记录 `parentId`。
- **重拍**：对单张或整组「重拍」会沿用该结果的渠道、模型、参数、补充要求、底图与套系信息，追加一张到同一 `shootId`，不会把同一组拆成两组。
- **历史按拍摄组展示**：浏览器按 `shootId` 分组，组内按时间升序显示版本；组标题显示渠道/模型（对比模式显示两个渠道）、时间、画幅、清晰度与像素；单张带「第 n 版 / 套系 / 对比渠道 / 继续编辑自上一张」标记。
- **收藏**：新增 `POST /wedding-studio/favorite`（`{ id, favorite: boolean }`），收藏状态写入本机元数据 JSON；历史支持「全部 / 收藏」筛选，单张可收藏/取消收藏。
- **单张操作**：每张历史结果都支持下载、复制提示词、收藏、继续编辑、重拍、删除；组标题支持整组重拍，「清空记录」仍是两步确认。
- **参数预设**：新增浏览器本地参数预设（`localStorage` 键 `wedding-studio.presets.v1`），保存 8 组参数与补充要求、命名、套用、删除，最多 8 条，不参与插件打包、不上传。
- **快捷档位**：「试拍 1K」与「成片 2K」快捷按钮直接用 1K/2K 生成，不修改表单里的清晰度；套系 / 对比模式或生成中时禁用。
- **输出尺寸提示**：Seedream 渠道按 Host 返回的官方像素表显示「预计尺寸」（7 种画幅 × 1K/1.5K/2K，如 2K 3:4 = 1776×2368）；兼容渠道显示「由渠道决定」（该渠道不发送 `size`）。
- **结构化错误与恢复**：Host 把失败归为稳定错误码（`person` / `auth` / `rate` / `timeout` / `network` / `config` / `upstream` / `canceled` / `unknown`），错误块按码显示标题；真人审核被拒时若另一渠道已配 Key 可「换渠道重试」，`auth` / `config` 提供「去设置」；多张队列中途失败时已完成结果保留，可「重试」剩余部分。

### Host 与接口

- `/wedding-studio/options` 扩展返回 `providers[].capabilities`（`maxRefs` / `baseImage` / `tiers` / `aspects` / `showsPixels`）、`sizes.seedream` 像素表、`defaults`（渠道与默认参数）与 `limits`（候选数、套系场景数、场景 id、参考图、历史条数、请求体/图片字节上限、超时）。
- `/wedding-studio/prompt` 接受 `baseImageId`，有底图时返回带「参考图 3」指令的提示词。
- `/wedding-studio/generate` 新增可选字段 `baseImageId` / `shootId` / `parentId` / `suiteId`；响应 item 与落盘元数据新增 `options` / `extraPrompt` / `shootId` / `parentId` / `suiteId` / `baseImageId` / `favorite` / `elapsedMs` / `baseURL`，历史与图片路由保持同源读取、不返回图片字节。
- `publicItem` / `/history` 补齐上述字段；`shootId` 缺省时 Host 生成 UUID，0.2.0 旧记录读取时回退为自身 id、默认参数与未收藏，因此每条旧记录各成一组。

### 安全

- **结果 URL 守卫**：新增 `providers.js` 的 `assertPublicImageURL` / `downloadImageBytes`。上游若用 URL 返回图片，Host 只接受 HTTPS、拒绝 URL 内嵌凭据、拒绝 localhost / `*.local` / `*.internal` / `*.home.arpa`、拒绝私有/回环/链路本地/保留/组播地址（IPv4/IPv6，且**所有** DNS 答案必须是公网）、`redirect: 'error'` 不跟随重定向、content-type 必须为图片（`octet-stream` 再由 magic bytes 判定）、下载硬上限 24 MiB、空响应拒绝、magic bytes（PNG/JPEG/WebP/GIF）复判实际类型。上游生图 POST 同样使用 `redirect: 'error'`。
- **渠道边界**：继续保持「国内公网官方 API」定位——火山方舟 Seedream 为主通道、硅基流动 / OpenAI 兼容 Qwen-Image-Edit 为备选；不做代理、不支持私有部署、不接 ComfyUI、不做订阅登录或网页接口逆向。
- 安全与隐私说明同步更新到 README / docs，明确 Seedream 请求 `b64_json`、正常情况下不走 URL 下载；兼容渠道若返回 URL，才由守卫下载。

### 测试与工程

- `tests/host.test.mjs` 扩展为 9 个路由的零依赖测试：参数目录/能力/上限、提示词预览（含底图）、鉴权、请求校验、Key 路由、mock 上游生成与落盘、底图作为参考图 3、历史与收藏、兼容渠道请求体、结果 URL 守卫（私有地址与 HTTP 被拒且不发起 fetch）、上游错误分类（auth / person 与 `retryProvider`）、图片路由、单删/清空。
- 新增 `tests/unit.test.mjs`（零依赖）：像素表映射、参数归一化、提示词拼装（底图指令、公开目录不泄漏提示词短语）、私有地址分类、结果 URL 守卫、下载守卫（类型/空响应/字节上限/octet-stream 嗅探）、错误码分类、参考图数量前置校验、magic bytes 嗅探。
- `tests/ui.test.mjs`（jsdom + React 18）扩展覆盖 0.3.0 的工作台流程：多候选与拍摄组、套系、双模型对比、继续编辑/底图、重拍、收藏筛选、参数预设、试拍 1K / 成片 2K、真人审核换渠道重试等；依赖仍只装在 `tests/`，不参与打包。
- 根 `package.json` 新增脚本：`check`（四个源码文件 `node --check`）、`test`（host 测试）、`test:unit`、`test:ui`（先 `npm --prefix tests ci`）、`test:all`；版本号升级到 `0.3.0`，依赖未变，兼容范围改到顶层 `engines.dsh`（DSH 实际读取的位置），`files` 补上 `CHANGELOG.md`。
- 新增 `.github/workflows/ci.yml`：`ubuntu-latest` + `windows-latest`、Node 22，依次跑 `npm install --no-audit --no-fund`、`npm run check`、`npm test`、`npm run test:unit`、`npm --prefix tests ci`、`node tests/ui.test.mjs`。
- 文档同步升级：README 的功能、工作流、已知限制与开发命令，`docs/ARCHITECTURE.md` 的 9 路由表、请求/响应与元数据 schema、拍摄组/套系/底图模型、安全边界与测试说明，`docs/USAGE.md` 的候选/对比/套系/继续编辑/重拍/收藏/预设/试拍成片/错误恢复流程与排错表，`docs/PROVIDERS.md` 的参考图能力、像素表、成本估算、国内公网 API 定位、GLM-Image 等未接入原因与错误码表，以及 `locale/zh.json` 的插件描述。

### 加固与修复（0.3.0 内）

- **重拍/重试补上统一校验**：`runPlan` 是所有生成入口（生成、重拍、重试剩余）的必经之路，先校验两张照片与授权勾选；页面刷新后照片不在时点「重拍」只提示「请先上传…」，不再因 `photos.groom` 为 `null` 抛异常，也不会绕过授权规则。
- **保留策略保护收藏与引用**：历史裁剪默认只留最新 60 条，但收藏记录、以及仍被其他记录作为 `baseImageId` / `parentId` 引用的记录会额外保留；`/history` 返回全部实际保留项。底图已被删除时 Host 返回 `404 { code: 'missing_base' }`，浏览器自动清空底图并提示，而不是显示无法恢复的通用错误。
- **结果 URL 守卫补全 IPv6 绕过面**：新增拒绝 IPv4-compatible（`::x`）、NAT64（`64:ff9b::/96`、`64:ff9b:1::/48`）、6to4（`2002::/16`）、`0100::/64`，以及 TEST-NET / 6to4 中继等 IPv4 保留段；文档同时注明「先校验后连接、未做地址钉扎」的 DNS rebinding TOCTOU 残余风险（0.3.1 已用 pinned lookup 消除）。
- **请求体与上游响应上限**：请求体超过 32 MiB 返回 `413 { code: 'body_too_large' }` 而不是断开连接；上游 JSON 响应改为流式读取并限制 32 MiB，base64 分支同样检查 24 MiB 图片上限，避免恶意中转的超大 body 拖垮 Host。
- **存储原子性**：元数据 JSON 改为临时文件 + rename 原子写入；裁剪逻辑按「先算保留集、再删」执行，避免收藏写入与裁剪交错导致半截文件。
- **参数归一化修正**：无效选项 id 现在回退到 `/options.defaults`（之前回退到每组第一项，可能悄悄变成「全身 + 1K」）；画幅目录补上 Seedream 已有的 `3:2`，与像素表对齐。
- **客户端小修**：提示词预览增加 AbortController + 序号防串台（旧请求回来不会覆盖新参数的预览）；「换渠道重试」优先使用 Host 返回的 `retryProvider` 与实际失败渠道，不再固定为「当前渠道的对家」；删除结果/清空历史时同步清空已失效的底图；参数预设按当前选中的一条删除；错误操作按钮补 `key`；收藏失败文案改为专用提示；`/options`、`/status`、`/history` 增加方法校验（只允许 GET）。
- **测试扩充**：新增「页面刷新后无照片点重拍只提示不请求」「收藏记录在 61 次生成后仍保留」「请求体超过上限返回 413」「非法 baseURL 返回 400 config」「NAT64/6to4/IPv4-compatible 等地址被拒」「提示词预览请求携带 `baseImageId` 且渲染出参考图 3」等用例。

## 0.2.0

- 生成结果改为 Host 落盘：保存在 `$DSH_HOME/wedding-studio/images/`，刷新或重开工作台后仍在，最多保留 60 张。
- 新增本地历史：图片经 `/wedding-studio/image` 同源读取，支持单张删除与「清空记录」（两步确认）。
- 新增「查看本次提示词」：生成前可向 Host 请求当前参数拼出的完整提示词。
- 新增模型建议下拉（Seedream 5.5 / 5.0 pro / 5.0 flash、Qwen-Image-Edit 系列）。
- 默认模型改为火山方舟 Seedream 5.5（`doubao-seedream-5-5-261028`），默认清晰度 1.5K。
- 新增错误重试、生成取消、按区域内联的错误提示、`aria-live` 状态与键盘焦点环。
- 首次未配置 Key 时自动展开设置；收起后显示「首次使用」提示。
- tab 类型声明 `keepMounted`，切换 tab / 会话时保留已上传照片与结果。
- 包名从临时本地名改为 `dsh-wedding-studio`，补充 `engines.dsh`、README、docs 与测试。
- 修复深色主题下主按钮文字对比度、徽章对比度与 12px 辅助文字对比度。
- 新增精简的 Host 路由测试（零依赖）与 jsdom UI 测试。

## 0.1.0

- 初始版本：右侧栏婚纱照工作台、输入框下方入口、双人参考图、8 组拍摄参数、Seedream 与 OpenAI 兼容渠道、API Key 存 DSH 凭据库、本地图库内存展示。
