# 测试

这两个脚本只在开发时使用，**不参与插件打包**（根目录 `package.json` 的 `files` 不包含 `tests`）。

## Host 路由测试（零依赖）

```bash
node tests/host.test.mjs
```

会用临时 `DSH_HOME` 跑通参数目录、提示词预览、路由鉴权、Key 保存/状态、生成（mock 上游）、落盘、历史、图片读取、删除/清空、上游错误与兼容渠道请求体。

## 浏览器半边测试（需要 React + jsdom）

```bash
cd tests
npm install
node ui.test.mjs
```

在 jsdom + React 18 里加载 `client.js`，mock Host 路由，验证：初始渲染、8 个参数下拉、上传两张参考图、授权校验、生成并显示结果、提示词预览、设置面板保存 Key、清空历史入口、输入框下方的「婚纱照」入口。

## 说明

- 两个测试都不访问网络、不调用真实生图 API，不需要任何 Key。
- UI 测试只能验证逻辑与 DOM，验证不了真实主题配色、字体与实际窗口宽度下的排版；这些需要在运行中的 DSH Web GUI 里人工检查。
