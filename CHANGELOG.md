# Changelog

## 0.2.0

- 生成结果改为 Host 落盘：保存在 `$DSH_HOME/wedding-studio/images/`，刷新或重开工作台后仍在，最多保留 60 张。
- 新增本地历史：图片经 `/wedding-studio/image` 同源读取，支持单张删除与「清空记录」（两步确认）。
- 新增「查看本次提示词」：生成前可向 Host 请求当前参数拼出的完整提示词。
- 新增模型建议下拉（Seedream 5.5 / 5.0 pro / 5.0 flash、Qwen-Image-Edit 系列）。
- 默认模型改为火山方舟 Seedream 5.5（`doubao-seedream-5-5-261028`），默认清晰度 1.5K。
- 新增错误重试、生成取消、按区域内联的错误提示、`aria-live` 状态与键盘焦点环。
- 首次未配置 Key 时自动展开设置；收起后显示「首次使用」提示。
- tab 类型声明 `keepMounted`，切换 tab / 会话时保留已上传照片与结果。
- 包名从临时本地名改为 `dsh-wedding-studio`，补充 `dsh.engines`、README、docs 与测试。
- 修复深色主题下主按钮文字对比度、徽章对比度与 12px 辅助文字对比度。
- 新增精简的 Host 路由测试（零依赖）与 jsdom UI 测试。

## 0.1.0

- 初始版本：右侧栏婚纱照工作台、输入框下方入口、双人参考图、8 组拍摄参数、Seedream 与 OpenAI 兼容渠道、API Key 存 DSH 凭据库、本地图库内存展示。
