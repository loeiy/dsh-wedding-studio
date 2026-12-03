# 架构与接口

## 组成

```
DSH profile (desktop)
└── dsh-wedding-studio（本地 bundle，link 安装）
    ├── Host 半边 index.js
    │   ├── /wedding-studio/*  8 个同源 HTTP 路由
    │   ├── providers.js       渠道请求适配
    │   ├── prompt.js          参数目录 + 提示词拼装
    │   └── $DSH_HOME/wedding-studio/images/  本地结果存储
    └── 浏览器半边 client.js
        ├── 右侧栏 tab 类型 + 引导页卡片
        ├── 输入框下方「婚纱照」胶囊
        └── Workbench：上传、参数、预览、生成、历史
```

`cordis.patch.yml` 只插入一行 `wedding-studio`，模块名为包名 `dsh-wedding-studio`。插件**不 import 任何 `@deepseek-ai/*` 包**：Host 通过 Cordis `ctx` 取服务（`webServer` / `connection` / `credentials`），浏览器半边只用 `require('react')`。因此本地 link 安装不需要额外依赖。

## Host 路由

所有路由都做两层校验：先 `ctx.get('connection').requestRejection(req)`（DSH 的 Host/Origin 围栏 + 浏览器 Cookie 认证），再校验方法 / 参数。未授权返回 401，未知路径由 SPA fallback 返回 404。响应均为 JSON（图片路由除外），`cache-control: no-store`。

| 方法 | 路径 | 作用 | 请求 | 响应 |
|---|---|---|---|---|
| GET | `/wedding-studio/options` | 渠道目录 + 8 组参数目录 | — | `{ ok, providers[], groups{} }` |
| GET | `/wedding-studio/status?provider=` | 凭据状态（不返回值） | — | `{ ok, provider, configured, writable }` |
| POST | `/wedding-studio/key` | 保存 / 清除渠道 Key | `{ provider, apiKey }`（空串=清除） | `{ ok, configured }` |
| POST | `/wedding-studio/prompt` | 预览当前参数拼出的提示词 | `{ options, extraPrompt }` | `{ ok, prompt, options }` |
| GET | `/wedding-studio/history` | 本地历史（无图片字节） | — | `{ ok, items[] }` |
| GET/HEAD | `/wedding-studio/image?id=` | 读取本地结果图片 | — | 图片字节 + `content-type` |
| POST | `/wedding-studio/clear` | 删除单张或清空全部 | `{ id? }` | `{ ok, removed }` |
| POST | `/wedding-studio/generate` | 调上游生图并落盘 | 见下 | `{ ok, item }` |

### 生成请求

```json
{
  "provider": "seedream",
  "baseURL": "https://ark.cn-beijing.volces.com/api/v3",
  "model": "doubao-seedream-5-5-261028",
  "refs": ["data:image/jpeg;base64,...", "data:image/jpeg;base64,..."],
  "options": {
    "shotSize": "half", "camera": "eye", "outfit": "white-dress",
    "lighting": "golden", "scene": "beach", "style": "realistic",
    "aspect": "3:4", "tier": "1.5K"
  },
  "extraPrompt": "下着小雨"
}
```

约束：

- `refs` 必须恰好 2 张，接受 data URL（PNG/JPEG/WebP）或公网 http(s) URL；请求体上限 32 MiB。
- 上游图片大小上限 24 MiB，生成超时 300 秒；浏览器断开时通过 `AbortController` 中断上游请求。
- `item` 形如：

```json
{
  "ok": true,
  "item": {
    "id": "11111111-2222-4333-8444-555555555555",
    "createdAt": 1790000000000,
    "provider": "seedream",
    "model": "doubao-seedream-5-5-261028",
    "prompt": "……",
    "aspect": "3:4",
    "tier": "1.5K",
    "mediaType": "image/png",
    "url": "/wedding-studio/image?id=……",
    "elapsedMs": 23180
  }
}
```

### 渠道适配

- **Seedream**：`POST {baseURL}/images/generations`，`Authorization: Bearer <key>`，body `{ model, prompt, image: [dataUrl, dataUrl], size, response_format: 'b64_json', watermark: false }`。`size` 按「比例 × 清晰度」映射到官方像素表（如 2K 3:4 = `1776x2368`）。
- **兼容渠道**：`POST {baseURL}/images/generations`，JSON 里用 `image` / `image2` / `image3` 传参考图（硅基流动 Qwen-Image-Edit 系列格式），结果兼容 `images[0].url` 或 `data[0].b64_json`。
- 上游 400 含真人/敏感内容关键词时，错误会附加「更换照片或改用 Qwen-Image-Edit」的说明。

## 凭据与存储

- 每个渠道一个凭据 ref：`WEDDING_STUDIO_SEEDREAM_API_KEY`、`WEDDING_STUDIO_COMPATIBLE_API_KEY`，通过 `ctx.credentials.set/resolve/describe/unset` 读写。
- 结果存储：`$DSH_HOME/wedding-studio/images/<uuid>.<ext>` 图片 + `<uuid>.json` 元数据（提示词、模型、比例、时间）。最多 60 条，保存后自动清理最旧记录。
- `id` 只接受 UUID 形态，图片路由不做路径拼接，避免目录穿越；历史与图片读取都要求已认证。
- 清空是 `fs.rm(images, recursive)` 后重建目录；单张删除按元数据里的 mediaType 删图片和 JSON。

## 浏览器半边

- 注册**右侧栏 tab 类型**：`ctx.sidebarRightTabs.register({ id: 'dsh-wedding-studio', kind: 'wedding-studio', keepMounted: true, guide: [...] })`，`guide[0].icon` 使用本地双环 SVG，不依赖 UI primitives。
- tab 主体注册到 `sidebar.right.pane.tab`（key = definition id，`locale: 'weddingStudio'`）；`keepMounted: true` 让切换 tab / 会话 / 收起右侧栏时保留已上传照片、参数与结果。
- 输入框入口注册到 `conversation.composer.dock`，点击 `ctx.sidebarRight.openTab('wedding-studio')`。
- 文案经 `ctx.locale.register('weddingStudio', { zh, en })` 注册；参数标签由 Host 返回双语 label，`lang` 每次渲染从 `ctx.locale.getSnapshot()` 读取。
- 样式只用 `--dsw-alias-*` / `--dsw-font-*` / `--dsw-radius-*` / `--dsw-focus-ring-*` 主题 token，组件内部渲染 `<style>`，卸载即移除。
- 图片展示直接用 `/wedding-studio/image?id=` 同源 URL（Cookie 鉴权），不再把 base64 塞进 React state；下载用 `<a download>`。

## 测试与验证

- `tests/host.test.mjs`：零依赖；用临时 `DSH_HOME` 与 mock 上游验证 8 个路由、鉴权、Key、生成请求体、落盘、历史、图片读取、单删/清空、上游错误与兼容渠道。
- `tests/ui.test.mjs`：jsdom + React 18；验证模块注册、初始渲染、上传预览、授权校验、生成、提示词预览、Key 保存、清空历史与入口胶囊。
- 两个测试都不访问网络、不需要 Key。真实主题配色、字体、深/浅色与窄宽度排版需要在运行中的 DSH Web GUI 里人工检查。

## 安全边界

- 路由复用 DSH Connection 的认证与 Host/Origin 校验，跨站页面无法直接调用。
- API Key 只在 Host 内存中读取，不进入浏览器、不写日志；错误信息会截断且不回显 Key。
- 插件不发送任何遥测；除用户配置的生图服务外没有其他出站请求（图片 URL 结果会由 Host 下载）。
- 本地结果未加密：同一台机器上能读取 `$DSH_HOME` 的进程可以读到图片；敏感场景请用「清空记录」。
