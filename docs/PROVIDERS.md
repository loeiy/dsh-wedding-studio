# 渠道对比与成本

> 数据整理于 2026-12，价格与限流以各平台控制台为准。这里只比较「官方 API」；聚合平台上的同名模型可能是转售或逆向接口，不建议用于生产。

## 为什么默认选火山方舟 Seedream 5.5

| 维度 | 火山方舟 Seedream 5.5 | 即梦AI-图片生成（官方通道） |
|---|---|---|
| 官方 API | ✅ `POST /api/v3/images/generations`，一个请求同步返回 | ✅ 但走火山引擎「智能视觉 / 即梦AI」企业通道，AK/SK + 异步提交 + 轮询 |
| 参考图 | `image` 字段：单张字符串或数组，最多 10 张；支持公网 URL 或 `data:image/...;base64` | `image_urls` 数组，最多 10~14 张，**只收公网 URL** |
| 并发 | 默认 50 IPM | 默认并发 1~2，可付费增购 |
| 价格 | 输入图 0.05 元/张；输出按像素 0.13 / 0.23 / 0.52 元/张 | 约 0.22 元/张（以控制台为准） |
| 写实能力 | 2026-11 新旗舰，支持 1K/1.5K/2K（16:9 可到 4K） | 基于 Seedream 4.0 的人像写真特调，支持到 4K |
| 接入成本 | 低：一个 POST + API Key | 高：签名/异步/需要先把参考图传成公网 URL |
| 适合本插件 | ✅ 主通道 | ⚠️ 后续可做「4K 人像专线」，当前未接入 |

**结论**：主通道用 Seedream 5.5。即梦的“消费级 App/网页”没有独立公开 API，网页版接口的逆向方案违反 ToS 且没有 SLA，不建议接入。

## 价格与清晰度

Seedream 5.5 按「输出像素」计价，输入参考图另计 0.05 元/张。本插件映射的常用档位：

| 画幅 | 1.5K（推荐候选） | 2K（成片） |
|---|---|---|
| 3:4 | 1344×1792（2.41M px） | 1776×2368（4.21M px） |
| 9:16 | 1152×2048 | 1584×2816 |
| 1:1 | 1536×1536 | 2048×2048 |
| 16:9 | 2048×1152 | 2816×1584 |

两张参考图时的单张成本：**1.5K ≈ 0.23 元**，**2K ≈ 0.33 元**（0.05×2 + 输出费）。一套流程「4 张 1.5K 候选 + 1 张 2K 成片」约 1.2~1.5 元。

## 真人参考图的审核风险

- 火山方舟有独立的真人检测，常见错误码包含 `InputImageSensitiveContentDetected.PrivacyInformation`（“输入图片可能包含真人，请您更换后重试”）；平台肖像规则要求素材有合法授权。
- 官方**没有公开**真人与双人同框的拦截率，也没有承诺“上传本人照片一定通过”。上线前建议用真实样本做小批量灰度测试。
- 本插件要求勾选「本人或已获授权」，并在错误里给出可读建议；这是合规提示，不改变平台审核结果。

## 备选：硅基流动 / OpenAI 兼容渠道

当 Seedream 对真人参考图拦截率过高时，切到兼容渠道：

| 项目 | 建议值 |
|---|---|
| 接口地址 | `https://api.siliconflow.cn/v1` |
| 模型 | `Qwen/Qwen-Image-Edit-2509`（最多三张参考图；也可用 `Qwen/Qwen-Image-Edit`） |
| 请求格式 | JSON `POST /images/generations`，参考图放在 `image` / `image2` / `image3` |
| 参考价 | 约 0.2 元/张（以硅基流动控制台为准） |

其他 OpenAI 兼容中转若实现同一 JSON 编辑协议也可以填；如果它只支持 multipart 的 `/images/edits`，当前插件不兼容。

## 为什么不接即梦

即梦官方接口需要「异步提交 + 轮询 + 参考图公网 URL」，还要处理 AK/SK 签名或 API Key 鉴权；对“桌面侧栏、本机两张照片、一次出图”的场景来说复杂度和延迟都更高。若后续要接，建议作为独立 Provider 加在 `providers.js`，默认仍保持 Seedream。

## 参考链接

- Seedream 5.5 教程：<https://docs.volcengine.com/docs/ark/seedream-5-5?lang=zh>
- 图片生成 API：<https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh>
- 模型价格：<https://docs.volcengine.com/docs/ark/model-pricing?lang=zh>
- 错误码：<https://docs.volcengine.com/docs/ark/error-codes?lang=zh>
- 即梦AI 产品介绍：<https://docs.volcengine.com/docs/jimeng-ai/product-overview?lang=zh>
- 即梦图片生成 4.6 接口：<https://docs.volcengine.com/docs/jimeng-ai/jimeng-ai-image-generation-46-interface-documentation?lang=zh>
- Qwen-Image-Edit API：<https://help.aliyun.com/zh/model-studio/qwen-image-edit-api>
- 硅基流动：<https://www.siliconflow.cn>
