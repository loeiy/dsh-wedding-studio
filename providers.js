/**
 * Image providers for the wedding studio.
 *
 * v1 targeted Volcengine Ark Seedream (the domestic model recommended for
 * realistic two-person reference edits) plus a narrow OpenAI-compatible
 * channel for SiliconFlow-style relays that accept an `image`/`image2`/
 * `image3` JSON body.
 *
 * v0.3.0 keeps the same two provider families but grows them into explicit
 * capabilities (how many references a channel accepts, whether it can take a
 * base image, which ratios/tiers are advertised) and adds:
 *   - structured provider errors so the workbench can offer "switch channel
 *     and retry" for real-person moderation rejections;
 *   - a guarded result-URL downloader (HTTPS only, no redirects, public
 *     destinations only, byte cap, magic-byte sniff) instead of following
 *     whatever URL a provider returns.
 *
 * No proxy support and no local/private deployment: this plugin only talks to
 * public domestic image APIs directly from the DSH Host.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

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

/** Reference-count ceiling shared by both providers (groom + bride + base). */
export const MAX_REFERENCES = 3;

/** Largest JSON envelope accepted from an upstream image service. */
const MAX_PROVIDER_JSON_BYTES = 32 * 1024 * 1024;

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

/** Reference to the size table so the browser can show the real pixels. */
export { SEEDREAM_SIZE_TABLE };

/** Resolve the Seedream `size` string for a ratio and a supported tier. */
export function seedreamSize(aspect, tier) {
  const row = SEEDREAM_SIZE_TABLE[aspect] ?? SEEDREAM_SIZE_TABLE['3:4'];
  return row[tier] ?? row['2K'];
}

/** Pixel dimensions for one provider/ratio/tier, or `undefined` when numeric. */
export function pixelsFor(providerId, aspect, tier) {
  if (providerId !== 'seedream') return undefined;
  return seedreamSize(aspect, tier);
}

/** The provider ids the panel offers, with capabilities and credential refs. */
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
    capabilities: {
      maxRefs: 3,
      baseImage: true,
      tiers: ['1K', '1.5K', '2K'],
      aspects: Object.keys(SEEDREAM_SIZE_TABLE),
      showsPixels: true,
    },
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
    capabilities: {
      maxRefs: 3,
      baseImage: true,
      tiers: ['1K', '1.5K', '2K'],
      aspects: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'],
      showsPixels: false,
    },
    hint: {
      zh: '接口地址默认 https://api.siliconflow.cn/v1，模型建议 Qwen/Qwen-Image-Edit-2509（最多三张参考图），Key 用硅基流动的 API Key。',
      en: 'Base URL defaults to https://api.siliconflow.cn/v1; use Qwen/Qwen-Image-Edit-2509 (up to three references) and your SiliconFlow API key.',
    },
  },
};

/** Resolve a provider id or fall back to Seedream. */
export function resolveProvider(id) {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : PROVIDERS.seedream;
}

/** Provider list for the panel. */
export function providerCatalog() {
  return Object.values(PROVIDERS).map(({ id, zh, en, defaultBaseURL, defaultModel, docURL, hint, modelOptions, capabilities }) => ({
    id,
    label: { zh, en },
    defaultBaseURL,
    defaultModel,
    docURL,
    hint,
    modelOptions: modelOptions ?? [],
    capabilities,
  }));
}

/**
 * A user-readable generation failure with a stable code the workbench can act
 * on (auth / rate / person / config / upstream / timeout / network).
 */
export class ProviderError extends Error {
  /**
   * @param {string} message - already localized Chinese message for the panel.
   * @param {{ code?: string, suggestion?: string, retryProvider?: string, status?: number, detail?: string }} [info]
   */
  constructor(message, info = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = info.code ?? 'unknown';
    this.suggestion = info.suggestion ?? '';
    this.retryProvider = info.retryProvider;
    this.status = info.status;
    this.detail = info.detail ?? '';
  }
}

/** Whether upstream error text looks like a real-person / sensitive-content block. */
function looksLikePersonBlock(detail) {
  return /PrivacyInformation|SensitiveContent|Risk\s*Not\s*Pass|真人|敏感|审核|内容安全|不合规/i.test(detail);
}

/**
 * Classify a non-OK upstream response into a ProviderError.
 *
 * @param {number} status - HTTP status from the image service.
 * @param {string} text - raw response body.
 */
export function providerError(status, text) {
  let detail = '';
  try {
    const parsed = JSON.parse(text);
    const error = parsed?.error;
    detail = typeof error === 'string'
      ? error
      : typeof error?.message === 'string'
        ? error.message
        : typeof parsed?.message === 'string'
          ? parsed.message
          : '';
  } catch {
    detail = text;
  }
  detail = String(detail).replace(/\s+/g, ' ').trim().slice(0, 400);
  const base = `生图服务返回 HTTP ${String(status)}${detail.length > 0 ? `：${detail}` : ''}`;
  if (looksLikePersonBlock(detail)) {
    return new ProviderError(`${base}。参考图可能被判定为含真人或敏感内容：请更换照片，或改用「OpenAI 兼容渠道」里的 Qwen-Image-Edit 等模型`, {
      code: 'person',
      suggestion: '更换正面清晰照片，或切换到另一渠道重试',
      retryProvider: 'compatible',
      status,
      detail,
    });
  }
  if (status === 401 || status === 403) {
    return new ProviderError(`${base}。API Key 无效、权限不足或未开通图片生成`, { code: 'auth', suggestion: '检查 API Key 与开通状态', status, detail });
  }
  if (status === 429) {
    return new ProviderError(`${base}。触发限流，请稍后重试或降低生成频率`, { code: 'rate', suggestion: '稍后重试', status, detail });
  }
  if (status >= 500) {
    return new ProviderError(`${base}。生图服务暂时不可用，请稍后重试`, { code: 'upstream', suggestion: '稍后重试', status, detail });
  }
  return new ProviderError(base, { code: 'upstream', suggestion: '检查参数、模型名与额度后重试', status, detail });
}

/** Media type from a data-URL prefix or a response content type. */
function mediaTypeOf(value) {
  const type = String(value ?? '').split(';', 1)[0].trim().toLowerCase();
  return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type) ? type : undefined;
}

/** Sniff an image media type from magic bytes (Ark omits mime_type). */
export function sniffMediaType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF'
    && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP') return 'image/webp';
  if (bytes.length >= 4 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'GIF8') return 'image/gif';
  return undefined;
}

/** Read a fetch response body as UTF-8 text with a hard byte cap. */
async function readBoundedText(response, maxBytes) {
  if (response.body === null || typeof response.body?.getReader !== 'function') {
    const text = typeof response.text === 'function' ? await response.text() : '';
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new ProviderError(`生图服务响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' });
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) throw new ProviderError(`生图服务响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' });
      chunks.push(Buffer.from(next.value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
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
      if (total > maxBytes) throw new ProviderError(`图片响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' });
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

/** True when an IP literal belongs to a private, loopback or reserved range. */
export function isPrivateAddress(address) {
  const family = isIP(address);
  if (family === 4) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && (b === 0 || b === 88 || b === 168)) return true;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
    if (a === 203 && b === 0) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) return isPrivateAddress(normalized.slice(7));
    // IPv4-compatible (::a.b.c.d / ::x), unspecified/loopback already handled.
    if (normalized.startsWith('::')) return true;
    // NAT64 well-known prefix and local-use prefix.
    if (normalized.startsWith('64:ff9b:')) return true;
    // 6to4 relay addresses embed an IPv4 address.
    if (normalized.startsWith('2002:')) return true;
    // 0100::/64 discard-only prefix.
    if (normalized.startsWith('100:')) return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
    if (normalized.startsWith('ff')) return true;
    if (normalized.startsWith('2001:db8')) return true;
    return false;
  }
  return true;
}

/**
 * Validate a provider result URL and resolve the addresses that may be
 * contacted for it.
 *
 * Domestic image services normally return `b64_json`, but some relays answer
 * with a URL. The Host must not follow an arbitrary URL: only HTTPS, no
 * credentials in the URL, no local/private hostnames, and every DNS answer
 * must be a public address. The returned addresses are then pinned into the
 * actual connection by `pinnedHttpsGet`, closing the DNS-rebinding window.
 *
 * @param {string} value - result URL from the provider envelope.
 * @param {(host: string, options: { all: boolean }) => Promise<Array<{ address: string, family?: number }>>} [lookupFn]
 * @returns {Promise<{ url: URL, addresses: Array<{ address: string, family: number }> }>}
 */
export async function resolvePublicImageURL(value, lookupFn = dnsLookup) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderError('生图服务返回的图片地址不是合法 URL', { code: 'upstream' });
  }
  if (url.protocol !== 'https:') {
    throw new ProviderError('生图服务返回的图片地址不是 HTTPS，已拒绝下载', { code: 'upstream' });
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new ProviderError('生图服务返回的图片地址包含凭据，已拒绝下载', { code: 'upstream' });
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) {
    throw new ProviderError('生图服务返回了本机/内网图片地址，已拒绝下载', { code: 'upstream' });
  }
  const literalFamily = isIP(host);
  if (literalFamily !== 0) {
    if (isPrivateAddress(host)) throw new ProviderError('生图服务返回了内网图片地址，已拒绝下载', { code: 'upstream' });
    return { url, addresses: [{ address: host, family: literalFamily }] };
  }
  let answers;
  try {
    answers = await lookupFn(host, { all: true });
  } catch {
    throw new ProviderError('图片地址域名解析失败，已拒绝下载', { code: 'network' });
  }
  if (!Array.isArray(answers) || answers.length === 0) {
    throw new ProviderError('图片地址域名解析失败，已拒绝下载', { code: 'network' });
  }
  const addresses = answers.map(answer => {
    const family = typeof answer?.family === 'number' && answer.family !== 0 ? answer.family : isIP(String(answer?.address ?? ''));
    if (family === 0 || isPrivateAddress(String(answer?.address ?? ''))) {
      throw new ProviderError('图片地址解析到内网地址，已拒绝下载', { code: 'upstream' });
    }
    return { address: String(answer.address), family };
  });
  return { url, addresses };
}

/**
 * Validate a provider result URL before downloading it (address-only API kept
 * for callers that do not need the resolved addresses).
 *
 * @param {string} value - result URL from the provider envelope.
 * @param {Function} [lookupFn] - DNS resolver override.
 * @returns {Promise<URL>} parsed, validated URL.
 */
export async function assertPublicImageURL(value, lookupFn = dnsLookup) {
  return (await resolvePublicImageURL(value, lookupFn)).url;
}

/**
 * Build a `lookup` function that only ever returns the addresses validated
 * above, so `https.request` cannot re-resolve the hostname to something else.
 *
 * @param {Array<{ address: string, family: number }>} addresses
 */
export function createPinnedLookup(addresses) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    if (options !== null && typeof options === 'object' && options.all === true) {
      callback(null, addresses.map(item => ({ address: item.address, family: item.family })));
      return;
    }
    const first = addresses[0];
    callback(null, first.address, first.family);
  };
}

/** Keep the content-type / empty-body / magic-byte checks in one place. */
function finalizeImage(bytes, contentTypeHeader) {
  if (bytes.length === 0) throw new ProviderError('生图服务返回了空图片', { code: 'upstream' });
  const headerType = typeof contentTypeHeader === 'string' && contentTypeHeader.length > 0 ? contentTypeHeader : null;
  const contentType = mediaTypeOf(headerType);
  if (headerType !== null && contentType === undefined && !/octet-stream/i.test(headerType)) {
    throw new ProviderError('图片地址返回了非图片内容，已拒绝下载', { code: 'upstream' });
  }
  const sniffed = sniffMediaType(bytes);
  if (sniffed === undefined && contentType === undefined) {
    throw new ProviderError('图片地址返回的内容不是有效图片', { code: 'upstream' });
  }
  return { bytes, mediaType: sniffed ?? contentType ?? 'image/png' };
}

/**
 * HTTPS GET whose TCP connection is pinned to the already-validated addresses.
 * No redirects are followed (3xx is a failure) and the body is capped.
 *
 * @param {URL} url - validated result URL.
 * @param {Array<{ address: string, family: number }>} addresses - validated answers.
 * @param {{ signal?: AbortSignal, maxBytes: number, requestFn?: Function }} options
 */
function pinnedHttpsGet(url, addresses, { signal, maxBytes, requestFn = httpsRequest }) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const options = {
      method: 'GET',
      hostname: host,
      port: url.port.length > 0 ? Number(url.port) : 443,
      path: `${url.pathname}${url.search}`,
      headers: { accept: 'image/*', 'user-agent': 'dsh-wedding-studio' },
    };
    if (isIP(host) === 0) {
      options.lookup = createPinnedLookup(addresses);
      options.servername = host;
    }
    let req;
    let settled = false;
    const onAbort = () => {
      try { req?.destroy?.(); } catch { /* already gone */ }
      settle(signal?.reason instanceof Error ? signal.reason : new Error('下载图片请求已取消'));
    };
    const cleanup = () => {
      try { signal?.removeEventListener?.('abort', onAbort); } catch { /* no signal */ }
    };
    const settle = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error !== undefined) reject(error);
      else resolve(value);
    };
    const networkError = (error) => new ProviderError(
      `下载生成图片失败：${error instanceof Error ? error.message : String(error)}`,
      { code: 'network' },
    );
    try {
      req = requestFn(options, (res) => {
        const status = typeof res.statusCode === 'number' ? res.statusCode : 0;
        const rawHeader = res.headers?.['content-type'];
        const contentTypeHeader = Array.isArray(rawHeader) ? rawHeader[0] : (typeof rawHeader === 'string' ? rawHeader : null);
        if (status < 200 || status >= 300) {
          res.resume?.();
          settle(new ProviderError(`下载生成图片失败（HTTP ${String(status)}）`, { code: 'upstream' }));
          return;
        }
        const declared = Number(res.headers?.['content-length']);
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.resume?.();
          settle(new ProviderError(`图片响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' }));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          if (settled) return;
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buffer.length;
          if (total > maxBytes) {
            try { req?.destroy?.(); } catch { /* already gone */ }
            settle(new ProviderError(`图片响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' }));
            return;
          }
          chunks.push(buffer);
        });
        res.on('end', () => {
          if (settled) return;
          settle(undefined, { bytes: Buffer.concat(chunks), contentTypeHeader });
        });
        res.on('error', (error) => settle(networkError(error)));
      });
    } catch (error) {
      settle(networkError(error));
      return;
    }
    req.on?.('error', (error) => {
      if (signal?.aborted) onAbort();
      else settle(networkError(error));
    });
    if (signal !== undefined) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    req.end?.();
  });
}

/**
 * Download one result image from a provider URL under the guard above.
 *
 * Production calls the pinned HTTPS request; `fetchFn`/`requestFn` injections
 * exist for unit tests only.
 *
 * @param {string} value - result URL.
 * @param {{ signal?: AbortSignal, maxBytes: number, lookupFn?: Function, fetchFn?: typeof fetch, requestFn?: Function }} options
 */
export async function downloadImageBytes(value, { signal, maxBytes, lookupFn, fetchFn, requestFn } = {}) {
  const { url, addresses } = await resolvePublicImageURL(value, lookupFn);
  if (typeof fetchFn === 'function') {
    // Test-only path: a fetch-shaped stub cannot exercise connection pinning.
    let response;
    try {
      response = await fetchFn(url, {
        method: 'GET',
        redirect: 'error',
        signal,
        headers: { accept: 'image/*' },
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ProviderError(`下载生成图片失败：${error instanceof Error ? error.message : String(error)}`, { code: 'network' });
    }
    if (!response.ok) {
      throw new ProviderError(`下载生成图片失败（HTTP ${String(response.status)}）`, { code: 'upstream' });
    }
    const headerType = response.headers.get('content-type');
    const bytes = await readBoundedBytes(response, maxBytes);
    return finalizeImage(bytes, headerType);
  }
  let result;
  try {
    result = await pinnedHttpsGet(url, addresses, { signal, maxBytes, requestFn });
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal?.aborted) throw error;
    throw new ProviderError(`下载生成图片失败：${error instanceof Error ? error.message : String(error)}`, { code: 'network' });
  }
  return finalizeImage(result.bytes, result.contentTypeHeader);
}

/** Download the first image byte payload from a provider result envelope. */
async function firstImage(payload, signal, maxBytes, lookupFn) {
  const candidates = [];
  if (payload !== null && typeof payload === 'object') {
    if (Array.isArray(payload.data)) candidates.push(...payload.data);
    if (Array.isArray(payload.images)) candidates.push(...payload.images);
    if (Array.isArray(payload.output)) candidates.push(...payload.output);
  }
  for (const candidate of candidates) {
    if (candidate === null || typeof candidate !== 'object') continue;
    const b64 = typeof candidate.b64_json === 'string' && candidate.b64_json.length > 0 ? candidate.b64_json : undefined;
    if (b64 !== undefined) {
      const bytes = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
      if (bytes.length === 0) continue;
      if (bytes.length > maxBytes) throw new ProviderError(`图片响应超过 ${String(maxBytes)} 字节上限`, { code: 'upstream' });
      return { bytes: new Uint8Array(bytes), mediaType: sniffMediaType(bytes) ?? mediaTypeOf(candidate.mime_type) ?? 'image/png' };
    }
    const url = typeof candidate.url === 'string' && candidate.url.length > 0 ? candidate.url : undefined;
    if (url !== undefined) {
      return downloadImageBytes(url, { signal, maxBytes, lookupFn });
    }
  }
  throw new ProviderError('生图服务没有返回图片', { code: 'upstream' });
}

/** Normalize a provider request failure (network layer) into a ProviderError. */
function transportError(error) {
  if (error instanceof ProviderError) return error;
  if (error instanceof Error && error.name === 'AbortError') throw error;
  const message = error instanceof Error ? error.message : String(error);
  return new ProviderError(`请求生图服务失败：${message.slice(0, 300)}`, { code: 'network', suggestion: '检查网络与接口地址后重试' });
}

/** Generate through Volcengine Ark's Seedream image API with reference images. */
async function generateSeedream({ apiKey, baseURL, model, prompt, refs, aspect, tier, signal, maxBytes, lookupFn }) {
  const endpoint = new URL('images/generations', baseURL.endsWith('/') ? baseURL : `${baseURL}/`);
  let response;
  try {
    response = await fetch(endpoint, {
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
  } catch (error) {
    throw transportError(error);
  }
  const text = await readBoundedText(response, MAX_PROVIDER_JSON_BYTES);
  if (!response.ok) throw providerError(response.status, text);
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ProviderError('生图服务返回了无法解析的 JSON', { code: 'upstream' });
  }
  return firstImage(payload, signal, maxBytes, lookupFn);
}

/**
 * Generate through a SiliconFlow-style OpenAI-compatible channel: the JSON
 * `images/generations` body carries the prompt and up to three reference
 * images as `image`, `image2`, `image3`.
 */
async function generateCompatible({ apiKey, baseURL, model, prompt, refs, signal, maxBytes, lookupFn }) {
  if (baseURL.trim().length === 0) throw new ProviderError('请先在右上角「设置」里填写兼容渠道的接口地址，例如 https://api.siliconflow.cn/v1', { code: 'config', suggestion: '填写接口地址' });
  const endpoint = new URL('images/generations', baseURL.endsWith('/') ? baseURL : `${baseURL}/`);
  const body = { model, prompt, image: refs[0] };
  if (refs[1] !== undefined) body.image2 = refs[1];
  if (refs[2] !== undefined) body.image3 = refs[2];
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw transportError(error);
  }
  const text = await readBoundedText(response, MAX_PROVIDER_JSON_BYTES);
  if (!response.ok) throw providerError(response.status, text);
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ProviderError('生图服务返回了无法解析的 JSON', { code: 'upstream' });
  }
  return firstImage(payload, signal, maxBytes, lookupFn);
}

/**
 * Generate one wedding image.
 *
 * @param {object} input - provider id, resolved API key, base URL, model,
 *   prompt, reference data URLs (2 or 3), ratio, tier, abort signal and byte cap.
 * @returns {Promise<{bytes: Uint8Array, mediaType: string}>} image bytes and media type.
 */
export async function generateImage(input) {
  if (!Array.isArray(input.refs) || input.refs.length < 2 || input.refs.length > MAX_REFERENCES) {
    throw new ProviderError(`参考图数量必须是 2–${String(MAX_REFERENCES)} 张`, { code: 'config' });
  }
  if (input.provider === 'compatible') return generateCompatible(input);
  return generateSeedream(input);
}
