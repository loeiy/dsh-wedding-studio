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
assert.equal(routes.size, 8, 'expected eight routes');
for (const route of ['/wedding-studio/options', '/wedding-studio/status', '/wedding-studio/key', '/wedding-studio/prompt', '/wedding-studio/history', '/wedding-studio/image', '/wedding-studio/clear', '/wedding-studio/generate']) {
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

// 1. Option catalog + model suggestions.
const options = await call('/wedding-studio/options');
assert.equal(options.status, 200);
assert.equal(options.json.ok, true);
assert.equal(options.json.providers.length, 2);
assert.equal(options.json.providers[0].id, 'seedream');
assert.ok(options.json.providers[0].modelOptions.includes('doubao-seedream-5-5-261028'));
for (const group of ['shotSize', 'camera', 'outfit', 'lighting', 'scene', 'style', 'aspect', 'tier']) {
  assert.ok(options.json.groups[group]?.entries?.length > 0, 'missing group ' + group);
}
console.log('PASS option catalog');

// 2. Prompt preview.
const preview = await call('/wedding-studio/prompt', {
  method: 'POST',
  body: { options: { shotSize: 'half', outfit: 'xinhua' }, extraPrompt: '海边下着小雨' },
});
assert.equal(preview.status, 200);
assert.match(preview.json.prompt, /半身构图/);
assert.match(preview.json.prompt, /秀禾服/);
assert.match(preview.json.prompt, /下着小雨/);
console.log('PASS prompt preview');

// 3. Admission rejection.
state.reject = 401;
const rejected = await call('/wedding-studio/options');
assert.equal(rejected.status, 401);
state.reject = undefined;
console.log('PASS admission');

// 4. Reference validation.
const noRef = await call('/wedding-studio/generate', { method: 'POST', body: { refs: [] } });
assert.equal(noRef.status, 400);
assert.match(noRef.json.error, /两张参考图/);
const badRef = await call('/wedding-studio/generate', { method: 'POST', body: { refs: ['nope', 'x'] } });
assert.equal(badRef.status, 400);
console.log('PASS validation');

// 5. Key save / status / clear.
const saved = await call('/wedding-studio/key', { method: 'POST', body: { provider: 'seedream', apiKey: 'test-key-123456' } });
assert.equal(saved.json.configured, true);
assert.equal(credentials.store.get('WEDDING_STUDIO_SEEDREAM_API_KEY'), 'test-key-123456');
const status = await call('/wedding-studio/status', { query: '?provider=seedream' });
assert.equal(status.json.configured, true);
const unknownProvider = await call('/wedding-studio/key', { method: 'POST', body: { provider: 'bogus', apiKey: 'test-key-123456' } });
assert.equal(unknownProvider.status, 400);
console.log('PASS key routes');

// 6. Generate through a mocked Ark upstream, persist, list, serve, delete.
const requests = [];
globalThis.fetch = async (url, init) => {
  requests.push({ url: String(url), init, body: JSON.parse(init.body) });
  return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: PNG }] }), headers: { get: () => 'application/json' }, body: null };
};
const generated = await call('/wedding-studio/generate', {
  method: 'POST',
  body: {
    provider: 'seedream',
    refs: ['data:image/png;base64,' + PNG, 'data:image/png;base64,' + PNG],
    options: { shotSize: 'half', camera: 'low', outfit: 'xinhua', lighting: 'golden', scene: 'beach', style: 'cinematic', aspect: '3:4', tier: '2K' },
    extraPrompt: '下着小雨',
  },
});
assert.equal(generated.status, 200);
assert.equal(generated.json.ok, true);
const item = generated.json.item;
assert.equal(item.mediaType, 'image/png');
assert.equal(item.model, 'doubao-seedream-5-5-261028');
assert.match(item.url, /^\/wedding-studio\/image\?id=/);
assert.match(item.prompt, /参考图 1/);
assert.ok(item.elapsedMs >= 0);
const request = requests[0];
assert.equal(request.url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations');
assert.equal(request.init.headers.authorization, 'Bearer test-key-123456');
assert.equal(request.body.image.length, 2);
assert.equal(request.body.size, '1776x2368');
assert.equal(request.body.watermark, false);
assert.equal(request.body.response_format, 'b64_json');

const stored = await fs.readdir(path.join(testHome, 'wedding-studio', 'images'));
assert.ok(stored.some(name => name.endsWith('.json')), 'metadata file missing');
assert.ok(stored.some(name => name.endsWith('.png')), 'image file missing');

const history = await call('/wedding-studio/history');
assert.equal(history.status, 200);
assert.equal(history.json.items.length, 1);
assert.equal(history.json.items[0].id, item.id);
assert.ok(history.json.items[0].prompt.length > 0);

const image = await call('/wedding-studio/image', { query: '?id=' + item.id });
assert.equal(image.status, 200);
assert.equal(image.headers['content-type'], 'image/png');
assert.ok(Buffer.from(image.body).length > 0);
const head = await call('/wedding-studio/image', { method: 'HEAD', query: '?id=' + item.id });
assert.equal(head.status, 200);
assert.equal(head.body, '');
const missing = await call('/wedding-studio/image', { query: '?id=00000000-0000-4000-8000-000000000000' });
assert.equal(missing.status, 404);
const invalid = await call('/wedding-studio/image', { query: '?id=../../etc/passwd' });
assert.equal(invalid.status, 400);
console.log('PASS generate + persistence + image route');

// 7. Delete one result, then clear all.
const removed = await call('/wedding-studio/clear', { method: 'POST', body: { id: item.id } });
assert.equal(removed.json.removed, true);
const afterDelete = await call('/wedding-studio/history');
assert.equal(afterDelete.json.items.length, 0);
const clearAll = await call('/wedding-studio/clear', { method: 'POST', body: {} });
assert.equal(clearAll.json.removed, 'all');
console.log('PASS clear routes');

// 8. Upstream failure surfaces a readable error.
globalThis.fetch = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'invalid api key' } }), headers: { get: () => 'application/json' }, body: null });
const upstreamError = await call('/wedding-studio/generate', {
  method: 'POST',
  body: { provider: 'seedream', refs: ['data:image/png;base64,' + PNG, 'data:image/png;base64,' + PNG], options: {} },
});
assert.equal(upstreamError.status, 502);
assert.match(upstreamError.json.error, /HTTP 401/);
assert.match(upstreamError.json.error, /invalid api key/);
console.log('PASS upstream error');

// 9. Compatible channel defaults.
credentials.store.set('WEDDING_STUDIO_COMPATIBLE_API_KEY', 'compat-key-999999');
const compatRequests = [];
globalThis.fetch = async (url, init) => {
  compatRequests.push({ url: String(url), body: JSON.parse(init.body) });
  return { ok: true, status: 200, text: async () => JSON.stringify({ images: [{ url: 'https://example.invalid/a.png' }] }), headers: { get: () => 'application/json' }, body: null };
};
// The URL result path downloads bytes; stub that second request too.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'https://example.invalid/a.png') {
    return { ok: true, status: 200, body: null, headers: { get: () => 'image/png' }, arrayBuffer: async () => Buffer.from(PNG, 'base64') };
  }
  return realFetch(url, init);
};
const compatible = await call('/wedding-studio/generate', {
  method: 'POST',
  body: {
    provider: 'compatible',
    baseURL: 'https://api.siliconflow.cn/v1',
    refs: ['data:image/png;base64,' + PNG, 'data:image/png;base64,' + PNG],
    options: {},
  },
});
assert.equal(compatible.status, 200);
assert.equal(compatible.json.item.provider, 'compatible');
assert.equal(compatible.json.item.model, 'Qwen/Qwen-Image-Edit-2509');
assert.equal(compatRequests.at(-1).url, 'https://api.siliconflow.cn/v1/images/generations');
assert.ok(compatRequests.at(-1).body.image2.length > 0);
console.log('PASS compatible channel');

await call('/wedding-studio/clear', { method: 'POST', body: {} });
await fs.rm(testHome, { recursive: true, force: true });
console.log('ALL HOST TESTS PASSED');
