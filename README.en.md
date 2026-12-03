# dsh-wedding-studio

> An AI wedding-photo workbench in the DeepSeek Harness (DSH) right sidebar: upload one portrait each of the bride and the groom, choose shot size, camera angle, outfit, lighting, scene and aspect, then generate a two-person wedding photo through a domestic image model.

The default channel is **Volcengine Ark Seedream 5.5** (synchronous API, base64 reference images, up to 10 references). A **SiliconFlow / OpenAI-compatible** channel (for example Qwen-Image-Edit) is available as a fallback.

- Tested with DSH `0.2.2-rc.5` (desktop / web profile)
- Host routes + browser UI bundle, no third-party npm dependencies
- License: MIT

## Features

- Two real-photo reference images, downscaled and compressed in the browser before upload.
- Eight parameter groups: shot size, camera, outfit, lighting, scene, style, aspect and resolution, plus an optional extra note.
- Prompt preview before generating.
- Local history under `$DSH_HOME/wedding-studio/images/`: download, copy prompt, delete one or clear all; survives reloads (up to 60 results).
- Cancellable generation, inline validation errors, one-click retry.
- API keys are stored in the local DSH credential store, never in configuration or the browser.
- Consent notice and review-risk disclosure before generating.
- Chinese and English UI copy.

## Install

Requires DSH `0.2.2-rc.5` and a `desktop` (or `web`) profile.

```bash
# local directory
dsh plugin --profile desktop add link:/path/to/dsh-wedding-studio

# or from GitHub
dsh plugin --profile desktop add github:<your-github-user>/dsh-wedding-studio
```

Restart DSH (or refresh the Web GUI) after installing.

## Use

1. Open the right sidebar guide card **Wedding studio**, or the **Wedding** pill under the composer.
2. On first run, API settings open automatically: pick a channel, paste the API key, save.
3. Upload the groom and bride portraits, confirm the consent checkbox, choose parameters and click **Generate wedding photo** (usually 20–60 s).
4. Results appear under **Results**; download, copy the prompt, or delete them. History survives reloads.

See [docs/USAGE.md](docs/USAGE.md) for details.

## Providers

| Channel | Base URL | Default model |
|---|---|---|
| Volcengine Ark Seedream (default) | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seedream-5-5-261028` |
| SiliconFlow / OpenAI-compatible | `https://api.siliconflow.cn/v1` | `Qwen/Qwen-Image-Edit-2509` |

Cost estimates, provider comparison and real-person review notes: [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Privacy

Reference photos and prompts are sent only to the image service you configure. Results are stored unencrypted on this machine under `$DSH_HOME/wedding-studio/images/`; the workbench can delete them. Use only photos of yourself or with permission from both people; the provider may reject real-person references.

## Limitations

- One image per request; no batch generation, ComfyUI, subscription login or the async Jimeng API.
- Likeness depends on the model and its review policy; no guarantee of a perfect match.
- History is local to the profile, not synced across devices.
- Built against DSH 0.2.2-rc.5; newer major releases may need sidebar API updates.

## Development

```bash
node tests/host.test.mjs          # host routes, zero dependencies
cd tests && npm install && node ui.test.mjs   # jsdom + React UI tests
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Changelog: [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
