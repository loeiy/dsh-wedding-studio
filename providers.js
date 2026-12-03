/**
 * Image providers for the wedding studio.
 *
 * v1 targets Volcengine Ark Seedream (the domestic model recommended for
 * realistic two-person reference edits). A second, deliberately narrow
 * OpenAI-compatible channel covers SiliconFlow-style relays that take an
 * `image`/`image2` JSON body.
 */

/** Default Volcengine Ark API base URL. */
export const DEFAULT_SEEDREAM_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';

/**
 * Default Seedream model: Seedream 5.5 on Volcengine Ark. The model field in
 * the panel overrides it (5.0 pro is `doubao-seedream-5-0-pro-260628`).
 */
export const DEFAULT_SEEDREAM_MODEL = 'doubao-seedream-5-5-261028';

/** Default compatible-channel base URL is empty: the user supplies it. */
export const DEFAULT_COMPATIBLE_BASE_URL = '';

/** Default compatible model (SiliconFlow's multi-reference edit model). */
export const DEFAULT_COMPATIBLE_MODEL = 'Qwen/Qwen-Image-Edit-2509';

/** Seedream 5.0 pro / flash / 5.5 official tier × ratio pixel table. */
const SEEDREAM_SIZE_TABLE = {
  '1:1': { '1K': '1024x1024', '1.5K': '1536x1536', '2K': '2048x2048' },
  '4:3': { '1K': '1152x864', '1.5K': '1792x1344', '2K': '2368x1776' },
  '3:4': { '1K': '864x1152', '1.5K': '1344x1792', '2K': '1776x2368' },
  '16:9': { '1K': '1424x800', '1.5K': '2048x1152', '2K': '2816x1584' },
  '9:16': { '1K': '800x1424', '1.5K': '1152x2048', '2K': '1584x2816' },
  '3:2': { '1K': '1248x832', '1.5K': '1872x1248', '2K': '2496x1664' },
  '2:3': { '1K': '832x1248', '1.5K': '1248x1872', '2K': '1664x2496' },
};

/** Resolve the Seedream `size` string for a ratio and a supported tier. */
export function seedreamSize(aspect, tier) {
  const row = SEEDREAM_SIZE_TABLE[aspect] ?? SEEDREAM_SIZE_TABLE['3:4'];
  return row[tier] ?? row['2K'];
}

/** The provider ids the panel offers, with their defaults and credential references. */
export const PROVIDERS = {
  seedream: {
    id: 'seedream',
    zh: '火山方舟 Seedream',
    en: 'Volcengine Ark Seedream',
    credentialRef: 'WEDDING_STUDIO_SEEDREAM_API_KEY',
    defaultBaseURL: DEFAULT_SEEDREAM_BASE_URL,
    defaultModel: DEFAULT_SEEDREAM_MODEL,
    docURL: 'https://console.volcengine.com/ark',
    modelOptions: [
      'doubao-seedream-5-5-261028',
      'doubao-seedream-5-0-pro-260628',
      'doubao-seedream-5-0-flash-260915',
    ],
    hint: {
      zh: '在火山方舟控制台开通「图片生成」并创建 API Key；模型默认 doubao-seedream-5-5-261028，可在上面替换。',
      en: 'Enable image generation in the Volcengine Ark console and create an API key. The default model is doubao-seedream-5-5-261028 and can be replaced above.',
    },
  },
  compatible: {
    id: 'compatible',
    zh: '硅基流动 / OpenAI 兼容渠道',
    en: 'SiliconFlow / OpenAI-compatible',
    credentialRef: 'WEDDING_STUDIO_COMPATIBLE_API_KEY',
    defaultBaseURL: 'https://api.siliconflow.cn/v1',
    defaultModel: DEFAULT_COMPATIBLE_MODEL,
    docURL: 'https://www.siliconflow.cn',
    modelOptions: [
      'Qwen/Qwen-Image-Edit-2509',
      'Qwen/Qwen-Image-Edit',
      'MiniMax/MiniMax-H3-Image',
    ],
    hint: {
      zh: '接口地址默认 https://api.siliconflow.cn/v1，模型建议 Qwen/Qwen-Image-Edit-2509（最多三张参考图），Key 用硅基流动的 API Key。',
      en: 'Base URL defaults to https://api.siliconflow.cn/v1; use Qwen/Qwen-Image-Edit-2509 (up to three references) and your SiliconFlow API key.',
    },
  },
};

/** Resolve a provider id or fall back to Seedream. */
export function resolveProvider(id) {
  return PROVIDERS[id] ?? PROVIDERS.seedream;
}

/** Provider list for the panel. */
export function providerCatalog() {
  return Object.values(PROVIDERS).map(({ id, zh, en, defaultBaseURL, defaultModel, docURL, hint, modelOptions }) => ({
    id,
    label: { zh, en },
    defaultBaseURL,
    defaultModel,
    docURL,
    hint,
    modelOptions: modelOptions ?? [],
  }));
}

/** Media type from a data-URL prefix or a response content type. */
function mediaTypeOf(value) {
  const type = String(value ?? '').split(';', 1)[0].trim().toLowerCase();
  return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type) ? type : undefined;
}

/** Sniff an image media type from magic bytes (Ark omits mime_type). */
function sniffMediaType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF'
    && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP') return 'image/webp';
  if (bytes.length >= 4 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'GIF8') return 'image/gif';
  return undefined;
}

/** Read a fetch response body with a hard byte cap. */
async function readBoundedBytes(response, maxBytes) {
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) throw new Error(`图片响应超过 ${String(maxBytes)} 字节上限`);
      chunks.push(next.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}

/** Download the first image byte payload from a provider result envelope. */
async function firstImage(payload, signal, maxBytes) {
  const candidates = [];
  if (payload !== null && typeof payload === 'object') {
    const record = payload;
    if (Array.isArray(record.data)) candidates.push(...record.data);
    if (Array.isArray(record.images)) candidates.push(...record.images);
    if (Array.isArray(record.output)) candidates.push(...record.output);
  }
  for (const candidate of candidates) {
    if (candidate === null || typeof candidate !== 'object') continue;
    const item = candidate;
    const b64 = typeof item.b64_json === 'string' && item.b64_json.length > 0 ? item.b64_json : undefined;
    if (b64 !== undefined) {
      const bytes = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
      if (bytes.length === 0) continue;
      return { bytes: new Uint8Array(bytes), mediaType: sniffMediaType(bytes) ?? mediaTypeOf(item.mime_type) ?? 'image/png' };
    }
    const url = typeof item.url === 'string' && item.url.length > 0 ? item.url : undefined;
    if (url !== undefined) {
      const response = await fetch(url, { redirect: 'follow', signal });
      if (!response.ok) throw new Error(`下载生成图片失败（HTTP ${String(response.status)}）`);
      const bytes = await readBoundedBytes(response, maxBytes);
      return { bytes, mediaType: sniffMediaType(bytes) ?? mediaTypeOf(response.headers.get('content-type')) ?? 'image/png' };
    }
  }
  throw new Error('生图服务没有返回图片');
}

/** Extract a provider error message from a non-OK response body. */
function providerError(status, text) {
  let detail = '';
  try {
    const parsed = JSON.parse(text);
    const error = parsed?.error;
    detail = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : typeof parsed?.message === 'string' ? parsed.message : '';
  } catch {
    detail = text;
  }
  detail = detail.replace(/\s+/g, ' ').trim().slice(0, 400);
  const message = `生图服务返回 HTTP ${String(status)}${detail.length > 0 ? `：${detail}` : ''}`;
  // Ark runs a real-person detection pass; explain the usual remedy instead of
  // leaving the raw provider code as the only hint.
  if (/PrivacyInformation|SensitiveContent|Risk\s*Not\s*Pass|真人|敏感/i.test(detail)) {
    return `${message}。参考图可能被判定为含真人或敏感内容：请更换照片，或改用「OpenAI 兼容渠道」里的 Qwen-Image-Edit 等模型`;
  }
  return message;
}

/** Generate through Volcengine Ark's Seedream image API with two reference images. */
async function generateSeedream({ apiKey, baseURL, model, prompt, refs, aspect, tier, signal, maxBytes }) {
  const endpoint = new URL('images/generations', baseURL.endsWith('/') ? baseURL : `${baseURL}/`);
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      image: refs,
      size: seedreamSize(aspect, tier),
      response_format: 'b64_json',
      watermark: false,
    }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(providerError(response.status, text));
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('生图服务返回了无法解析的 JSON');
  }
  return firstImage(payload, signal, maxBytes);
}

/**
 * Generate through a SiliconFlow-style OpenAI-compatible channel: the JSON
 * `images/generations` body carries the prompts and up to three reference
 * images as `image`, `image2`, `image3`.
 */
async function generateCompatible({ apiKey, baseURL, model, prompt, refs, signal, maxBytes }) {
  if (baseURL.trim().length === 0) throw new Error('请先在右上角「设置」里填写兼容渠道的接口地址，例如 https://api.siliconflow.cn/v1');
  const endpoint = new URL('images/generations', baseURL.endsWith('/') ? baseURL : `${baseURL}/`);
  const body = { model, prompt, image: refs[0] };
  if (refs[1] !== undefined) body.image2 = refs[1];
  if (refs[2] !== undefined) body.image3 = refs[2];
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(providerError(response.status, text));
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('生图服务返回了无法解析的 JSON');
  }
  return firstImage(payload, signal, maxBytes);
}

/**
 * Generate one wedding image.
 *
 * @param {object} input - provider id, resolved API key, base URL, model, prompt, reference data URLs, ratio, tier, abort signal and byte cap.
 * @returns {Promise<{bytes: Uint8Array, mediaType: string}>} image bytes and media type.
 */
export async function generateImage(input) {
  if (input.provider === 'compatible') return generateCompatible(input);
  return generateSeedream(input);
}
