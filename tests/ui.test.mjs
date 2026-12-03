/**
 * Browser-half tests for the wedding studio plugin in jsdom + React 18.
 * Run from this directory (`tests/`): `npm install && node ui.test.mjs`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { JSDOM } from 'jsdom';
import { publicCatalog } from '../prompt.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const GENERATED_ID = '11111111-2222-4333-8444-555555555555';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
  url: 'http://127.0.0.1:64488/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.HTMLElement = window.HTMLElement;
globalThis.HTMLInputElement = window.HTMLInputElement;
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;
globalThis.localStorage = window.localStorage;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
const context = dom.getInternalVMContext();

// jsdom gaps the client code relies on.
window.URL.createObjectURL = () => 'blob:fake';
window.URL.revokeObjectURL = () => {};
window.Image = class FakeImage {
  set src(value) {
    this._src = value;
    setTimeout(() => {
      this.naturalWidth = 900;
      this.naturalHeight = 1200;
      if (typeof this.onload === 'function') this.onload();
    }, 0);
  }
};
window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,' + PNG;

const fetchCalls = [];
let generationCount = 0;
window.fetch = async (input, init = {}) => {
  const url = String(input);
  const body = init.body ? JSON.parse(init.body) : undefined;
  fetchCalls.push({ url, body });
  const respond = (status, payload) => ({ ok: status >= 200 && status < 300, status, json: async () => payload, headers: { get: () => 'application/json' } });
  if (url.includes('/wedding-studio/options')) {
    return respond(200, {
      ok: true,
      providers: [
        {
          id: 'seedream',
          label: { zh: '火山方舟 Seedream', en: 'Volcengine Ark Seedream' },
          defaultBaseURL: 'https://ark.cn-beijing.volces.com/api/v3',
          defaultModel: 'doubao-seedream-5-5-261028',
          docURL: 'https://console.volcengine.com/ark',
          hint: { zh: '在火山方舟控制台开通图片生成。', en: 'Enable image generation in Ark.' },
          modelOptions: ['doubao-seedream-5-5-261028', 'doubao-seedream-5-0-pro-260628'],
        },
        {
          id: 'compatible',
          label: { zh: '硅基流动 / OpenAI 兼容渠道', en: 'SiliconFlow / OpenAI-compatible' },
          defaultBaseURL: 'https://api.siliconflow.cn/v1',
          defaultModel: 'Qwen/Qwen-Image-Edit-2509',
          docURL: 'https://www.siliconflow.cn',
          hint: { zh: '默认填写硅基流动地址。', en: 'Defaults to SiliconFlow.' },
          modelOptions: ['Qwen/Qwen-Image-Edit-2509'],
        },
      ],
      groups: publicCatalog(),
    });
  }
  if (url.includes('/wedding-studio/status')) return respond(200, { ok: true, provider: 'seedream', configured: false, writable: true });
  if (url.includes('/wedding-studio/key')) return respond(200, { ok: true, configured: true });
  if (url.includes('/wedding-studio/history')) return respond(200, { ok: true, items: [] });
  if (url.includes('/wedding-studio/prompt')) return respond(200, { ok: true, prompt: '预览提示词：半身构图', options: {} });
  if (url.includes('/wedding-studio/clear')) return respond(200, { ok: true, removed: 'all' });
  if (url.includes('/wedding-studio/generate')) {
    generationCount += 1;
    return respond(200, {
      ok: true,
      item: {
        id: GENERATED_ID,
        createdAt: Date.now(),
        provider: 'seedream',
        model: 'doubao-seedream-5-5-261028',
        prompt: 'TEST PROMPT WITH 参考图 1',
        aspect: '3:4',
        tier: '2K',
        mediaType: 'image/png',
        url: '/wedding-studio/image?id=' + GENERATED_ID,
        elapsedMs: 1234,
      },
    });
  }
  return respond(404, { ok: false, error: 'unexpected route ' + url });
};

// Load the plugin module the way the module loader does.
let registration;
window.__ModuleLoader__ = { load(reg) { registration = reg; } };
const code = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
vm.runInContext(code, context);
assert.ok(registration, 'module loader registration missing');
assert.equal(registration.id, 'dsh-wedding-studio');

const plugin = registration.factory(id => {
  if (id === 'react') return React;
  throw new Error('unexpected require: ' + id);
});
assert.ok(plugin && typeof plugin.apply === 'function');

const registrations = { tabTypes: [], slots: [] };
const dictionaries = {};
const ctx = {
  effect(fn) { return fn(); },
  locale: {
    bind: ns => key => dictionaries[ns]?.[key] ?? key,
    register(ns, dicts) { dictionaries[ns] = dicts.zh; return () => {}; },
    getSnapshot: () => ({ active: 'zh' }),
  },
  sidebarRightTabs: { register(definition) { registrations.tabTypes.push(definition); return () => {}; } },
  sidebarRight: { openTab() {} },
  slots: {
    inject(name, factory) { return factory(); },
    register(options, component) { registrations.slots.push({ options, component }); return () => {}; },
  },
};
plugin.apply(ctx);

assert.equal(registrations.tabTypes.length, 1);
const type = registrations.tabTypes[0];
assert.equal(type.id, 'dsh-wedding-studio');
assert.equal(type.kind, 'wedding-studio');
assert.equal(type.keepMounted, true);
assert.equal(type.guide.length, 1);
assert.equal(typeof type.guide[0].icon, 'function');
assert.equal(type.title(), '婚纱照工作台');

const bodyRegistration = registrations.slots.find(item => item.options.name === 'sidebar.right.pane.tab');
assert.ok(bodyRegistration, 'sidebar tab body not registered');
const composerRegistration = registrations.slots.find(item => item.options.name === 'conversation.composer.dock');
assert.ok(composerRegistration, 'composer entry not registered');

const container = window.document.getElementById('host');
const root = createRoot(container);

async function flush(ms = 30) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
}

await act(async () => { root.render(React.createElement(bodyRegistration.component)); });
await flush(80);

const text = () => container.textContent ?? '';
const buttons = () => [...container.querySelectorAll('button')];
const buttonByText = label => buttons().find(button => button.textContent.trim() === label);
const click = async element => {
  assert.ok(element, 'element to click missing');
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  await flush(40);
};

assert.match(text(), /婚纱照工作台/);
assert.match(text(), /参考照片/);
assert.match(text(), /新郎/);
assert.match(text(), /新娘/);
assert.match(text(), /一键生成婚纱照/);
assert.equal(container.querySelectorAll('select').length >= 8, true);
assert.ok(container.querySelector('style'), 'component style missing');
// First run auto-opens settings with the provider hint.
assert.match(text(), /接口设置/);
assert.match(text(), /在火山方舟控制台开通图片生成/);
console.log('PASS initial render + first-run guidance');

// Generate without photos.
await click(buttonByText('一键生成婚纱照'));
assert.match(text(), /请先上传新郎和新娘两张参考照片/);
console.log('PASS missing-reference guard');

// Upload two photos.
const fileInputs = container.querySelectorAll('input[type=file]');
assert.equal(fileInputs.length, 2);
const { File } = window;
async function upload(input, name) {
  const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await flush(40);
}
await upload(fileInputs[0], 'groom.png');
await upload(fileInputs[1], 'bride.png');
assert.equal(container.querySelectorAll('img.ws-photo-image').length, 2);
console.log('PASS photo upload + preview');

// Consent guard.
await click(buttonByText('一键生成婚纱照'));
assert.match(text(), /我确认使用的是本人或已获得两位当事人授权的照片/);
const consentBox = container.querySelector('input[type=checkbox]');
assert.ok(consentBox);
await click(consentBox);
console.log('PASS consent guard');

// Generate and show the persisted result.
await click(buttonByText('一键生成婚纱照'));
assert.equal(generationCount, 1);
const generateCall = fetchCalls.find(call => call.url.includes('/wedding-studio/generate'));
assert.equal(generateCall.body.refs.length, 2);
assert.equal(generateCall.body.options.tier, '1.5K');
const resultImage = container.querySelector('img.ws-result-image');
assert.ok(resultImage, 'result image missing');
assert.equal(resultImage.getAttribute('src'), '/wedding-studio/image?id=' + GENERATED_ID);
assert.match(text(), /结果保存在本机/);
console.log('PASS generate + persisted result');

// Prompt preview loads on demand.
const details = container.querySelector('details.ws-preview');
assert.ok(details, 'prompt preview missing');
await act(async () => {
  details.open = true;
  details.dispatchEvent(new window.Event('toggle'));
});
await flush(40);
assert.ok(fetchCalls.some(call => call.url.includes('/wedding-studio/prompt')), 'prompt route not called');
assert.match(text(), /预览提示词/);
console.log('PASS prompt preview');

// Save a key through the settings form.
const keyInput = container.querySelector('input[type=password]');
assert.ok(keyInput, 'key input missing');
const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
await act(async () => {
  setValue.call(keyInput, 'sk-test-abcdef');
  const { Simulate } = await import('react-dom/test-utils');
  Simulate.change(keyInput, { target: { value: 'sk-test-abcdef' } });
});
await flush(20);
await click(buttonByText('保存'));
const keyCall = fetchCalls.find(call => call.url.includes('/wedding-studio/key'));
assert.ok(keyCall, 'key route not called');
assert.equal(keyCall.body.provider, 'seedream');
assert.equal(keyCall.body.apiKey, 'sk-test-abcdef');
console.log('PASS settings + key save');

// Clear history with the two-step confirmation.
await click(buttonByText('清空记录'));
assert.ok(buttonByText('再点一次确认清空'), 'clear confirmation missing');
await click(buttonByText('再点一次确认清空'));
assert.ok(fetchCalls.some(call => call.url.includes('/wedding-studio/clear')), 'clear route not called');
assert.equal(container.querySelector('img.ws-result-image'), null);
assert.match(text(), /生成的照片会出现在这里/);
console.log('PASS clear history');

await act(async () => { root.unmount(); });

// Composer entry renders and opens the tab.
const composerContainer = window.document.createElement('div');
window.document.body.appendChild(composerContainer);
const composerRoot = createRoot(composerContainer);
await act(async () => { composerRoot.render(React.createElement(composerRegistration.component, { open: () => {}, text: '婚纱照' })); });
assert.match(composerContainer.textContent, /婚纱照/);
await act(async () => { composerRoot.unmount(); });
console.log('PASS composer entry');

console.log('ALL UI TESTS PASSED');
