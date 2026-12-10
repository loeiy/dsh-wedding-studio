# dsh-wedding-studio

> An AI wedding-photo workbench in the DeepSeek Harness (DSH) right sidebar: upload one portrait each of the bride and the groom, choose shot size, camera angle, outfit, lighting, scene and aspect, then generate a two-person wedding photo through a domestic image model.

The default channel is **Volcengine Ark Seedream 5.5** (synchronous API, reference images sent as base64; the upstream API accepts up to 10 references, while this plugin sends 2–3 per request: groom, bride and an optional base image). A **SiliconFlow / OpenAI-compatible** channel (for example Qwen-Image-Edit, up to 3 references) is available as a fallback. Results are stored locally and survive reloads.

- Tested with DSH `0.2.2-rc.5` (desktop / web profiles); the top-level `engines.dsh` declares `>=0.2.2-rc.5 <0.3.0`
- Plugin version: `0.3.0`
- Host routes + browser UI bundle, no third-party npm dependencies
- License: MIT

## Features

- **Two real-photo references**: the browser downscales both portraits to a 1400px long edge as JPEG, then sends them as image-to-image references; the prompt asks the model to preserve both faces, hairstyles and body types.
- **Parameterized shoots**: eight groups (shot size, camera, outfit, lighting, scene, style, aspect, resolution) plus an optional extra note.
- **Candidates**: 1–4 takes with the same parameters, generated sequentially and billed per image, so you can pick the best one.
- **Dual-model comparison**: one image from Seedream and one from the compatible channel with the same parameters, grouped into the same shoot; requires a key for both channels.
- **Scene suite**: queue up to 4 scenes in one run, one image per scene, billed per image; results carry a suite badge and the scene name.
- **Continue editing (base image)**: any stored result can be reused as "reference 3"; the prompt adds an instruction to keep the base image's composition, scene, lighting and aspect and only apply the extra notes.
- **Retake and shoots**: retaking a result appends another take to the same shoot (`shootId`); history is grouped by shoot and shows candidates/versions as "take n".
- **Favorites and filtering**: any result can be favorited (`POST /wedding-studio/favorite`); history can be filtered by all / favorites.
- **Parameter presets**: save the current eight option ids and extra note under a name in browser `localStorage`; apply or delete them later.
- **Quick tiers**: "Draft 1K" and "Final 2K" generate at 1K/2K without changing the form's resolution tier (disabled in suite or compare mode).
- **Output-size hint**: for Seedream the workbench shows the real pixel size for the current aspect × tier (for example 2K 3:4 = 1776×2368); the compatible channel shows "decided by the channel".
- **Recoverable failures**: the Host returns structured error codes (`person` / `auth` / `rate` / `timeout` / `network` / `config` / `upstream` and a few others); real-person moderation rejections offer "switch channel and retry", a failed multi-image queue retries only the remaining runs, and a running generation can be canceled.
- **Prompt preview**: expand "View this prompt" before generating to check the assembled prompt (including the base-image instruction).
- **Local history**: results are written under `$DSH_HOME/wedding-studio/images/` and can be downloaded, copied as prompt, favorited, continued, retaken, deleted one by one or cleared; they survive reloads (the newest 60 are kept, plus favorites and records still referenced by others).
- **Key safety**: API keys live in the local DSH credential store (`$DSH_HOME/.credentials.yaml`), never in configuration, the browser or `localStorage`.
- **Result-URL safety**: when an upstream returns an image URL, the Host downloads it only behind HTTPS-only, no-redirect, public-address, image-type and byte-cap guards. Seedream is asked for `b64_json` and normally never goes through URL download; URL results from the compatible channel do.
- **Consent notice and review-risk disclosure**: the consent checkbox is required, and the UI states that the provider may reject real-person references and that AI-composited results may differ from the real people.
- **Chinese and English UI copy**.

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
3. Upload the groom and bride portraits, confirm the consent checkbox, choose parameters (add extra notes if needed) and click **Generate wedding photo**.
4. Results appear under **Results**, grouped by shoot: download, copy the prompt, favorite, continue editing, retake or delete them. History survives reloads.

### Recommended workflow

1. **Draft 1K**: use "Draft 1K" to cheaply check composition, outfit and scene (the form tier is left unchanged).
2. **Candidates**: set the candidate count to 2–4 and compare takes with the same parameters.
3. **Compare**: if real-person review is likely to block one channel, turn on "Compare two models" and pick between Seedream and the compatible channel.
4. **Suite**: once the scene direction is settled, queue up to 4 scenes in one run.
5. **Continue editing**: click "Continue editing" on a result to send it back as reference 3 and change only what the extra notes say (weather, props, expression…).
6. **Favorites**: star the keepers and filter the history to favorites.
7. **Presets**: save frequently used parameter combinations and re-apply them in one click.
8. **Final 2K**: generate the final resolution with "Final 2K" once you are happy.

See [docs/USAGE.md](docs/USAGE.md) for details.

## Providers

| Channel | Base URL | Default model | References | Notes |
|---|---|---|---|---|
| Volcengine Ark Seedream (default) | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seedream-5-5-261028` | upstream API accepts up to 10; this plugin sends 2–3 | Official synchronous API, always requests `b64_json`; create the key in the Volcengine console |
| SiliconFlow / OpenAI-compatible | `https://api.siliconflow.cn/v1` | `Qwen/Qwen-Image-Edit-2509` | `image` / `image2` / `image3`, up to 3 | OpenAI-compatible JSON edit request; output size is decided by the channel; usable as a fallback when Seedream rejects real-person references |

The model field accepts manual input and the settings panel offers suggestions (the compatible channel only works with models that implement the `image` / `image2` / `image3` reference-edit protocol). Cost estimates, provider comparison and real-person review notes: [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Privacy

- Reference photos and prompts are sent only to the image service you configure; the plugin sends no telemetry.
- API keys are stored in the local DSH credential store. Results are stored unencrypted on this machine under `$DSH_HOME/wedding-studio/images/` (image + metadata JSON); the workbench can delete them.
- When an upstream returns a result image URL (mostly on compatible channels), the Host downloads it only behind the guards: HTTPS only, no redirects, no credentials in the URL, all DNS answers public, image content type and a 24 MiB byte cap. Otherwise the download is refused with an error code.
- Parameter presets live only in browser `localStorage`. Use only photos of yourself or with permission from both people; the provider may reject real-person references.

## Limitations

- One image per request; "candidates / compare / suite" are multiple requests queued **sequentially** by the browser, not one batched request. At most 4 candidates and 4 suite scenes, and no cross-provider batch generation.
- The compatible channel is not sent a `size` parameter: the aspect only appears in the prompt and the resolution tier only affects Seedream, so "Draft 1K / Final 2K" do not change the actual pixels on the compatible channel; output size is decided by the channel.
- Comparison mode requires API keys for both channels; with only one key the UI asks you to fill in the other.
- Likeness and review outcomes depend on the model and the platform policy; no guarantee of a perfect match. The plugin only offers readable errors and "switch channel and retry"; it does not change moderation results.
- Reusing a base image requires that stored result to still be on disk; when it is gone the Host refuses the request with `missing_base` and the workbench clears the base image automatically. At most 3 references per request (groom + bride + base image).
- History is local to the profile (the newest 60 results, plus favorites and records still referenced by others), not synced across devices. Presets are browser-local and lost when the browser storage is cleared.
- The result-URL guard resolves and validates every DNS answer before downloading but does not pin the validated address into the connection: a DNS-rebinding TOCTOU remains theoretically possible. It is a low risk for local personal use; add egress restrictions in untrusted networks.
- No proxy, no private deployment, no ComfyUI, no subscription login and no reverse-engineered web APIs; only public domestic provider APIs.
- Built against DSH `0.2.2-rc.5`; newer major releases may need sidebar API updates.

## Development

```bash
npm run check        # node --check on the four source files
npm test             # Host route tests (zero dependencies, mocked upstream)
npm run test:unit    # prompt / providers / security-guard unit tests (zero dependencies)
npm run test:ui      # installs tests/ deps, then runs the jsdom + React 18 UI test
npm run test:all     # runs all of the above in order
```

`test:ui` first runs `npm --prefix tests ci` to install the test-only dependencies (jsdom / React); they are not part of the plugin bundle. `.github/workflows/ci.yml` runs the full syntax check, both zero-dependency test files and the UI test on `ubuntu-latest` and `windows-latest` with Node 22.

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Changelog: [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
