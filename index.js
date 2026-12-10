/**
 * Host half of the wedding studio plugin.
 *
 * Registers same-origin HTTP routes used by the right-sidebar workbench:
 * option catalog, prompt preview, credential status/save, image generation,
 * the local result history, favorites and the stored image bytes. No Harness
 * package is imported here, so a locally linked bundle resolves with no
 * dependency installation: services arrive through `ctx`.
 *
 * Generated images live under `$DSH_HOME/wedding-studio/images/` on this
 * machine; they are never uploaded anywhere except back to the browser that
 * asked for them. The clear route removes them.
 */
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { buildPrompt, cleanExtraPrompt, normalizeOptions, publicCatalog, DEFAULT_OPTIONS, MAX_CANDIDATES, MAX_SUITE_SCENES, SUITE_SCENES } from './prompt.js';
import { COST_HINTS, MAX_REFERENCES, ProviderError, SEEDREAM_SIZE_TABLE, generateImage, providerCatalog, resolveProvider } from './providers.js';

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
/** Extra records protected beyond the newest MAX_HISTORY (favorites still unbounded). */
const MAX_PROTECTED = 20;
/** Reference images accepted per request: groom + bride + optional base image. */
const REQUIRED_REFS = 2;

/** A request failure that carries its own HTTP status and machine code. */
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** Local result store, shared by every workspace since this is a profile plugin. */
const DSH_HOME = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
const STORE_DIR = path.join(DSH_HOME, 'wedding-studio', 'images');

/**
 * Serialize every store mutation (save+prune, favorite, delete, clear) plus
 * history reads through one promise queue. The plugin is a profile-wide
 * service, so two browser tabs or a double-submit could otherwise interleave a
 * favorite write with a prune unlink and leave a metadata/JSON mismatch.
 */
let storeQueue = Promise.resolve();
function withStoreLock(task) {
  const run = storeQueue.then(task, task);
  storeQueue = run.then(() => undefined, () => undefined);
  return run;
}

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

/** Write a JSON failure, optionally carrying an action code for the browser. */
function fail(res, status, message, extra = {}) {
  json(res, status, { ok: false, error: message, ...extra });
}

/** Read a request body with a hard byte cap. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers?.['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.resume?.();
      reject(new HttpError(413, `请求体过大（上限 ${String(maxBytes)} 字节）`, 'body_too_large'));
      return;
    }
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
        finish(new HttpError(413, `请求体过大（上限 ${String(maxBytes)} 字节）`, 'body_too_large'));
        req.resume?.();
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

/** The HTTP status for a thrown request error. */
function statusOf(error, fallback) {
  return error instanceof HttpError ? error.status : fallback;
}

/** Extra failure fields for a thrown request error. */
function extraOf(error) {
  return error instanceof HttpError ? { code: error.code } : {};
}

/** Validate one reference image entry (base64 data URL only). */
function referenceOf(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(text)) return text.replace(/\s+/g, '');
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
    throw new ProviderError('接口地址必须是合法的 http(s) URL，例如 https://api.siliconflow.cn/v1', {
      code: 'config',
      suggestion: '在接口设置里填写合法的接口地址',
    });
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

/** Write a JSON file atomically (temp file + rename) so a crash cannot tear it. */
async function writeJsonAtomic(target, value) {
  const temporary = `${target}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value), 'utf8');
  await fs.rename(temporary, target);
}

/** Validate a stored result id (UUID v4 shape) before touching the filesystem. */
function validId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
}

/** Accept an optional UUID field, returning `undefined`/`null` when absent. */
function optionalId(value) {
  if (value === undefined || value === null || value === '') return null;
  return validId(value) ? value : undefined;
}

/** Public history item; never includes image bytes. */
function publicItem(meta) {
  return {
    id: meta.id,
    createdAt: meta.createdAt,
    provider: meta.provider,
    model: meta.model,
    baseURL: meta.baseURL ?? '',
    prompt: meta.prompt,
    options: meta.options ?? DEFAULT_OPTIONS,
    extraPrompt: meta.extraPrompt ?? '',
    aspect: meta.aspect,
    tier: meta.tier,
    mediaType: meta.mediaType,
    shootId: meta.shootId ?? meta.id,
    parentId: meta.parentId ?? null,
    suiteId: meta.suiteId ?? null,
    baseImageId: meta.baseImageId ?? null,
    favorite: meta.favorite === true,
    elapsedMs: Number.isFinite(meta.elapsedMs) ? meta.elapsedMs : undefined,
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

/** Remove the least recent records so the store stays bounded.
 *
 * The newest MAX_HISTORY records are always kept. Favorites are kept on top.
 * Records still referenced by surviving metadata (continue-editing chains) are
 * kept only within MAX_PROTECTED extra slots; when a long edit chain exceeds
 * that budget, the oldest non-favorite protected records are dropped and the
 * surviving metadata's dangling `baseImageId` / `parentId` is cleared.
 *
 * Runs inside `withStoreLock()` and returns the records that were kept.
 */
async function pruneHistory() {
  const items = await readHistory();
  const known = new Set(items.map(meta => meta.id));
  const newestIds = new Set(items.slice(0, MAX_HISTORY).map(meta => meta.id));
  const keep = new Set(newestIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const meta of items) {
      if (!keep.has(meta.id)) continue;
      for (const reference of [meta.baseImageId, meta.parentId]) {
        if (reference !== null && reference !== undefined && !keep.has(reference) && known.has(reference)) {
          keep.add(reference);
          changed = true;
        }
      }
    }
  }
  const favorites = new Set(items.filter(meta => meta.favorite === true).map(meta => meta.id));
  for (const id of favorites) keep.add(id);
  // Bound the protected chain so repeated "continue editing" cannot grow the
  // store without limit. Favorites are user intent and never dropped here.
  const limit = MAX_HISTORY + MAX_PROTECTED;
  if (keep.size > limit) {
    const droppable = items
      .filter(meta => keep.has(meta.id) && !newestIds.has(meta.id) && !favorites.has(meta.id))
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    let overflow = keep.size - limit;
    for (const meta of droppable) {
      if (overflow <= 0) break;
      keep.delete(meta.id);
      overflow -= 1;
    }
  }
  const droppedIds = new Set(items.filter(meta => !keep.has(meta.id)).map(meta => meta.id));
  // Clear references to dropped records so a surviving item does not point at
  // a result that is no longer on disk.
  for (const meta of items) {
    if (!keep.has(meta.id)) continue;
    let dirty = false;
    for (const field of ['baseImageId', 'parentId']) {
      if (meta[field] !== null && meta[field] !== undefined && droppedIds.has(meta[field])) {
        meta[field] = null;
        dirty = true;
      }
    }
    if (dirty) {
      try {
        await writeJsonAtomic(path.join(STORE_DIR, `${meta.id}.json`), meta);
      } catch {
        // Best-effort: the history list below still reflects the in-memory copy.
      }
    }
  }
  const kept = [];
  for (const meta of items) {
    if (keep.has(meta.id)) {
      kept.push(meta);
      continue;
    }
    try {
      await deleteFilesFor(meta);
    } catch {
      // Pruning is best-effort; a failed unlink costs disk space only.
    }
  }
  await sweepOrphans(kept);
  return kept;
}

/**
 * Delete files that no kept metadata record owns: orphan images left by a torn
 * write, temp files left by an interrupted atomic rename, and metadata that no
 * longer parses. Keeps the 60-record cap a real disk bound as well.
 */
async function sweepOrphans(kept) {
  let names = [];
  try {
    names = await fs.readdir(STORE_DIR);
  } catch {
    return;
  }
  const expected = new Set();
  for (const meta of kept) {
    expected.add(`${meta.id}.json`);
    expected.add(`${meta.id}.${MEDIA_EXTENSIONS[meta.mediaType] ?? 'png'}`);
  }
  for (const name of names) {
    if (expected.has(name)) continue;
    try {
      await fs.rm(path.join(STORE_DIR, name), { force: true });
    } catch {
      // A file being written by another process is not this plugin's problem.
    }
  }
}

/** Remove the image and metadata files for one stored record. */
async function deleteFilesFor(meta) {
  const mediaType = MEDIA_EXTENSIONS[meta.mediaType] ?? 'png';
  await fs.rm(path.join(STORE_DIR, `${meta.id}.json`), { force: true });
  await fs.rm(path.join(STORE_DIR, `${meta.id}.${mediaType}`), { force: true });
}

/** Read the metadata and bytes for one stored result. */
async function readStoredResult(id) {
  if (!validId(id)) throw new Error('无效的图片 ID');
  const meta = JSON.parse(await fs.readFile(path.join(STORE_DIR, `${id}.json`), 'utf8'));
  const mediaType = MEDIA_EXTENSIONS[meta?.mediaType] !== undefined ? meta.mediaType : 'image/png';
  const bytes = await fs.readFile(path.join(STORE_DIR, `${id}.${MEDIA_EXTENSIONS[mediaType]}`));
  return { meta, bytes, mediaType };
}

/** Turn a stored result into a data URL usable as a provider reference. */
async function baseImageReferenceOf(id) {
  const { bytes, mediaType } = await readStoredResult(id);
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, '底图超过 24 MB，无法作为参考图', 'config');
  return `data:${mediaType};base64,${bytes.toString('base64')}`;
}

/** Persist one generated image plus its metadata. */
async function saveResult(meta) {
  await ensureStore();
  const id = randomUUID();
  const createdAt = Date.now();
  const extension = MEDIA_EXTENSIONS[meta.mediaType] ?? 'png';
  const normalizedType = MEDIA_EXTENSIONS[meta.mediaType] === undefined ? 'image/png' : meta.mediaType;
  const record = {
    id,
    createdAt,
    prompt: meta.prompt,
    provider: meta.provider,
    model: meta.model,
    baseURL: meta.baseURL,
    aspect: meta.aspect,
    tier: meta.tier,
    mediaType: normalizedType,
    options: meta.options,
    extraPrompt: meta.extraPrompt,
    shootId: meta.shootId,
    parentId: meta.parentId,
    suiteId: meta.suiteId,
    baseImageId: meta.baseImageId,
    favorite: false,
    elapsedMs: meta.elapsedMs,
  };
  await fs.writeFile(path.join(STORE_DIR, `${id}.${extension}`), meta.bytes);
  await writeJsonAtomic(path.join(STORE_DIR, `${id}.json`), record);
  await pruneHistory();
  return record;
}

/** Delete one stored result. */
async function deleteResult(id) {
  if (!validId(id)) return false;
  let meta;
  try {
    meta = JSON.parse(await fs.readFile(path.join(STORE_DIR, `${id}.json`), 'utf8'));
  } catch {
    return false;
  }
  await deleteFilesFor({ ...meta, id });
  return true;
}

/** Toggle the favorite flag on one stored result. */
async function setFavorite(id, favorite) {
  if (!validId(id)) return undefined;
  const metaPath = path.join(STORE_DIR, `${id}.json`);
  let meta;
  try {
    meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  } catch {
    return undefined;
  }
  meta.favorite = favorite === true;
  await writeJsonAtomic(metaPath, meta);
  return meta;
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

/** Advertise the catalog, capabilities and pixel table to the browser half. */
function optionsPayload() {
  return {
    ok: true,
    providers: providerCatalog(),
    groups: publicCatalog(),
    sizes: { seedream: SEEDREAM_SIZE_TABLE },
    costs: COST_HINTS,
    defaults: { provider: 'seedream', options: DEFAULT_OPTIONS },
    limits: {
      candidates: MAX_CANDIDATES,
      suiteScenes: MAX_SUITE_SCENES,
      suiteSceneIds: SUITE_SCENES,
      references: MAX_REFERENCES,
      history: MAX_HISTORY,
      bodyBytes: MAX_BODY_BYTES,
      imageBytes: MAX_IMAGE_BYTES,
      timeoutMs: GENERATION_TIMEOUT_MS,
    },
  };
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
    const admission = (req, res) => {
      const rejection = admissionOf(ctx, req);
      if (rejection === undefined) return false;
      fail(res, rejection, rejection === 401 ? '未授权，请刷新页面重新登录' : '请求被拒绝');
      return true;
    };

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/options`,
      handler: (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'GET') return fail(res, 405, '只支持 GET');
        return json(res, 200, optionsPayload());
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/status`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'GET') return fail(res, 405, '只支持 GET');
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
        if (admission(req, res)) return;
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
          return fail(res, statusOf(error, 400), messageOf(error), extraOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/prompt`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          const options = normalizeOptions(body.options);
          const baseImageId = optionalId(body.baseImageId);
          if (baseImageId === undefined) return fail(res, 400, '底图 ID 不合法');
          const hasBaseImage = baseImageId !== null || body.hasBaseImage === true;
          const prompt = buildPrompt(options, cleanExtraPrompt(body.extraPrompt), { hasBaseImage });
          return json(res, 200, { ok: true, prompt, options });
        } catch (error) {
          return fail(res, statusOf(error, 400), messageOf(error), extraOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/history`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'GET') return fail(res, 405, '只支持 GET');
        try {
          // The store is bounded by pruneHistory(); favorites and records still
          // referenced by newer metadata may exceed the limit, so return all.
          const items = await withStoreLock(() => readHistory());
          return json(res, 200, { ok: true, items: items.map(publicItem) });
        } catch (error) {
          return fail(res, statusOf(error, 500), messageOf(error), extraOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/image`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, '只支持 GET');
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const id = url.searchParams.get('id') ?? '';
        try {
          const { bytes, mediaType } = await readStoredResult(id);
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(200, {
            'content-type': mediaType,
            'content-length': bytes.length,
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
          });
          res.end(req.method === 'HEAD' ? undefined : bytes);
        } catch {
          return fail(res, validId(id) ? 404 : 400, validId(id) ? '图片不存在或已被清空' : '无效的图片 ID');
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/favorite`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          if (typeof body.id !== 'string' || !validId(body.id)) return fail(res, 400, '无效的图片 ID');
          if (typeof body.favorite !== 'boolean') return fail(res, 400, 'favorite 必须是布尔值');
          const meta = await withStoreLock(() => setFavorite(body.id, body.favorite));
          if (meta === undefined) return fail(res, 404, '图片不存在或已被清空');
          return json(res, 200, { ok: true, item: publicItem(meta) });
        } catch (error) {
          return fail(res, statusOf(error, 500), messageOf(error), extraOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/clear`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');
        try {
          const body = await readJson(req);
          if (body.id !== undefined) {
            if (typeof body.id !== 'string' || !validId(body.id)) return fail(res, 400, '无效的图片 ID');
            const removed = await withStoreLock(() => deleteResult(body.id));
            return json(res, 200, { ok: true, removed });
          }
          await withStoreLock(() => clearHistory());
          return json(res, 200, { ok: true, removed: 'all' });
        } catch (error) {
          return fail(res, statusOf(error, 500), messageOf(error), extraOf(error));
        }
      },
    });

    register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/generate`,
      handler: async (req, res) => {
        if (admission(req, res)) return;
        if (req.method !== 'POST') return fail(res, 405, '只支持 POST');

        const controller = new AbortController();
        const onClose = () => { if (!res.writableEnded) controller.abort(new Error('浏览器关闭了生成请求')); };
        const onAbort = () => { controller.abort(new Error('浏览器关闭了生成请求')); };
        res.once('close', onClose);
        req.once('aborted', onAbort);
        let timedOut = false;
        const timeout = setTimeout(() => {
          timedOut = true;
          controller.abort(new Error('上游生成超时（300 秒未返回）'));
        }, GENERATION_TIMEOUT_MS);
        timeout.unref?.();

        try {
          const body = await readJson(req);
          const providerId = typeof body.provider === 'string' ? body.provider : 'seedream';
          if (providerId !== 'seedream' && providerId !== 'compatible') return fail(res, 400, '未知的生图渠道');
          const provider = resolveProvider(providerId);

          const rawRefs = Array.isArray(body.refs) ? body.refs : [];
          const refs = rawRefs.map(referenceOf).filter(item => item !== undefined);
          if (refs.length !== REQUIRED_REFS) return fail(res, 400, '请上传新郎和新娘两张参考图（共 2 张）');
          if (refs.length !== rawRefs.length) return fail(res, 400, '参考图格式不支持，请上传 PNG / JPEG / WebP 图片');

          const baseImageId = optionalId(body.baseImageId);
          if (baseImageId === undefined) return fail(res, 400, '底图 ID 不合法');
          let refSet = refs;
          if (baseImageId !== null) {
            try {
              refSet = [...refs, await baseImageReferenceOf(baseImageId)];
            } catch (error) {
              if (error instanceof HttpError) return fail(res, error.status, messageOf(error), extraOf(error));
              return fail(res, 404, messageOf(error), { code: 'missing_base', suggestion: '重新选择底图' });
            }
          }
          if (refSet.length > MAX_REFERENCES) return fail(res, 400, '参考图数量超过上限');

          const options = normalizeOptions(body.options);
          const extraPrompt = cleanExtraPrompt(body.extraPrompt);
          const prompt = buildPrompt(options, extraPrompt, { hasBaseImage: baseImageId !== null });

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
            return fail(res, 400, `尚未配置 ${provider.label} 的 API Key：请点工作台右上角「设置」，在「接口设置」里填写并保存`, { code: 'config', suggestion: '配置 API Key' });
          }

          const baseURL = baseUrlOf(body.baseURL, provider.defaultBaseURL);
          const model = typeof body.model === 'string' && body.model.trim().length > 0 ? body.model.trim().slice(0, 200) : provider.defaultModel;
          const shootId = optionalId(body.shootId);
          if (shootId === undefined) return fail(res, 400, '拍摄组 ID 不合法');
          const parentId = optionalId(body.parentId);
          if (parentId === undefined) return fail(res, 400, '来源图片 ID 不合法');
          const suiteId = optionalId(body.suiteId);
          if (suiteId === undefined) return fail(res, 400, '套系 ID 不合法');

          const startedAt = Date.now();
          let image;
          try {
            image = await generateImage({
              provider: provider.id,
              apiKey,
              baseURL,
              model,
              prompt,
              refs: refSet,
              aspect: options.aspect,
              tier: options.tier,
              signal: controller.signal,
              maxBytes: MAX_IMAGE_BYTES,
            });
          } catch (error) {
            if (controller.signal.aborted) {
              return fail(res, 499, messageOf(controller.signal.reason ?? error), { code: timedOut ? 'timeout' : 'canceled' });
            }
            throw error;
          }
          const elapsedMs = Date.now() - startedAt;
          const record = await withStoreLock(() => saveResult({
            bytes: image.bytes,
            mediaType: image.mediaType,
            prompt,
            provider: provider.id,
            model,
            baseURL,
            aspect: options.aspect,
            tier: options.tier,
            options,
            extraPrompt,
            shootId: shootId ?? randomUUID(),
            parentId,
            suiteId,
            baseImageId,
            elapsedMs,
          }));
          return json(res, 200, { ok: true, item: { ...publicItem(record), elapsedMs } });
        } catch (error) {
          if (controller.signal.aborted) {
            return fail(res, 499, messageOf(controller.signal.reason ?? error), { code: timedOut ? 'timeout' : 'canceled' });
          }
          if (error instanceof HttpError) {
            return fail(res, error.status, messageOf(error), extraOf(error));
          }
          if (error instanceof ProviderError) {
            return fail(res, error.code === 'config' ? 400 : 502, error.message, {
              code: error.code,
              suggestion: error.suggestion,
              retryProvider: error.retryProvider,
            });
          }
          return fail(res, 502, messageOf(error), { code: 'unknown' });
        } finally {
          clearTimeout(timeout);
          res.off('close', onClose);
          req.off('aborted', onAbort);
        }
      },
    });
  });
}
