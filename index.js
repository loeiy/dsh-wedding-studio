/**
 * Host half of the wedding studio plugin.
 *
 * Registers same-origin HTTP routes used by the right-sidebar workbench:
 * option catalog, prompt preview, credential status/save, image generation,
 * the local result history, and the stored image bytes. No Harness package is
 * imported here, so a locally linked bundle resolves with no dependency
 * installation: services arrive through `ctx`.
 *
 * Generated images live under `$DSH_HOME/wedding-studio/images/` on this
 * machine; they are never uploaded anywhere except back to the browser that
 * asked for them. The clear route removes them.
 */
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { buildPrompt, cleanExtraPrompt, normalizeOptions, publicCatalog } from './prompt.js';
import { generateImage, providerCatalog, resolveProvider } from './providers.js';

/** Route prefix shared with the browser half. */
const ROUTE_PREFIX = '/wedding-studio';
/** Largest request body: two base64 reference images plus JSON envelope. */
const MAX_BODY_BYTES = 32 * 1024 * 1024;
/** Largest generated image accepted from the provider. */
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
/** Generation budget; upstream image models can take a couple of minutes. */
const GENERATION_TIMEOUT_MS = 300_000;
/** Results kept on disk; older ones are pruned after each save. */
const MAX_HISTORY = 60;

/** Local result store, shared by every workspace since this is a profile plugin. */
const DSH_HOME = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
const STORE_DIR = path.join(DSH_HOME, 'wedding-studio', 'images');

/** Image media types accepted from providers, with their file extensions. */
const MEDIA_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Write a JSON response. */
function json(res, status, body, extraHeaders = {}) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(body));
}

/** Write a JSON failure. */
function fail(res, status, message) {
  json(res, status, { ok: false, error: message });
}

/** Read a request body with a hard byte cap. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (error, text) => {
      if (settled) return;
      settled = true;
      if (error !== undefined) reject(error);
      else resolve(text);
    };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        finish(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish(undefined, Buffer.concat(chunks).toString('utf8')));
    req.on('error', error => finish(error));
  });
}

/** Parse a JSON body, rejecting anything that is not an object. */
async function readJson(req) {
  const text = await readBody(req, MAX_BODY_BYTES);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('请求不是合法的 JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('请求体必须是 JSON 对象');
  return value;
}

/** A one-line, user-facing message for any thrown value. */
function messageOf(error) {
  if (error instanceof Error && error.message.trim().length > 0) return error.message.trim().slice(0, 800);
  return '未知错误';
}

/** Validate one reference image entry (data URL or public http(s) URL). */
function referenceOf(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(text)) return text.replace(/\s+/g, '');
  if (/^https?:\/\/\S+$/.test(text)) return text;
  return undefined;
}

/** Normalize a user-supplied URL string to an absolute http(s) base URL. */
function baseUrlOf(value, fallback) {
  const text = typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad protocol');
    return url.toString();
  } catch {
    throw new Error('接口地址必须是合法的 http(s) URL，例如 https://api.siliconflow.cn/v1');
  }
}

/** Resolve the credentials service, if this profile composes one. */
function credentialsOf(ctx) {
  const service = ctx.get('credentials');
  return service !== undefined && typeof service.resolve === 'function' ? service : undefined;
}

/** Host/Origin fence and browser authentication for one route request. */
function admissionOf(ctx, req) {
  const connection = ctx.get('connection');
  if (connection === undefined || typeof connection.requestRejection !== 'function') return undefined;
  try {
    return connection.requestRejection(req);
  } catch {
    return 503;
  }
}

/** Describe one provider's stored key without exposing the value. */
async function describeKey(ctx, providerId) {
  const provider = resolveProvider(providerId);
  const service = credentialsOf(ctx);
  if (service === undefined || typeof service.describe !== 'function') return { configured: false, writable: false };
  try {
    const info = await service.describe(provider.credentialRef);
    return { configured: info?.configured === true, writable: info?.writable !== false };
  } catch {
    return { configured: false, writable: false };
  }
}

/** Create the store directory when it does not exist yet. */
async function ensureStore() {
  await fs.mkdir(STORE_DIR, { recursive: true });
}

/** Validate a stored result id (UUID v4 shape) before touching the filesystem. */
function validId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
}

/** Public history item; never includes image bytes. */
function publicItem(meta) {
  return {
    id: meta.id,
    createdAt: meta.createdAt,
    provider: meta.provider,
    model: meta.model,
    prompt: meta.prompt,
    aspect: meta.aspect,
    tier: meta.tier,
    mediaType: meta.mediaType,
    url: `${ROUTE_PREFIX}/image?id=${encodeURIComponent(meta.id)}`,
  };
}

/** Read every stored metadata record, newest first. */
async function readHistory() {
  let names = [];
  try {
    names = await fs.readdir(STORE_DIR);
  } catch {
    return [];
  }
  const items = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = await fs.readFile(path.join(STORE_DIR, name), 'utf8');
      const meta = JSON.parse(raw);
      if (meta !== null && typeof meta === 'object' && validId(meta.id)) items.push(meta);
    } catch {
      // A torn write or a foreign file is skipped instead of breaking history.
    }
  }
  items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return items;
}

/** Remove the least recent records so the store stays bounded. */
async function pruneHistory() {
  const items = await readHistory();
  for (const meta of items.slice(MAX_HISTORY)) {
    try {
      await fs.rm(path.join(STORE_DIR, `${meta.id}.json`), { force: true });
      await fs.rm(path.join(STORE_DIR, `${meta.id}.${MEDIA_EXTENSIONS[meta.mediaType] ?? 'png'}`), { force: true });
    } catch {
      // Pruning is best-effort; a failed unlink costs disk space only.
    }
  }
}

/** Persist one generated image plus its metadata. */
async function saveResult({ bytes, mediaType, prompt, provider, model, aspect, tier }) {
  await ensureStore();
  const id = randomUUID();
  const createdAt = Date.now();
  const extension = MEDIA_EXTENSIONS[mediaType] ?? 'png';
  const normalizedType = MEDIA_EXTENSIONS[mediaType] === undefined ? 'image/png' : mediaType;
  const meta = { id, createdAt, prompt, provider, model, aspect, tier, mediaType: normalizedType };
  await fs.writeFile(path.join(STORE_DIR, `${id}.${extension}`), bytes);
  await fs.writeFile(path.join(STORE_DIR, `${id}.json`), JSON.stringify(meta), 'utf8');
  await pruneHistory();
  return publicItem(meta);
}

/** Delete one stored result. */
async function deleteResult(id) {
  if (!validId(id)) return false;
  const metaPath = path.join(STORE_DIR, `${id}.json`);
  let mediaType = 'image/png';
  try {
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    if (typeof meta?.mediaType === 'string') mediaType = meta.mediaType;
  } catch {
    return false;
  }
  await fs.rm(metaPath, { force: true });
  await fs.rm(path.join(STORE_DIR, `${id}.${MEDIA_EXTENSIONS[mediaType] ?? 'png'}`), { force: true });
  return true;
}

/** Clear every stored result. */
async function clearHistory() {
  try {
    await fs.rm(STORE_DIR, { recursive: true, force: true });
  } catch {
    // Report the clear as successful; nothing else can be done here.
  }
  await ensureStore();
}

/**
 * Host plugin body: mount the workbench routes when the web server exists.
 *
 * @param {object} ctx - Cordis context of this profile row.
 */
export function apply(ctx) {
  ctx.inject(['webServer'], webCtx => {
    const register = (route) => webCtx.effect(
      () => webCtx.webServer.register(route),
      `wedding-studio: ${route.path}`,
    );

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/options`,
      handler: (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, rejection === 401 ? '未授权，请刷新页面重新登录' : '请求被拒绝');
        return json(res, 200, { ok: true, providers: providerCatalog(), groups: publicCatalog() });
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/status`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const provider = resolveProvider(url.searchParams.get('provider') ?? 'seedream');
        const status = await describeKey(ctx, provider.id);
        return json(res, 200, { ok: true, provider: provider.id, ...status });
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/key`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          const providerId = typeof body.provider === 'string' ? body.provider : 'seedream';
          if (providerId !== 'seedream' && providerId !== 'compatible') return fail(res, 400, '未知的生图渠道');
          const provider = resolveProvider(providerId);
          const service = credentialsOf(ctx);
          if (service === undefined) return fail(res, 503, '当前 profile 没有凭据服务，无法保存 API Key');
          const raw = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          if (raw.length === 0) {
            await service.unset(provider.credentialRef);
            return json(res, 200, { ok: true, configured: false });
          }
          if (raw.length < 8 || raw.length > 4096) return fail(res, 400, 'API Key 长度不合法');
          await service.set(provider.credentialRef, raw);
          return json(res, 200, { ok: true, configured: true });
        } catch (error) {
          return fail(res, 400, messageOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/prompt`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          const options = normalizeOptions(body.options);
          const prompt = buildPrompt(options, cleanExtraPrompt(body.extraPrompt));
          return json(res, 200, { ok: true, prompt, options });
        } catch (error) {
          return fail(res, 400, messageOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/history`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        try {
          const items = (await readHistory()).slice(0, MAX_HISTORY).map(publicItem);
          return json(res, 200, { ok: true, items });
        } catch (error) {
          return fail(res, 500, messageOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/image`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, '只支持 GET');
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const id = url.searchParams.get('id') ?? '';
        if (!validId(id)) return fail(res, 400, '无效的图片 ID');
        try {
          const meta = JSON.parse(await fs.readFile(path.join(STORE_DIR, `${id}.json`), 'utf8'));
          const mediaType = typeof meta?.mediaType === 'string' && MEDIA_EXTENSIONS[meta.mediaType] !== undefined ? meta.mediaType : 'image/png';
          const bytes = await fs.readFile(path.join(STORE_DIR, `${id}.${MEDIA_EXTENSIONS[mediaType]}`));
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(200, {
            'content-type': mediaType,
            'content-length': bytes.length,
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
          });
          res.end(req.method === 'HEAD' ? undefined : bytes);
        } catch {
          return fail(res, 404, '图片不存在或已被清空');
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/clear`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          if (body.id !== undefined) {
            const removed = await deleteResult(typeof body.id === 'string' ? body.id : '');
            return json(res, 200, { ok: true, removed });
          }
          await clearHistory();
          return json(res, 200, { ok: true, removed: 'all' });
        } catch (error) {
          return fail(res, 500, messageOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/generate`,
      handler: async (req, res) => {
        const rejection = admissionOf(ctx, req);
        if (rejection !== undefined) return fail(res, rejection, '未授权');
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');

        const controller = new AbortController();
        const onClose = () => { if (!res.writableEnded) controller.abort(new Error('浏览器关闭了生成请求')); };
        const onAbort = () => { controller.abort(new Error('浏览器关闭了生成请求')); };
        res.once('close', onClose);
        req.once('aborted', onAbort);
        const timeout = setTimeout(() => controller.abort(new Error('上游生成超时（300 秒未返回）')), GENERATION_TIMEOUT_MS);
        timeout.unref?.();

        try {
          const body = await readJson(req);
          const provider = resolveProvider(body.provider);

          const rawRefs = Array.isArray(body.refs) ? body.refs : [];
          const refs = rawRefs.map(referenceOf).filter(item => item !== undefined);
          if (refs.length !== 2) return fail(res, 400, '请上传新郎和新娘两张参考图（共 2 张）');
          if (refs.length !== rawRefs.length) return fail(res, 400, '参考图格式不支持，请上传 PNG / JPEG / WebP 图片');

          const options = normalizeOptions(body.options);
          const extraPrompt = cleanExtraPrompt(body.extraPrompt);
          const prompt = buildPrompt(options, extraPrompt);

          const service = credentialsOf(ctx);
          if (service === undefined) return fail(res, 503, '当前 profile 没有凭据服务，无法读取 API Key');
          let apiKey = '';
          try {
            const hit = await service.resolve(provider.credentialRef);
            apiKey = typeof hit?.value === 'string' ? hit.value.trim() : '';
          } catch (error) {
            return fail(res, 400, `读取 API Key 失败：${messageOf(error)}`);
          }
          if (apiKey.length === 0) {
            return fail(res, 400, `尚未配置 ${provider.zh} 的 API Key：请点工作台右上角「设置」，在「接口设置」里填写并保存`);
          }

          const baseURL = baseUrlOf(body.baseURL, provider.defaultBaseURL);
          const model = typeof body.model === 'string' && body.model.trim().length > 0 ? body.model.trim().slice(0, 200) : provider.defaultModel;

          const startedAt = Date.now();
          const image = await generateImage({
            provider: provider.id,
            apiKey,
            baseURL,
            model,
            prompt,
            refs,
            aspect: options.aspect,
            tier: options.tier,
            signal: controller.signal,
            maxBytes: MAX_IMAGE_BYTES,
          });
          const elapsedMs = Date.now() - startedAt;
          const item = await saveResult({
            bytes: image.bytes,
            mediaType: image.mediaType,
            prompt,
            provider: provider.id,
            model,
            aspect: options.aspect,
            tier: options.tier,
          });
          return json(res, 200, { ok: true, item: { ...item, elapsedMs } });
        } catch (error) {
          if (controller.signal.aborted) return fail(res, 499, messageOf(controller.signal.reason ?? error));
          return fail(res, 502, messageOf(error));
        } finally {
          clearTimeout(timeout);
          res.off('close', onClose);
          req.off('aborted', onAbort);
        }
      },
    });
  });
}
