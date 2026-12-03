# dsh-wedding-studio

> DeepSeek Harness（DSH）右侧栏里的 AI 婚纱照工作台：上传新郎、新娘各一张真人头像照片，选择景别、机位、穿搭、光影、场景与画幅，一键通过**国内生图模型**生成双人婚纱照。

插件默认走**火山方舟 Seedream 5.5**（同步 API、参考图直接 base64、最多 10 张），也支持**硅基流动 / OpenAI 兼容渠道**（如 Qwen-Image-Edit 系列）作为备选。生成结果保存在本机，刷新或重开工作台仍在。

- 适配版本：DeepSeek Harness `0.2.2-rc.5`（desktop / web profile）
- 插件形态：Host 路由 + 浏览器 UI 的本地 bundle，无第三方 npm 依赖
- 许可证：MIT

## 功能

- **两张真人参考图**：浏览器本地压缩到长边 1400px 的 JPEG，再作为图生图参考发给生图服务；提示词要求保持两位人物的面孔、发型与体型。
- **参数化拍摄**：景别、机位、穿搭、光影、场景、风格、画幅、清晰度共 8 组参数，外加一句可选补充要求。
- **提示词预览**：生成前可展开「查看本次提示词」，确认拼装结果。
- **本地历史**：生成结果写入本机 `$DSH_HOME/wedding-studio/images/`，可下载、复制提示词、单张删除或一键清空；刷新页面、重开工作台后仍在（最多保留 60 张）。
- **失败可恢复**：超时可取消；错误信息按区域内联显示，可一键重试或跳转设置。
- **Key 安全**：API Key 通过 DSH 凭据服务保存在本机 `$DSH_HOME/.credentials.yaml`，不写入配置、不回显到浏览器。
- **合规提示**：必须勾选「本人或已获授权」才能生成；界面明确提示平台可能拒绝真人参考图、AI 合成结果可能与本人存在差异。
- **中英双语**：界面文案与插件元数据提供 `zh` / `en` 两套。

## 安装

要求：DSH `0.2.2-rc.5`，profile 为 `desktop`（默认桌面端）或 `web`。

### 方式一：本地目录安装（开发 / 自用）

```bash
# 在 DSH 的 profile 里安装本地目录（把路径换成你 clone 下来的目录）
dsh plugin --profile desktop add link:/path/to/dsh-wedding-studio
```

也可以在 DSH 的 **Plugins** 面板里用 **Add plugin** 选择本目录安装，安装后重启 DSH。

### 方式二：从 GitHub 安装

```bash
dsh plugin --profile desktop add github:<your-github-user>/dsh-wedding-studio
```

安装完成后重启 DSH，或刷新 Web GUI 页面。

## 使用

1. 打开右侧栏：点击会话右上角的右侧栏展开按钮，在引导页点「婚纱照工作台」；或点输入框下方的「婚纱照」小胶囊。
2. 首次使用会自动展开「接口设置」：选择渠道 → 填 API Key → 保存（显示「Key 已配置」）。
3. 上传新郎、新娘两张照片 → 勾选授权 → 选参数 → 点「一键生成婚纱照」（20–60 秒）。
4. 结果出现在「生成结果」区，可下载、复制本次提示词或删除；刷新后历史仍在。

详细参数说明、提示词技巧与排错见 [docs/USAGE.md](docs/USAGE.md)。

## 生图渠道配置

| 渠道 | 接口地址 | 默认模型 | 说明 |
|---|---|---|---|
| 火山方舟 Seedream（默认） | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seedream-5-5-261028` | 官方同步 API；Key 在火山引擎控制台创建 |
| 硅基流动 / OpenAI 兼容 | `https://api.siliconflow.cn/v1` | `Qwen/Qwen-Image-Edit-2509` | OpenAI 兼容 JSON 编辑请求；可作为真人审核被拒时的备选 |

模型字段支持手动输入，设置里有模型建议下拉。成本参考、渠道对比与真人审核注意事项见 [docs/PROVIDERS.md](docs/PROVIDERS.md)。

## 数据与隐私

- 参考照片与提示词只发送给你配置的生图服务（火山方舟或兼容渠道），插件不上报任何其他数据。
- API Key 保存在本机 DSH 凭据库；生成结果保存在本机 `$DSH_HOME/wedding-studio/images/`（图片 + 元数据 JSON），不加密。
- 工作台内有「清空记录」与单张「删除」，用于清理本机结果。
- 请只使用本人或已获得两位当事人授权的照片；平台可能因真人参考图拒绝生成。

## 已知限制

- 一次请求生成一张图；未接入批量生成、ComfyUI、订阅登录或即梦官方异步接口。
- 真人相似度取决于所选模型与审核策略，不承诺「与本人完全一致」。
- 结果按 profile 保存在本机，不跨设备同步。
- UI 在 DSH 0.2.2-rc.5 上开发验证；升级 DSH 大版本后可能需要适配侧栏插槽 API。

## 开发

```bash
# Host 路由测试（零依赖）
node tests/host.test.mjs

# 浏览器半边测试（jsdom + React 18）
cd tests
npm install
node ui.test.mjs
```

目录结构：

```
dsh-wedding-studio/
├── index.js          # Host 半边：路由、凭据、生成、本地历史
├── providers.js      # Seedream / OpenAI 兼容渠道的请求适配
├── prompt.js         # 参数目录与提示词拼装
├── client.js         # 浏览器半边：侧栏工作台、入口、样式
├── cordis.patch.yml  # bundle patch（插入 wedding-studio 行）
├── locale/           # 插件元数据（zh / en）
├── icon.svg          # 双环图标
├── docs/             # 使用、架构、渠道文档
└── tests/            # Host 路由测试与 jsdom UI 测试
```

实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 文档索引

- [使用指南](docs/USAGE.md)
- [架构与接口](docs/ARCHITECTURE.md)
- [渠道对比与成本](docs/PROVIDERS.md)
- [更新日志](CHANGELOG.md)

## License

[MIT](LICENSE)
