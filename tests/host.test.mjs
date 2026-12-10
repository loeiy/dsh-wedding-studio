/**
 * Host-half tests for the wedding studio plugin. No external dependencies:
 * run with `node tests/host.test.mjs` from the package root.
 *
 * A temporary DSH_HOME keeps generated files out of the real home; the test
 * removes it afterwards.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testHome = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wedding-studio-test-'));
process.env.DSH_HOME = testHome;

const { apply } = await import('../index.js');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG, 'base64');
const UUID_A = '11111111-2222-4333-8444-555555555555';
const UUID_B = '22222222-3333-4444-8555-666666666666';

class FakeRes extends EventEmitter {
  constructor() {
    super();
    this.status = 0;
    this.headers = {};
    this.body = '';
    this.writableEnded = false;
    this.destroyed = false;
  }
  writeHead(status, headers) { this.status = status; this.headers = headers ?? {}; return this; }
  end(body) { this.body = body ?? ''; this.writableEnded = true; return this; }
  off(event, fn) { this.removeListener(event, fn); return this; }
}

function fakeReq({ method = 'GET', url = '/', headers = {}, body } = {}) {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))]);
  stream.method = method;
  stream.url = url;
  stream.headers = { host: '127.0.0.1:64488', origin: 'http://127.0.0.1:64488', ...headers };
  return stream;
}

const routes = new Map();
const credentials = {
  store: new Map(),
  async resolve(ref) { return this.store.has(ref) ? { value: this.store.get(ref), source: 'stored' } : undefined; },
  async describe(ref) { return { configured: this.store.has(ref), writable: true }; },
  async set(ref, value) { this.store.set(ref, value); return true; },
  async unset(ref) { this.store.delete(ref); return true; },
};
const state = { reject: undefined };
const ctx = {
  get(name) {
    if (name === 'credentials') return credentials;
    if (name === 'connection') return { requestRejection: () => state.reject };
    return undefined;
  },
  inject(services, callback) {
    assert.deepEqual(services, ['webServer']);
    callback({
      effect(fn) { fn(); },
      webServer: { register(route) { routes.set(route.path, route); return () => {}; } },
    });
  },
};

apply(ctx);
assert.equal(routes.size, 9, 'expected nine routes');
for (const route of ['/wedding-studio/options', '/wedding-studio/status', '/wedding-studio/key', '/wedding-studio/prompt', '/wedding-studio/history', '/wedding-studio/image', '/wedding-studio/favorite', '/wedding-studio/clear', '/wedding-studio/generate']) {
  assert.ok(routes.has(route), 'missing route ' + route);
}

async function call(routePath, options = {}) {
  const route = routes.get(routePath);
  assert.ok(route, 'no route ' + routePath);
  const res = new FakeRes();
  await route.handler(fakeReq({ url: routePath + (options.query ?? ''), ...options }), res);
  let payload;
  try { payload = JSON.parse(res.body); } catch { payload = undefined; }
  return { status: res.status, headers: res.headers, body: res.body, json: payload };
}

const refs = ['data:image/png;base64,' + PNG, 'data:image/png;base64,' + PNG];
const generationRequests = [];
const b64Response = () => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG }] }), headers: { get: () => 'application/json' }, body: null });

// 1. Option catalog, capabilities, size table and limits.
const options = await call('/wedding-studio/options');
assert.equal(options.status, 200);
assert.equal(options.json.ok, true);
assert.equal(options.json.providers.length, 2);
assert.equal(options.json.providers[0].id, 'seedream');
assert.equal(options.json.providers[0].capabilities.maxRefs, 3);
assert.ok(options.json.providers[0].modelOptions.includes('doubao-seedream-5-5-261028'));
assert.equal(options.json.sizes.seedream['3:4']['1K'], '864x1152');
assert.equal(options.json.sizes.seedream['3:4']['2K'], '1776x2368');
assert.equal(options.json.limits.candidates, 4);
assert.equal(options.json.limits.suiteScenes, 4);
assert.equal(options.json.limits.suiteSceneIds.length, 7);
assert.equal(options.json.defaults.options.tier, '1.5K');
assert.equal(options.json.costs.seedream['1.5K'], 0.23);
assert.equal(options.json.providers[0].label, '火山方舟 Seedream');
for (const group of ['shotSize', 'camera', 'outfit', 'lighting', 'scene', 'style', 'aspect', 'tier']) {
  assert.ok(options.json.groups[group]?.entries?.length > 0, 'missing group ' + group);
}
console.log('PASS option catalog');

// 2. Prompt preview, with and without a base image.
const preview = await call('/wedding-studio/prompt', {
  method: 'POST',
  body: { options: { shotSize: 'half', outfit: 'xinhua' }, extraPrompt: '海边下着小雨' },
});
assert.equal(preview.status, 200);
assert.match(preview.json.prompt, /半身构图/);
assert.match(preview.json.prompt, /秀禾服/);
assert.match(preview.json.prompt, /下着小雨/);
assert.doesNotMatch(preview.json.prompt, /参考图 3/);
const basePreview = await call('/wedding-studio/prompt', {
  method: 'POST',
  body: { options: {}, extraPrompt: '', baseImageId: UUID_A },
});
assert.match(basePreview.json.prompt, /参考图 3/);
const badPreview = await call('/wedding-studio/prompt', {
  method: 'POST',
  body: { options: {}, baseImageId: '../../etc/passwd' },
});
assert.equal(badPreview.status, 400);
console.log('PASS prompt preview');

// 3. Admission rejection.
state.reject = 401;
const rejected = await call('/wedding-studio/options');
assert.equal(rejected.status, 401);
state.reject = undefined;
console.log('PASS admission');

// 4. Request validation before any upstream call.
const noRef = await call('/wedding-studio/generate', { method: 'POST', body: { refs: [] } });
assert.equal(noRef.status, 400);
assert.match(noRef.json.error, /两张参考图/);
const tooManyRefs = await call('/wedding-studio/generate', { method: 'POST', body: { refs: [...refs, refs[0]] } });
assert.equal(tooManyRefs.status, 400);
const badRef = await call('/wedding-studio/generate', { method: 'POST', body: { refs: ['nope', refs[0]] } });
assert.equal(badRef.status, 400);
const unknownProvider = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'bogus', refs } });
assert.equal(unknownProvider.status, 400);
const badShoot = await call('/wedding-studio/generate', { method: 'POST', body: { refs, shootId: 'not-a-uuid' } });
assert.equal(badShoot.status, 400);
const badBase = await call('/wedding-studio/generate', { method: 'POST', body: { refs, baseImageId: '../../x' } });
assert.equal(badBase.status, 400);
const wrongMethod = await call('/wedding-studio/options', { method: 'POST' });
assert.equal(wrongMethod.status, 405);
const oversized = await call('/wedding-studio/generate', {
  method: 'POST',
  headers: { 'content-length': String(64 * 1024 * 1024) },
  body: { refs },
});
assert.equal(oversized.status, 413);
assert.equal(oversized.json.code, 'body_too_large');
console.log('PASS validation');

// 5. Key save / status, and a missing key is reported as a config error.
const saved = await call('/wedding-studio/key', { method: 'POST', body: { provider: 'seedream', apiKey: 'test-key-123456' } });
assert.equal(saved.json.configured, true);
assert.equal(credentials.store.get('WEDDING_STUDIO_SEEDREAM_API_KEY'), 'test-key-123456');
const status = await call('/wedding-studio/status', { query: '?provider=seedream' });
assert.equal(status.json.configured, true);
const unknownProviderKey = await call('/wedding-studio/key', { method: 'POST', body: { provider: 'bogus', apiKey: 'test-key-123456' } });
assert.equal(unknownProviderKey.status, 400);
credentials.store.delete('WEDDING_STUDIO_SEEDREAM_API_KEY');
const noKey = await call('/wedding-studio/generate', { method: 'POST', body: { refs } });
assert.equal(noKey.status, 400);
assert.equal(noKey.json.code, 'config');
credentials.store.set('WEDDING_STUDIO_SEEDREAM_API_KEY', 'test-key-123456');
const badBaseURL = await call('/wedding-studio/generate', { method: 'POST', body: { refs, baseURL: 'ftp://example.com/v1' } });
assert.equal(badBaseURL.status, 400);
assert.equal(badBaseURL.json.code, 'config');
console.log('PASS key routes');

// 6. Generate through a mocked Ark upstream, persist metadata, then read it back.
globalThis.fetch = async (url, init) => {
  generationRequests.push({ url: String(url), init, body: JSON.parse(init.body) });
  return b64Response();
};
const generated = await call('/wedding-studio/generate', {
  method: 'POST',
  body: {
    provider: 'seedream',
    refs,
    shootId: UUID_A,
    suiteId: UUID_B,
    options: { shotSize: 'half', camera: 'low', outfit: 'xinhua', lighting: 'golden', scene: 'beach', style: 'cinematic', aspect: '3:4', tier: '2K' },
    extraPrompt: '下着小雨',
  },
});
assert.equal(generated.status, 200);
assert.equal(generated.json.ok, true);
const item = generated.json.item;
assert.equal(item.mediaType, 'image/png');
assert.equal(item.model, 'doubao-seedream-5-5-261028');
assert.equal(item.baseURL, 'https://ark.cn-beijing.volces.com/api/v3');
assert.match(item.url, /^\/wedding-studio\/image\?id=/);
assert.match(item.prompt, /参考图 1/);
assert.ok(item.elapsedMs >= 0);
assert.equal(item.shootId, UUID_A);
assert.equal(item.suiteId, UUID_B);
assert.equal(item.favorite, false);
assert.equal(item.options.outfit, 'xinhua');
assert.equal(item.extraPrompt, '下着小雨');
const request = generationRequests[0];
assert.equal(request.url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations');
assert.equal(request.init.headers.authorization, 'Bearer test-key-123456');
assert.equal(request.body.image.length, 2);
assert.equal(request.body.size, '1776x2368');
assert.equal(request.body.watermark, false);
assert.equal(request.body.response_format, 'b64_json');
assert.doesNotMatch(request.body.prompt, /参考图 3/);

const stored = await fs.readdir(path.join(testHome, 'wedding-studio', 'images'));
assert.ok(stored.some(name => name.endsWith('.json')), 'metadata file missing');
assert.ok(stored.some(name => name.endsWith('.png')), 'image file missing');

// 7. Continue editing: the stored result becomes reference 3.
generationRequests.length = 0;
const edited = await call('/wedding-studio/generate', {
  method: 'POST',
  body: { provider: 'seedream', refs, baseImageId: item.id, parentId: item.id, options: { scene: 'snow' } },
});
assert.equal(edited.status, 200);
assert.equal(edited.json.item.baseImageId, item.id);
assert.equal(edited.json.item.parentId, item.id);
assert.notEqual(edited.json.item.shootId, item.shootId);
assert.equal(generationRequests[0].body.image.length, 3);
assert.match(generationRequests[0].body.prompt, /参考图 3/);
const missingBase = await call('/wedding-studio/generate', {
  method: 'POST',
  body: { provider: 'seedream', refs, baseImageId: '99999999-9999-4999-8999-999999999999' },
});
assert.equal(missingBase.status, 404);
assert.equal(missingBase.json.code, 'missing_base');
console.log('PASS generate + persistence + base image');

// 8. History ordering and favorites.
const history = await call('/wedding-studio/history');
assert.equal(history.status, 200);
assert.equal(history.json.items.length, 2);
assert.equal(history.json.items[0].id, edited.json.item.id);
const favorite = await call('/wedding-studio/favorite', { method: 'POST', body: { id: item.id, favorite: true } });
assert.equal(favorite.status, 200);
assert.equal(favorite.json.item.favorite, true);
const afterFavorite = await call('/wedding-studio/history');
assert.equal(afterFavorite.json.items.find(entry => entry.id === item.id).favorite, true);
const invalidFavorite = await call('/wedding-studio/favorite', { method: 'POST', body: { id: 'nope', favorite: true } });
assert.equal(invalidFavorite.status, 400);
const unknownFavorite = await call('/wedding-studio/favorite', { method: 'POST', body: { id: '99999999-9999-4999-8999-999999999999', favorite: true } });
assert.equal(unknownFavorite.status, 404);
console.log('PASS history + favorite');

// 8b. Torn/orphan files are swept on the next save, and parallel saves are
// serialized by the store queue.
const storePath = path.join(testHome, 'wedding-studio', 'images');
await fs.writeFile(path.join(storePath, 'orphan.png'), PNG_BYTES);
await fs.writeFile(path.join(storePath, 'torn.json'), '{not json');
await fs.writeFile(path.join(storePath, 'partial.tmp'), 'x');
globalThis.fetch = async () => b64Response();
const parallelGenerations = await Promise.all([0, 1, 2, 3].map(() => call('/wedding-studio/generate', {
  method: 'POST',
  body: { provider: 'seedream', refs, options: {} },
})));
assert.ok(parallelGenerations.every(generation => generation.status === 200), 'parallel saves must succeed');
const sweptNames = await fs.readdir(storePath);
assert.equal(sweptNames.includes('orphan.png'), false, 'orphan image should be swept');
assert.equal(sweptNames.includes('torn.json'), false, 'unparseable metadata should be swept');
assert.equal(sweptNames.some(name => name.endsWith('.tmp')), false, 'temp files should be swept');
const parallelHistory = await call('/wedding-studio/history');
const parallelItem = parallelHistory.json.items[0];
const parallelFavorite = await Promise.all([
  call('/wedding-studio/favorite', { method: 'POST', body: { id: parallelItem.id, favorite: true } }),
  call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } }),
]);
assert.equal(parallelFavorite[0].status, 200);
assert.equal(parallelFavorite[1].status, 200);
for (const entry of (await call('/wedding-studio/history')).json.items) {
  const metaPath = path.join(storePath, entry.id + '.json');
  JSON.parse(await fs.readFile(metaPath, 'utf8'));
}
console.log('PASS store sweep + serialized writes');

// 9. Compatible channel request body and a URL result are guarded.
credentials.store.set('WEDDING_STUDIO_COMPATIBLE_API_KEY', 'compat-key-999999');
generationRequests.length = 0;
globalThis.fetch = async (url, init) => {
  generationRequests.push({ url: String(url), body: JSON.parse(init.body) });
  return b64Response();
};
const compatible = await call('/wedding-studio/generate', {
  method: 'POST',
  body: {
    provider: 'compatible',
    refs,
    options: {},
    model: 'Qwen/Qwen-Image-Edit-2509',
  },
});
assert.equal(compatible.status, 200);
assert.equal(compatible.json.item.provider, 'compatible');
assert.equal(compatible.json.item.model, 'Qwen/Qwen-Image-Edit-2509');
assert.equal(generationRequests.at(-1).url, 'https://api.siliconflow.cn/v1/images/generations');
assert.ok(generationRequests.at(-1).body.image2.length > 0);
assert.equal(generationRequests.at(-1).body.image3, undefined);

const guardCalls = [];
globalThis.fetch = async (url, init) => {
  guardCalls.push(String(url));
  return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ url: 'https://127.0.0.1/a.png' }] }), headers: { get: () => 'application/json' }, body: null };
};
const privateURL = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
assert.equal(privateURL.status, 502);
assert.equal(privateURL.json.code, 'upstream');
assert.match(privateURL.json.error, /内网/);
assert.equal(guardCalls.length, 1, 'the private URL must not be fetched');

globalThis.fetch = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: [{ url: 'http://example.com/a.png' }] }), headers: { get: () => 'application/json' }, body: null });
const httpURL = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
assert.equal(httpURL.status, 502);
assert.match(httpURL.json.error, /HTTPS/);
console.log('PASS compatible channel + result URL guard');

// 10. Upstream failures are classified for the browser.
globalThis.fetch = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'invalid api key' } }), headers: { get: () => 'application/json' }, body: null });
const upstreamError = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
assert.equal(upstreamError.status, 502);
assert.equal(upstreamError.json.code, 'auth');
assert.match(upstreamError.json.error, /HTTP 401/);
assert.match(upstreamError.json.error, /invalid api key/);

globalThis.fetch = async () => ({
  ok: false,
  status: 400,
  text: async () => JSON.stringify({ error: { message: 'InputImageSensitiveContentDetected.PrivacyInformation' } }),
  headers: { get: () => 'application/json' },
  body: null,
});
const personError = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
assert.equal(personError.status, 502);
assert.equal(personError.json.code, 'person');
assert.equal(personError.json.retryProvider, 'compatible');
console.log('PASS upstream error classification');

// 11. Image route: GET, HEAD, missing, invalid.
const image = await call('/wedding-studio/image', { query: '?id=' + item.id });
assert.equal(image.status, 200);
assert.equal(image.headers['content-type'], 'image/png');
assert.ok(Buffer.from(image.body).length > 0);
const head = await call('/wedding-studio/image', { method: 'HEAD', query: '?id=' + item.id });
assert.equal(head.status, 200);
assert.equal(head.body, '');
const missing = await call('/wedding-studio/image', { query: '?id=99999999-9999-4999-8999-999999999999' });
assert.equal(missing.status, 404);
const invalid = await call('/wedding-studio/image', { query: '?id=../../etc/passwd' });
assert.equal(invalid.status, 400);
console.log('PASS image route');

// 12. Delete one result, then clear all.
const removed = await call('/wedding-studio/clear', { method: 'POST', body: { id: item.id } });
assert.equal(removed.json.removed, true);
const afterDelete = await call('/wedding-studio/history');
assert.equal(afterDelete.json.items.some(entry => entry.id === item.id), false);
const clearAll = await call('/wedding-studio/clear', { method: 'POST', body: {} });
assert.equal(clearAll.json.removed, 'all');
const empty = await call('/wedding-studio/history');
assert.equal(empty.json.items.length, 0);
console.log('PASS clear routes');

// 13. Retention: a favorite survives pruning even when it is the oldest record.
globalThis.fetch = async () => b64Response();
const favoriteOld = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
await call('/wedding-studio/favorite', { method: 'POST', body: { id: favoriteOld.json.item.id, favorite: true } });
for (let index = 0; index < 61; index += 1) {
  const generatedItem = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
  assert.equal(generatedItem.status, 200);
}
const retained = await call('/wedding-studio/history');
assert.equal(retained.status, 200);
assert.ok(retained.json.items.some(entry => entry.id === favoriteOld.json.item.id), 'favorited result must survive pruning');
assert.equal(retained.json.items.length, 61, '59 newest normal results plus the protected favorite');
console.log('PASS retention protects favorites');

// 14. A long continue-editing chain is capped at MAX_HISTORY + MAX_PROTECTED
// and dangling baseImageId/parentId references are cleared instead of pointing
// at deleted records.
await call('/wedding-studio/clear', { method: 'POST', body: {} });
const chainIds = [];
const chainBase = Date.now() - 1_000_000;
for (let index = 0; index < 85; index += 1) {
  const id = crypto.randomUUID();
  const meta = {
    id,
    createdAt: chainBase + index,
    prompt: 'chain prompt',
    provider: 'seedream',
    model: 'doubao-seedream-5-5-261028',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    aspect: '3:4',
    tier: '1.5K',
    mediaType: 'image/png',
    options: {},
    extraPrompt: '',
    shootId: id,
    parentId: null,
    suiteId: null,
    baseImageId: index === 0 ? null : chainIds[index - 1],
    favorite: false,
    elapsedMs: 1000,
  };
  chainIds.push(id);
  await fs.writeFile(path.join(storePath, id + '.json'), JSON.stringify(meta), 'utf8');
  await fs.writeFile(path.join(storePath, id + '.png'), PNG_BYTES);
}
globalThis.fetch = async () => b64Response();
const chainTail = await call('/wedding-studio/generate', { method: 'POST', body: { provider: 'seedream', refs, options: {} } });
assert.equal(chainTail.status, 200);
const chainHistory = await call('/wedding-studio/history');
assert.equal(chainHistory.json.items.length, 80, '60 newest + at most 20 protected records');
assert.equal(await fs.stat(path.join(storePath, chainIds[5] + '.json')).then(() => true, () => false), false, 'oldest protected record should be dropped');
const survivingChainMeta = JSON.parse(await fs.readFile(path.join(storePath, chainIds[6] + '.json'), 'utf8'));
assert.equal(survivingChainMeta.baseImageId, null, 'dangling baseImageId must be cleared');
assert.ok(chainHistory.json.items.some(entry => entry.id === chainIds[6]), 'records from the retained protected window stay');
console.log('PASS continue-editing chain cap');

await fs.rm(testHome, { recursive: true, force: true });
console.log('ALL HOST TESTS PASSED');
