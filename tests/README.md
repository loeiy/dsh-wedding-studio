# 测试

这些脚本只在开发时使用，**不参与插件打包**（根目录 `package.json` 的 `files` 不包含 `tests`）。

## 零依赖测试（Host + 纯函数）

```bash
node tests/host.test.mjs   # 9 条 Host 路由、mock 上游、垫图、收藏、结果 URL 安全、错误分类
node tests/unit.test.mjs   # 提示词拼装、参数归一化、尺寸表、错误码、下载守卫、magic bytes
```

- `host.test.mjs`：用临时 `DSH_HOME` 与 mock 上游跑通参数目录、提示词预览、鉴权、Key 保存/状态、生成（b64）、落盘、历史、收藏、单删/清空、垫图（参考图 3）、上游错误与结果 URL 守卫。
- `unit.test.mjs`：不启动 Host，直接 import `prompt.js` / `providers.js`，验证确定性提示词、选项回退、Seedream 像素表、私有地址判定、HTTPS/重定向/内容类型守卫、错误码映射与参考图数量校验。

## 浏览器半边测试（需要 React + jsdom）

```bash
cd tests
npm install
node ui.test.mjs
```

在 jsdom + React 18 里加载 `client.js`，mock Host 路由，验证：初始渲染（首次引导、像素/成本/耗时提示）、上传两张参考图、授权校验、设置与 Key 保存、单张/多候选生成与拍摄组、收藏筛选下版号保持、套系场景、双模型对比、继续编辑（垫图）、重拍、收藏与筛选、参数预设保存/套用/导出/导入、试拍/成片快捷项、真人审核失败后的换渠道重试、提示词预览、清空历史与输入框入口，以及刷新后无照片点重拍只提示不请求。

## 说明

- 三个测试都不访问网络、不调用真实生图 API，不需要任何 Key。
- UI 测试只能验证逻辑与 DOM，验证不了真实主题配色、字体与实际窗口宽度下的排版；这些需要在运行中的 DSH Web GUI 里人工检查。
