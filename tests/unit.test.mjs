/**
 * Zero-dependency unit tests for the pure parts of the plugin: prompt
 * assembly, option catalog, provider size/error mapping and the result-URL
 * download guard. Run with `node tests/unit.test.mjs`.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { buildPrompt, cleanExtraPrompt, normalizeOptions, publicCatalog, DEFAULT_OPTIONS, MAX_CANDIDATES, SUITE_SCENES } from '../prompt.js';
import {
  MAX_REFERENCES,
  ProviderError,
  assertPublicImageURL,
  createPinnedLookup,
  downloadImageBytes,
  generateImage,
  isPrivateAddress,
  pixelsFor,
  providerCatalog,
  providerError,
  resolvePublicImageURL,
  seedreamSize,
  sniffMediaType,
} from '../providers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PUBLIC_ADDRESS = '93.184.216.34';

// 1. Size table mapping and pixel lookup.
assert.equal(seedreamSize('3:4', '1K'), '864x1152');
assert.equal(seedreamSize('3:4', '1.5K'), '1344x1792');
assert.equal(seedreamSize('3:4', '2K'), '1776x2368');
assert.equal(seedreamSize('16:9', '2K'), '2816x1584');
assert.equal(seedreamSize('unknown', '1K'), '864x1152', 'unknown ratio falls back to 3:4');
assert.equal(seedreamSize('3:4', 'unknown'), '1776x2368', 'unknown tier falls back to 2K');
assert.equal(pixelsFor('seedream', '9:16', '1K'), '800x1424');
assert.equal(pixelsFor('compatible', '3:4', '1K'), undefined);
console.log('PASS size table');

// 2. Option normalization and extra-prompt cleaning.
const normalized = normalizeOptions({ shotSize: 'closeup', camera: 'nope', scene: undefined });
assert.equal(normalized.shotSize, 'closeup');
assert.equal(normalized.camera, 'eye', 'invalid id falls back to the declared default');
assert.equal(normalized.scene, 'beach');
assert.equal(normalizeOptions({ shotSize: 'nope', tier: 'nope' }).shotSize, 'half', 'invalid id uses DEFAULT_OPTIONS, not the first catalog entry');
assert.equal(normalizeOptions({ shotSize: 'nope', tier: 'nope' }).tier, '1.5K');
assert.equal(Object.keys(normalized).length, 8);
assert.equal(cleanExtraPrompt('  两人牵手\u0001回眸  '), '两人牵手 回眸');
assert.equal(cleanExtraPrompt('x'.repeat(900)).length, 800);
assert.equal(cleanExtraPrompt(42), '');
assert.equal(DEFAULT_OPTIONS.tier, '1.5K');
assert.equal(MAX_CANDIDATES, 4);
assert.equal(SUITE_SCENES.length, 7);
assert.equal(MAX_REFERENCES, 3);
console.log('PASS option normalization');

// 3. Prompt assembly.
const prompt = buildPrompt(
  normalizeOptions({ shotSize: 'full', camera: 'low', outfit: 'hanfu', lighting: 'moon', scene: 'snow', style: 'film', aspect: '16:9' }),
  '手捧向日葵',
  {},
);
assert.match(prompt, /全身入画/);
assert.match(prompt, /低机位仰拍/);
assert.match(prompt, /凤冠霞帔/);
assert.match(prompt, /月夜冷色月光/);
assert.match(prompt, /雪地/);
assert.match(prompt, /胶片质感/);
assert.match(prompt, /16:9/);
assert.match(prompt, /额外要求：手捧向日葵/);
assert.doesNotMatch(prompt, /参考图 3/);
const basePrompt = buildPrompt(normalizeOptions({}), '', { hasBaseImage: true });
assert.match(basePrompt, /参考图 3 是上一版成片/);
assert.match(basePrompt, /参考图 1 与参考图 2 仍分别对应两位主角/);
const catalog = JSON.stringify(publicCatalog());
assert.ok(catalog.includes('全身'), 'public catalog keeps labels');
assert.ok(!catalog.includes('全身入画的中远景'), 'public catalog must not leak prompt phrases');
assert.equal(publicCatalog().shotSize.label, '景别', 'group labels are plain Chinese strings');
assert.equal(typeof publicCatalog().shotSize.entries[0].label, 'string', 'entry labels are plain strings');
console.log('PASS prompt assembly');

// 4. Private / reserved address classification.
for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.1.1', '0.0.0.0', '100.64.0.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '192.88.99.1', '192.0.2.1', '224.0.0.1', '::1', 'fe80::1', 'fc00::1', '2001:db8::1', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::a00:1', '2002:7f00:1::', '100::1']) {
  assert.equal(isPrivateAddress(address), true, address + ' should be private');
}
for (const address of ['8.8.8.8', '93.184.216.34', '2606:4700::1111', '2001:4860:4860::8888', 'not-an-ip']) {
  assert.equal(isPrivateAddress(address), address === 'not-an-ip', address);
}
console.log('PASS address classification');

// 5. Result-URL guard.
const publicLookup = async () => [{ address: PUBLIC_ADDRESS }];
const privateLookup = async () => [{ address: '10.0.0.7' }];
await assert.rejects(() => assertPublicImageURL('http://example.com/a.png'), /HTTPS/);
await assert.rejects(() => assertPublicImageURL('https://user:pass@example.com/a.png'), /凭据/);
await assert.rejects(() => assertPublicImageURL('https://localhost/a.png'), /本机/);
await assert.rejects(() => assertPublicImageURL('https://api.local/a.png'), /本机/);
await assert.rejects(() => assertPublicImageURL('https://10.0.0.1/a.png'), /内网/);
await assert.rejects(() => assertPublicImageURL('https://[::7f00:1]/a.png'), /内网/);
await assert.rejects(() => assertPublicImageURL('https://[64:ff9b::7f00:1]/a.png'), /内网/);
await assert.rejects(() => assertPublicImageURL('https://[2002:7f00:1::]/a.png'), /内网/);
await assert.rejects(() => assertPublicImageURL('https://198.51.100.1/a.png'), /内网/);
await assert.rejects(() => assertPublicImageURL('not a url'), /合法 URL/);
await assert.rejects(() => assertPublicImageURL('https://example.com/a.png', privateLookup), /内网/);
await assert.rejects(() => assertPublicImageURL('https://example.com/a.png', async () => { throw new Error('dns down'); }), /域名解析/);
const allowed = await assertPublicImageURL('https://example.com/a.png', publicLookup);
assert.equal(allowed.hostname, 'example.com');
const literal = await assertPublicImageURL('https://8.8.8.8/a.png');
assert.equal(literal.hostname, '8.8.8.8');
console.log('PASS URL guard');

// 6. Download guard with a stubbed fetch.
const imageResponse = () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
const headless = () => new Response(null, { status: 200, headers: { 'content-type': 'image/png' } });
const downloaded = await downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  fetchFn: async () => imageResponse(),
});
assert.equal(downloaded.mediaType, 'image/png');
assert.equal(downloaded.bytes.length, PNG.length);
const octet = await downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  fetchFn: async () => new Response(PNG, { status: 200, headers: { 'content-type': 'application/octet-stream' } }),
});
assert.equal(octet.mediaType, 'image/png', 'octet-stream falls back to magic-byte sniffing');
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  fetchFn: async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }),
}), /非图片/);
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  fetchFn: async () => headless(),
}), /空图片/);
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 2,
  lookupFn: publicLookup,
  fetchFn: async () => imageResponse(),
}), /字节上限/);
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  fetchFn: async () => new Response(PNG, { status: 500 }),
}), /HTTP 500/);
console.log('PASS download guard');

// 7. Pinned HTTPS path: the validated DNS answers are handed to https.request,
//    so the connection cannot re-resolve the hostname to a private address.
const resolved = await resolvePublicImageURL('https://example.com/a.png', publicLookup);
assert.equal(resolved.addresses.length, 1);
assert.equal(resolved.addresses[0].address, PUBLIC_ADDRESS);
const constLookup = createPinnedLookup([{ address: PUBLIC_ADDRESS, family: 4 }]);
let singleAnswer;
constLookup('example.com', {}, (error, address, family) => {
  assert.equal(error, null);
  singleAnswer = [address, family];
});
assert.deepEqual(singleAnswer, [PUBLIC_ADDRESS, 4]);
let allAnswers;
constLookup('example.com', { all: true }, (error, addresses) => {
  assert.equal(error, null);
  allAnswers = addresses;
});
assert.deepEqual(allAnswers, [{ address: PUBLIC_ADDRESS, family: 4 }]);
const fakePinnedRequest = (statusCode, headers, body) => (options, callback) => {
  assert.equal(options.hostname, 'example.com');
  assert.equal(options.servername, 'example.com');
  assert.equal(typeof options.lookup, 'function');
  let pinned;
  options.lookup('example.com', {}, (error, address, family) => {
    assert.equal(error, null);
    pinned = [address, family];
  });
  assert.deepEqual(pinned, [PUBLIC_ADDRESS, 4], 'the pinned lookup must return the validated address');
  const response = Readable.from(body === undefined ? [PNG] : [Buffer.from(body)]);
  response.statusCode = statusCode;
  response.headers = headers;
  const request = new EventEmitter();
  request.end = () => setImmediate(() => callback(response));
  request.destroy = () => {};
  return request;
};
const pinnedDownload = await downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  requestFn: fakePinnedRequest(200, { 'content-type': 'image/png', 'content-length': String(PNG.length) }),
});
assert.equal(pinnedDownload.mediaType, 'image/png');
assert.equal(pinnedDownload.bytes.length, PNG.length);
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  requestFn: fakePinnedRequest(302, { location: 'https://evil.example/b.png' }),
}), /HTTP 302/, 'redirects are not followed');
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  requestFn: fakePinnedRequest(200, { 'content-type': 'text/html' }, '<html>'),
}), /非图片/);
await assert.rejects(() => downloadImageBytes('https://example.com/a.png', {
  maxBytes: 1024,
  lookupFn: publicLookup,
  requestFn: fakePinnedRequest(200, { 'content-type': 'image/png', 'content-length': '999999' }),
}), /字节上限/);
const ipLiteralRequest = (options, callback) => {
  assert.equal(options.lookup, undefined, 'IP literals are already pinned');
  assert.equal(options.servername, undefined);
  const response = Readable.from([PNG]);
  response.statusCode = 200;
  response.headers = { 'content-type': 'image/png' };
  const request = new EventEmitter();
  request.end = () => setImmediate(() => callback(response));
  request.destroy = () => {};
  return request;
};
const literalDownload = await downloadImageBytes('https://8.8.8.8/a.png', {
  maxBytes: 1024,
  requestFn: ipLiteralRequest,
});
assert.equal(literalDownload.mediaType, 'image/png');
console.log('PASS pinned HTTPS download');

// 7. Provider error classification.
assert.equal(providerError(401, '{}').code, 'auth');
assert.equal(providerError(403, '{}').code, 'auth');
assert.equal(providerError(429, '{}').code, 'rate');
assert.equal(providerError(500, '{}').code, 'upstream');
const person = providerError(400, JSON.stringify({ error: { message: 'InputImageSensitiveContentDetected.PrivacyInformation' } }));
assert.equal(person.code, 'person');
assert.equal(person.retryProvider, 'compatible');
const generic = providerError(400, JSON.stringify({ error: { message: 'unknown model' } }));
assert.equal(generic.code, 'upstream');
assert.ok(generic instanceof ProviderError);
const catalogProviders = providerCatalog();
assert.equal(typeof catalogProviders[0].label, 'string');
assert.equal(typeof catalogProviders[0].hint, 'string');
console.log('PASS error classification');

// 8. Reference count enforcement happens before any network call.
await assert.rejects(() => generateImage({ provider: 'seedream', refs: ['only-one'], apiKey: 'x', baseURL: 'https://example.com/v1', model: 'm', prompt: 'p', aspect: '3:4', tier: '1K', maxBytes: 1024, signal: undefined }), /参考图数量/);
await assert.rejects(() => generateImage({ provider: 'seedream', refs: ['a', 'b', 'c', 'd'], apiKey: 'x', baseURL: 'https://example.com/v1', model: 'm', prompt: 'p', aspect: '3:4', tier: '1K', maxBytes: 1024, signal: undefined }), /参考图数量/);
console.log('PASS reference count');

// 9. The 24 MiB byte cap also applies to base64 payloads (checked before storing).
const hugeB64 = Buffer.alloc(2048, 1).toString('base64');
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({ data: [{ b64_json: hugeB64 }] }),
  headers: { get: () => 'application/json' },
  body: null,
});
await assert.rejects(() => generateImage({
  provider: 'seedream',
  refs: ['data:image/png;base64,' + PNG.toString('base64'), 'data:image/png;base64,' + PNG.toString('base64')],
  apiKey: 'x',
  baseURL: 'https://example.com/v1',
  model: 'm',
  prompt: 'p',
  aspect: '3:4',
  tier: '1K',
  signal: undefined,
  maxBytes: 1024,
}), /字节上限/);
console.log('PASS base64 byte cap');

// 9. MAGIC-byte sniffing.
assert.equal(sniffMediaType(PNG), 'image/png');
assert.equal(sniffMediaType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
assert.equal(sniffMediaType(Buffer.from('RIFF0000WEBP', 'ascii')), 'image/webp');
assert.equal(sniffMediaType(Buffer.from('GIF89a', 'ascii')), 'image/gif');
assert.equal(sniffMediaType(Buffer.from('hello', 'ascii')), undefined);
console.log('PASS magics');

console.log('ALL UNIT TESTS PASSED');
