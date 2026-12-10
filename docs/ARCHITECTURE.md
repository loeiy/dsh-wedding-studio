# 架构与接口

## 组成

```
DSH profile (desktop)
└── dsh-wedding-studio（本地 bundle，link 安装）
    ├── Host 半边 index.js
    │   ├── /wedding-studio/*  9 个同源 HTTP 路由
    │   ├── providers.js       渠道适配、像素表、错误码、结果 URL 守卫
    │   ├── prompt.js          参数目录、默认值与上限、提示词拼装
    │   └── $DSH_HOME/wedding-studio/images/  本地结果存储
    └── 浏览器半边 client.js
        ├── 右侧栏 tab 类型 + 引导页卡片
        ├── 输入框下方「婚纱照」胶囊
        └── Workbench：上传、参数、候选/对比/套系编排、生成、历史分组、预设
```

`cordis.patch.yml` 只插入一行 `wedding-studio`，模块名为包名 `dsh-wedding-studio`。插件**不 import 任何 `@deepseek-ai/*` 包**：Host 通过 Cordis `ctx` 取服务（`webServer` / `connection` / `credentials`），浏览器半边只用 `require('react')`。因此本地 link 安装不需要额外依赖。

## Host 路由

所有路由都做两层校验：先 `ctx.get('connection').requestRejection(req)`（DSH 的 Host/Origin 围栏 + 浏览器 Cookie 认证），再校验方法 / 参数。未授权返回 401/403（由 DSH 的 admission 判定），未知路径由 SPA fallback 返回 404。响应均为 JSON（图片路由除外），`cache-control: no-store`。错误响应形如 `{ ok: false, error, code?, suggestion?, retryProvider? }`。

| 方法 | 路径 | 作用 | 请求 | 响应 |
|---|---|---|---|---|
| GET | `/wedding-studio/options` | 渠道目录 + 参数目录 + 能力/像素表/参考成本/默认值/上限 | — | `{ ok, providers[], groups{}, sizes{}, costs{}, defaults{}, limits{} }` |
| GET | `/wedding-studio/status?provider=` | 凭据状态（不返回值） | — | `{ ok, provider, configured, writable }` |
| POST | `/wedding-studio/key` | 保存 / 清除渠道 Key | `{ provider, apiKey }`（空串=清除） | `{ ok, configured }` |
| POST | `/wedding-studio/prompt` | 预览当前参数拼出的提示词 | `{ options, extraPrompt, baseImageId? , hasBaseImage? }` | `{ ok, prompt, options }` |
| GET | `/wedding-studio/history` | 本地历史（无图片字节） | — | `{ ok, items[] }` |
| GET/HEAD | `/wedding-studio/image?id=` | 读取本地结果图片 | — | 图片字节 + `content-type` |
| POST | `/wedding-studio/favorite` | 收藏 / 取消收藏 | `{ id, favorite: boolean }` | `{ ok, item }` |
| POST | `/wedding-studio/clear` | 删除单张或清空全部 | `{ id? }` | `{ ok, removed }` |
| POST | `/wedding-studio/generate` | 调上游生图并落盘 | 见下 | `{ ok, item }` |

### `/options`

浏览器只靠这一个接口拿到全部可选项，不硬编码任何标签或像素：

```json
{
  "ok": true,
  "providers": [
    {
      "id": "seedream",
      "label": "火山方舟 Seedream",
      "defaultBaseURL": "https://ark.cn-beijing.volces.com/api/v3",
      "defaultModel": "doubao-seedream-5-5-261028",
      "docURL": "https://console.volcengine.com/ark",
      "hint": "……",
      "modelOptions": ["doubao-seedream-5-5-261028", "…"],
      "capabilities": {
        "maxRefs": 3,
        "baseImage": true,
        "tiers": ["1K", "1.5K", "2K"],
        "aspects": ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
        "showsPixels": true
      }
    }
  ],
  "groups": { "shotSize": { "label": "景别", "entries": [{ "id": "full", "label": "全身" }] } },
  "sizes": { "seedream": { "3:4": { "1K": "864x1152", "1.5K": "1344x1792", "2K": "1776x2368" } } },
  "costs": { "note": "参考价含 2 张输入参考图，实际以各平台控制台为准", "seedream": { "1K": 0.13, "1.5K": 0.23, "2K": 0.33 } },
  "defaults": { "provider": "seedream", "options": { "shotSize": "half", "tier": "1.5K" } },
  "limits": {
    "candidates": 4,
    "suiteScenes": 4,
    "suiteSceneIds": ["beach", "grass", "church", "oldtown", "city", "studio", "snow"],
    "references": 3,
    "history": 60,
    "bodyBytes": 33554432,
    "imageBytes": 25165824,
    "timeoutMs": 300000
  }
}
```

`groups` 里有 8 组：`shotSize` / `camera` / `outfit` / `lighting` / `scene` / `style` / `aspect` / `tier`。`providers[].capabilities` 声明每个渠道能接受的参考图数量、是否支持底图、清晰度档位、画幅与是否显示像素；`sizes.seedream` 是 Seedream 官方的「画幅 × 清晰度 → 像素」表（7 种画幅），兼容渠道没有像素表，浏览器显示「由渠道决定」；`costs.seedream` 是工作台显示参考成本用的单张估价（含 2 张参考图，实际以控制台为准）。

### 生成请求

```json
{
  "provider": "seedream",
  "baseURL": "https://ark.cn-beijing.volces.com/api/v3",
  "model": "doubao-seedream-5-5-261028",
  "refs": ["data:image/jpeg;base64,...", "data:image/jpeg;base64,..."],
  "baseImageId": "11111111-2222-4333-8444-555555555555",
  "options": {
    "shotSize": "half", "camera": "eye", "outfit": "white-dress",
    "lighting": "golden", "scene": "beach", "style": "realistic",
    "aspect": "3:4", "tier": "1.5K"
  },
  "extraPrompt": "下着小雨",
  "shootId": "22222222-3333-4444-8555-666666666666",
  "parentId": "11111111-2222-4333-8444-555555555555",
  "suiteId": "33333333-4444-4555-8666-777777777777"
}
```

约束：

- `refs` 必须恰好 2 张（新郎、新娘），只接受 `data:image/(png|jpeg|webp);base64,...` 形式的 data URL（浏览器始终发送本地压缩后的 data URL，不经过公网 URL）；请求体上限 32 MiB，超过返回 `413 { code: 'body_too_large' }`。
- `baseImageId` 可选：Host 从本机存储读出该结果（≤ 24 MiB），转成 data URL 作为**参考图 3** 发给模型；参考图总数上限 3（`limits.references`）。
- `shootId` / `parentId` / `suiteId` / `baseImageId` 只接受 UUID 形态；`shootId` 缺省时 Host 会新生成一个。
- `options` 经 Host 归一化，未知 id 回退到该组第一项；`extraPrompt` 清理控制字符并截断到 800 字符。
- `model` 截断到 200 字符；`baseURL` 必须是合法 http(s) URL，留空用渠道默认值。
- 上游 JSON 响应体同样有 32 MiB 上限（流式读取，避免中转返回超大 body 拖垮 Host）；从 URL 下载或从 base64 解码的结果图都有 24 MiB 字节上限；生成超时 300 秒；浏览器断开时通过 `AbortController` 中断上游请求。

### 生成响应

```json
{
  "ok": true,
  "item": {
    "id": "44444444-5555-4666-8777-888888888888",
    "createdAt": 1790000000000,
    "provider": "seedream",
    "model": "doubao-seedream-5-5-261028",
    "baseURL": "https://ark.cn-beijing.volces.com/api/v3",
    "prompt": "……（含底图指令时会出现「参考图 3」）",
    "options": { "shotSize": "half", "camera": "eye", "outfit": "white-dress", "lighting": "golden", "scene": "beach", "style": "realistic", "aspect": "3:4", "tier": "1.5K" },
    "extraPrompt": "下着小雨",
    "aspect": "3:4",
    "tier": "1.5K",
    "mediaType": "image/png",
    "shootId": "22222222-3333-4444-8555-666666666666",
    "parentId": "11111111-2222-4333-8444-555555555555",
    "suiteId": null,
    "baseImageId": "11111111-2222-4333-8444-555555555555",
    "favorite": false,
    "elapsedMs": 23180,
    "url": "/wedding-studio/image?id=44444444-5555-4666-8777-888888888888"
  }
}
```

`/history` 返回同样的 item 数组（按 `createdAt` 倒序；默认保留最新 60 条，收藏与仍被引用的记录额外保留，续作链最多额外 20 条，因此可能略多于 60 条），`/favorite` 返回更新后的单个 item。浏览器不把 base64 塞进 React state，图片统一走 `/wedding-studio/image?id=` 同源地址。

### 拍摄组、套系与底图模型

- **shootId（拍摄组）**：浏览器每次「规划一次拍摄」生成一个 UUID，同一次规划里的所有请求都带同一个 `shootId`。历史按 `shootId` 分组，组内按 `createdAt` 升序显示为「第 n 版」。候选（1–4 张）、双模型对比（2 张）、套系（1–4 个场景）天然落在同一组。重拍沿用源结果的 `shootId`，把新图追加进同一组。
- **candidate（候选）**：`runs = N`（1 ≤ N ≤ `limits.candidates`），每个 run 参数完全相同、不含 `suiteId`；若当前选中了底图，每个 run 都带同一个 `parentId` / `baseImageId`（底图作为参考图 3）。Host 侧仍是 N 次独立请求，顺序执行。
- **compare（双模型对比）**：`runs = [seedream, compatible]`，同一套参数各出一张，共用 `shootId`；浏览器在发起前检查两个渠道的 Key 都已配置，否则要求先补齐。组标题显示「对比 · 火山方舟 Seedream / 硅基流动 / OpenAI 兼容」。
- **suite（套系）**：浏览器生成一个 `suiteId`，从场景目录勾选 1–4 个场景，每个 run 用当前参数 + 该场景覆盖 `options.scene`，共用 `shootId` 与 `suiteId`。结果卡片显示「套系 · N 张」与场景名。
- **底图 / 继续编辑**：对某条历史结果点「继续编辑」，浏览器记住它的 `id` 作为 `baseImageId`；生成时 Host 读盘得到图片字节、拼成 data URL 作为参考图 3，`parentId` 也指向该结果，提示词追加底图指令。一次完整队列成功结束后浏览器自动清空底图；失败时保留，便于换参数重试。
- **retake（重拍）**：沿用源结果的 `provider` / `model` / `baseURL` / `options` / `extraPrompt` / `baseImageId` / `suiteId`，只把 `shootId` 指回原组，`parentId` 置空。组标题右侧也有「重拍」，用组内最新一张的参数。
- **运行计划（run plan）**：统一入口先做同步校验（两张照片、授权勾选、套系至少一个场景、对比模式两个 Key；重拍与「重试剩余」也走同一入口，因此页面刷新后没有照片时只提示而不会发请求），然后按顺序 `await` 每个 `/generate`，每张到达就立即追加到历史；进度条显示「第 i/n 张 · s 秒」。取消会 abort 当前请求；中途失败时已完成的结果保留，错误块提供「重试」只重试剩余 run。底图已被删除时 Host 返回 `missing_base`，浏览器自动清空底图并提示。
- **快捷档位**：`试拍 1K` / `成片 2K` 用 `{ ...options, tier }` 组计划，不修改表单里的清晰度下拉；套系 / 对比模式或生成中时禁用。
- **输出尺寸提示**：Seedream 直接查 `/options.sizes.seedream[aspect][tier]`；兼容渠道显示「由渠道决定」（该渠道请求里不发送 `size`）。
- **成本与耗时提示**：按当前模式计算本次计划张数（候选数 / 对比 2 张 / 套系场景数），用 `/options.costs.seedream[tier]` 估算 Seedream 参考成本（对比模式只算 Seedream 那 1 张，兼容渠道按渠道计价），并按每张 20–60 秒给出预计耗时。

### 元数据记录

每条结果在 `$DSH_HOME/wedding-studio/images/` 下保存为 `<uuid>.json` + `<uuid>.<ext>`，元数据字段：

```json
{
  "id": "44444444-5555-4666-8777-888888888888",
  "createdAt": 1790000000000,
  "prompt": "……",
  "provider": "seedream",
  "model": "doubao-seedream-5-5-261028",
  "baseURL": "https://ark.cn-beijing.volces.com/api/v3",
  "aspect": "3:4",
  "tier": "1.5K",
  "mediaType": "image/png",
  "options": { "shotSize": "half", "camera": "eye", "outfit": "white-dress", "lighting": "golden", "scene": "beach", "style": "realistic", "aspect": "3:4", "tier": "1.5K" },
  "extraPrompt": "下着小雨",
  "shootId": "22222222-3333-4444-8555-666666666666",
  "parentId": "11111111-2222-4333-8444-555555555555",
  "suiteId": null,
  "baseImageId": "11111111-2222-4333-8444-555555555555",
  "favorite": false,
  "elapsedMs": 23180
}
```

- `id` 是 Host 生成的 UUID，图片路由只接受 UUID 形态，不做路径拼接。
- 0.2.0 时代的旧记录没有 `shootId` / `options` 等字段：读取时 `shootId` 回退为 `id`、`options` 回退为默认参数、`favorite` 回退为 `false`，因此每条旧记录各成一组。
- 收藏只改 `<uuid>.json` 里的 `favorite`，不重写图片；`createdAt` 用 `Date.now()` 毫秒时间戳。
- 保存新结果后按时间倒序裁剪：默认只保留最新 60 条，超出且未被保护的图片与 JSON 一起删除；**收藏**以及仍被其他记录作为 `baseImageId` / `parentId` 引用的旧记录会额外保留，但续作链最多额外保护 20 条——超过预算时按时间丢弃最旧的非收藏受保护记录，并把幸存元数据里指向被丢弃记录的 `baseImageId` / `parentId` 置空，避免历史出现悬空引用。

## 渠道适配

- **Seedream**：`POST {baseURL}/images/generations`，`Authorization: Bearer <key>`，body `{ model, prompt, image: [ref1, ref2, ref3?], size, response_format: 'b64_json', watermark: false }`。`size` 按「画幅 × 清晰度」映射官方像素表（如 2K 3:4 = `1776x2368`）；请求要求 `b64_json`，正常返回 `data[].b64_json` 直接使用，若上游仍返回 URL 则走与兼容渠道相同的守卫下载。
- **兼容渠道**：`POST {baseURL}/images/generations`，JSON 里用 `image` / `image2` / `image3` 传参考图（硅基流动 Qwen-Image-Edit 系列格式），**不发送 `size`**，结果兼容 `data[].b64_json` 或 `data[].url` / `images[].url` / `output[].url`；URL 结果必须过下面的守卫才能下载。
- 上游非 2xx 响应由 `providerError(status, text)` 归类成带 `code` 的 `ProviderError`（`person` / `auth` / `rate` / `upstream`），网络层失败归为 `network`，超时与取消由 Host 归为 `timeout` / `canceled`；`config` 用于「没配 Key / 接口地址不是合法 URL / 参考图数量不合法（Providers 层 2–3 张）」等本地可修正的问题。

## 凭据与存储

- 每个渠道一个凭据 ref：`WEDDING_STUDIO_SEEDREAM_API_KEY`、`WEDDING_STUDIO_COMPATIBLE_API_KEY`，通过 `ctx.credentials.set/resolve/describe/unset` 读写；Key 只在 Host 内存中短暂存在，不进浏览器、不写 localStorage、不写日志。
- 结果存储：`$DSH_HOME/wedding-studio/images/`，图片 + 元数据 JSON；默认保留最新 60 条 + 最多 20 条受保护记录，保存后自动清理最旧记录（收藏不受 20 条限制）。元数据用临时文件 + rename 原子写入，避免崩溃留下半截 JSON。
- 所有会改存储的操作（生成落盘 + 裁剪、收藏、删除、清空）以及 `/history` 读取都经过同一个 `storeQueue` 串行化（`withStoreLock`），多标签页/并发请求不会出现 favorite 与裁剪交错而留下图片与 JSON 不匹配的记录；每次落盘后顺带清理孤儿图片、临时文件与无法解析的元数据（`sweepOrphans`）。
- 历史与图片读取都要求已认证；`/image` 带 `cache-control: private, max-age=31536000, immutable` 与 `x-content-type-options: nosniff`，`/history` 与其余 JSON 路由为 `no-store`。
- 清空是 `fs.rm(images, recursive)` 后重建目录；单张删除按元数据里的 `mediaType` 删图片和 JSON，再删元数据。

## 浏览器半边

- 注册**右侧栏 tab 类型**：`ctx.sidebarRightTabs.register({ id: 'dsh-wedding-studio', kind: 'wedding-studio', keepMounted: true, guide: [...] })`，`guide[0].icon` 使用本地双环 SVG，不依赖 UI primitives。
- tab 主体注册到 `sidebar.right.pane.tab`（key = definition id，`locale: 'weddingStudio'`）；`keepMounted: true` 让切换 tab / 会话 / 收起右侧栏时保留已上传照片、参数与结果。
- 输入框入口注册到 `conversation.composer.dock`，点击 `ctx.sidebarRight.openTab('wedding-studio')`。
- 文案经 `ctx.locale.register('weddingStudio', { zh, en: zh })` 注册：DSH 的 locale 契约要求同时提供 `zh` 与 `en` 两个基线字典，本插件只做中文，因此 `en` 基线镜像中文文案而不是另写英文；参数标签由 Host 返回中文字符串。设置项存在浏览器 `localStorage`（`wedding-studio.settings.v1`，只含渠道/接口地址/模型，不含 Key），参数预设存在 `wedding-studio.presets.v1`（最多 8 条，只含选项 id 与补充要求），支持导出/导入 JSON。
- 生成编排在浏览器侧完成：候选数下拉（1–4）、「套系生成」与「双模型对比」开关互斥、套系场景 chips、`试拍 1K` / `成片 2K` 快捷按钮、`重拍` / `继续编辑` / `收藏` / `下载` / `复制提示词` / `删除` 等历史操作都在客户端计划与调度，Host 每次只负责一张图。
- 历史按 `shootId` 分组渲染：组标题显示渠道/模型（对比模式下显示两个渠道）、时间（当天只显示时间，跨天补月-日）、画幅、清晰度与像素；组徽章显示「N 张 / 套系 · N 张」，组内出现底图续作时再加「继续编辑自上一张」；单张带「第 n 版 / 套系场景 / 对比渠道」等标记（仅多版本时显示，版号按整组原始位置计算）；支持「全部 / 收藏」筛选（无收藏时有专用空态和「查看全部」）、点击缩略图全屏查看大图、两步确认的单张删除与两步确认的「清空记录」（均带超时自动取消）。
- 错误与反馈：所有校验错误除区域内联显示外，还会在生成按钮上方显示并可滚动定位到对应区域；取消生成显示为信息态而不是失败；提示词预览展开时会随参数变化自动重新拉取；刷新后历史仍在但参考照片不保留时，照片区会提示重新上传。
- 样式只用 `--dsw-alias-*` / `--dsw-font-*` / `--dsw-radius-*` / `--dsw-focus-ring-*` 主题 token，组件内部渲染 `<style>`，卸载即移除。

## 安全边界

- 路由复用 DSH Connection 的认证与 Host/Origin 校验，跨站页面无法直接调用。
- API Key 只在 Host 内存中读取，不进入浏览器、不写日志；错误信息会截断（消息 ≤ 800 字符、上游 detail ≤ 400 字符）且不回显 Key。
- 插件不发送任何遥测；除用户配置的生图服务外没有其他出站请求。参考图与提示词只发往该服务；数据不外传、不经过插件作者的中转。
- **结果 URL 守卫**（`providers.js`）：上游若用 URL 返回图片，Host 下载前必须同时满足：
  - 仅 HTTPS，URL 里不能带用户名/密码；
  - 拒绝 `localhost` / `*.localhost` / `*.local` / `*.internal` / `*.home.arpa` 以及私有、回环、链路本地、保留、组播等地址（IPv4/IPv6 都判断；IPv6 还覆盖 IPv4-mapped、IPv4-compatible、NAT64（`64:ff9b::/96` 等）、6to4（`2002::/16`）与 `0100::/64`，避免通过转换前缀绕回内网 IPv4）；
  - 域名必须能解析，且**所有** DNS 答案都是公网地址（任一答案私有即拒绝）；校验结果通过 `createPinnedLookup` 交给 `https.request` 的 `lookup` 选项，**连接阶段不会二次解析**，堵住 DNS rebinding；
  - `https.request` 不跟随重定向（3xx 直接按失败处理）；
  - 响应 `content-type` 必须是图片（`application/octet-stream` 允许，再由 magic bytes 判定），下载过程中硬上限 24 MiB，空响应拒绝；
  - 用 magic bytes 复判实际类型（PNG / JPEG / WebP / GIF），防止伪造 content-type。
  - 单测通过注入 `requestFn` 验证「钉扎 lookup 被真正传给 `https.request`」、3xx 拒绝、content-length 超限拒绝与 IP 字面量路径；真实 TLS 连接由 Node 标准库完成。
- 上游生成请求本身也使用 `redirect: 'error'`，避免被引导到第三方地址。
- 本地结果未加密：同一台机器上能读取 `$DSH_HOME` 的进程可以读到图片；敏感场景请用「清空记录」。
- 插件不做代理、不支持私有部署 / ComfyUI / 订阅登录 / 逆向网页接口；接口地址虽接受 http(s) 公网地址，但结果图下载只走 HTTPS，内网或需要代理才能访问的地址不会被绕过。

## 测试与验证

三个测试文件都不访问外网、不需要真实 Key、不调用真实生图 API：

- `tests/host.test.mjs`：零依赖。用临时 `DSH_HOME` + mock 上游验证 9 个路由、鉴权、Key 保存/状态、`/options` 的能力/成本/上限、`/prompt` 的底图提示词、完整生成请求体与落盘、底图作为参考图 3、历史排序与收藏、删除/清空、兼容渠道请求体、结果 URL 守卫（私有地址/HTTP 拒绝且不 fetch）、上游错误分类（auth / person 及 `retryProvider`）、孤儿/临时/损坏文件清理、并发落盘与「落盘 + 收藏」的串行化、413 请求体超限、保留策略保护收藏、长续作链裁剪与悬空引用清空。
- `tests/unit.test.mjs`：零依赖。验证像素表映射、参数归一化与补充要求清洗、提示词拼装（含底图指令、公开目录不泄漏提示词短语、标签为中文字符串）、私有地址分类、结果 URL 守卫与下载守卫（类型、空响应、字节上限、octet-stream 嗅探）、pinned lookup 与 pinned HTTPS 下载（钉扎地址、3xx 拒绝、content-length 超限、IP 字面量路径）、错误码分类、参考图数量前置校验、base64 图片字节上限、magic bytes 嗅探。
- `tests/ui.test.mjs`：jsdom + React 18（依赖装在 `tests/node_modules`，不参与打包）。加载 `client.js`、mock Host 路由，验证模块注册、初始渲染（首次使用引导、Seedream 像素/成本/耗时提示）、上传预览、授权校验、两个渠道的 Key 保存、单张生成、多候选与拍摄组归属、收藏筛选下版号保持、套系（每个场景一张、共用 `suiteId`）、双模型对比（同参数两个渠道、共用 `shootId`）、继续编辑（`baseImageId` + `parentId` + 底图标记）、重拍追加进同一组、收藏与收藏筛选、参数预设保存/套用/导出/导入、试拍 1K / 成片 2K 档位覆盖、真人审核错误的「换渠道重试」、提示词预览、清空历史与输入框入口。UI 测试只验证逻辑与 DOM，真实主题配色、字体与窄宽度排版仍需在运行中的 DSH Web GUI 人工检查。

根目录脚本：`npm run check`（四个源码文件 `node --check`）、`npm test`、`npm run test:unit`、`npm run test:ui`（先 `npm --prefix tests ci`）、`npm run test:all`。`.github/workflows/ci.yml` 在 `ubuntu-latest` / `windows-latest`、Node 22 上跑 check + host + unit，再装 `tests/` 依赖跑 UI 测试。
