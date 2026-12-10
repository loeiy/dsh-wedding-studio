/**
 * Browser-half tests for the wedding studio plugin in jsdom + React 18.
 * Run from this directory (`tests/`): `npm install && node ui.test.mjs`.
 *
 * The Host is mocked with a small in-memory image service: every generate
 * request returns a distinct stored item derived from the request body, so
 * the tests can assert shoot/suite/base-image grouping and the run planner.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, Simulate } from 'react-dom/test-utils';
import { JSDOM } from 'jsdom';
import { publicCatalog } from '../prompt.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};

const fetchCalls = [];
const statusState = { seedream: false, compatible: false };
const historyItems = [];
let generated = 0;

const uuid = () => crypto.randomUUID();

window.fetch = async (input, init = {}) => {
  const url = String(input);
  const body = init.body ? JSON.parse(init.body) : undefined;
  fetchCalls.push({ url, body });
  const respond = (status, payload) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    headers: { get: () => 'application/json' },
  });
  if (url.includes('/wedding-studio/options')) {
    return respond(200, {
      ok: true,
      providers: [
        {
          id: 'seedream',
          label: '火山方舟 Seedream',
          defaultBaseURL: 'https://ark.cn-beijing.volces.com/api/v3',
          defaultModel: 'doubao-seedream-5-5-261028',
          docURL: 'https://console.volcengine.com/ark',
          hint: '在火山方舟控制台开通「图片生成」。',
          modelOptions: ['doubao-seedream-5-5-261028', 'doubao-seedream-5-0-pro-260628'],
          capabilities: { maxRefs: 3, baseImage: true, tiers: ['1K', '1.5K', '2K'], aspects: ['3:4'], showsPixels: true },
        },
        {
          id: 'compatible',
          label: '硅基流动 / OpenAI 兼容渠道',
          defaultBaseURL: 'https://api.siliconflow.cn/v1',
          defaultModel: 'Qwen/Qwen-Image-Edit-2509',
          docURL: 'https://www.siliconflow.cn',
          hint: '默认填写硅基流动地址。',
          modelOptions: ['Qwen/Qwen-Image-Edit-2509'],
          capabilities: { maxRefs: 3, baseImage: true, tiers: ['1K', '1.5K', '2K'], aspects: ['3:4'], showsPixels: false },
        },
      ],
      groups: publicCatalog(),
      sizes: { seedream: { '3:4': { '1K': '864x1152', '1.5K': '1344x1792', '2K': '1776x2368' } } },
      costs: { note: '参考价含 2 张输入参考图', seedream: { '1K': 0.13, '1.5K': 0.23, '2K': 0.33 } },
      defaults: {
        provider: 'seedream',
        options: { shotSize: 'half', camera: 'eye', outfit: 'white-dress', lighting: 'golden', scene: 'beach', style: 'realistic', aspect: '3:4', tier: '1.5K' },
      },
      limits: { candidates: 4, suiteScenes: 4, suiteSceneIds: ['beach', 'grass', 'church', 'oldtown', 'city', 'studio', 'snow'], references: 3, history: 60, bodyBytes: 33554432, imageBytes: 25165824, timeoutMs: 300000 },
    });
  }
  if (url.includes('/wedding-studio/status')) {
    const provider = new URL(url, 'http://127.0.0.1').searchParams.get('provider') ?? 'seedream';
    return respond(200, { ok: true, provider, configured: statusState[provider] === true, writable: true });
  }
  if (url.includes('/wedding-studio/key')) {
    const provider = body?.provider === 'compatible' ? 'compatible' : 'seedream';
    if (typeof body?.apiKey === 'string' && body.apiKey.length === 0) statusState[provider] = false;
    else statusState[provider] = true;
    return respond(200, { ok: true, configured: statusState[provider] });
  }
  if (url.includes('/wedding-studio/history')) return respond(200, { ok: true, items: historyItems.slice() });
  if (url.includes('/wedding-studio/prompt')) {
    return respond(200, { ok: true, prompt: '预览提示词：半身构图' + (body?.baseImageId ? ' 参考图 3' : ''), options: {} });
  }
  if (url.includes('/wedding-studio/favorite')) {
    const item = historyItems.find(entry => entry.id === body?.id);
    if (item === undefined) return respond(404, { ok: false, error: 'missing' });
    item.favorite = body.favorite === true;
    return respond(200, { ok: true, item: { ...item } });
  }
  if (url.includes('/wedding-studio/clear')) {
    if (body?.id !== undefined) {
      const index = historyItems.findIndex(entry => entry.id === body.id);
      if (index >= 0) historyItems.splice(index, 1);
    } else {
      historyItems.length = 0;
    }
    return respond(200, { ok: true, removed: body?.id !== undefined ? true : 'all' });
  }
  if (url.includes('/wedding-studio/generate')) {
    if (fetchCalls.__nextError !== undefined) {
      const error = fetchCalls.__nextError;
      fetchCalls.__nextError = undefined;
      return respond(502, error);
    }
    generated += 1;
    const id = uuid();
    const item = {
      id,
      createdAt: Date.now() + generated,
      provider: body?.provider ?? 'seedream',
      model: body?.model ?? 'doubao-seedream-5-5-261028',
      baseURL: body?.baseURL,
      prompt: 'TEST PROMPT WITH 参考图 1',
      options: body?.options,
      extraPrompt: body?.extraPrompt ?? '',
      aspect: body?.options?.aspect ?? '3:4',
      tier: body?.options?.tier ?? '1.5K',
      mediaType: 'image/png',
      shootId: body?.shootId ?? id,
      parentId: body?.parentId ?? null,
      suiteId: body?.suiteId ?? null,
      baseImageId: body?.baseImageId ?? null,
      favorite: false,
      elapsedMs: 1234,
      url: '/wedding-studio/image?id=' + id,
    };
    historyItems.unshift(item);
    return respond(200, { ok: true, item });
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
await flush(120);

const text = () => container.textContent ?? '';
const buttons = () => [...container.querySelectorAll('button')];
const buttonByText = label => buttons().find(button => button.textContent.trim() === label);
const click = async element => {
  assert.ok(element, 'element to click missing');
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  await flush(50);
};
const clickCheckbox = async labelText => {
  const label = [...container.querySelectorAll('label')].find(item => item.textContent.includes(labelText));
  assert.ok(label, 'checkbox label missing: ' + labelText);
  const box = label.querySelector('input[type=checkbox]');
  await click(box);
};
const fieldSelect = labelText => {
  const label = [...container.querySelectorAll('label.ws-field')].find(item => item.textContent.includes(labelText));
  assert.ok(label, 'field missing: ' + labelText);
  return label.querySelector('select');
};
const setSelect = async (select, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await act(async () => {
    setter.call(select, String(value));
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await flush(30);
};
const setInput = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    Simulate.change(input, { target: { value } });
  });
  await flush(20);
};
const setTextarea = async (area, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setter.call(area, value);
    Simulate.change(area, { target: { value } });
  });
  await flush(20);
};
const generateCalls = () => fetchCalls.filter(call => call.url.includes('/wedding-studio/generate'));

assert.match(text(), /婚纱照工作台/);
assert.match(text(), /参考照片/);
assert.match(text(), /新郎/);
assert.match(text(), /新娘/);
assert.match(text(), /景别/);
assert.match(text(), /火山方舟 Seedream/);
assert.equal(container.querySelectorAll('select').length >= 8, true);
assert.ok(container.querySelector('style'), 'component style missing');
assert.match(text(), /预计尺寸/);
assert.match(text(), /1344x1792/, 'seedream pixel size should be shown');
assert.match(text(), /参考成本：约 0\.23 元/);
assert.match(text(), /预计耗时：约 1 分钟/);
// First run auto-opens settings with the provider hint.
assert.match(text(), /接口设置/);
assert.match(text(), /在火山方舟控制台开通/);
console.log('PASS initial render + first-run guidance + size hint');

// Generate without photos.
await click(buttonByText('生成婚纱照'));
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
await click(buttonByText('生成婚纱照'));
assert.match(text(), /我确认使用的是本人或已获得两位当事人授权的照片/);
const consent = [...container.querySelectorAll('label.ws-consent input')][0];
await click(consent);
console.log('PASS consent guard');

// Save keys for both channels so compare mode is available.
const keyInput = container.querySelector('input[type=password]');
await setInput(keyInput, 'sk-seedream-123456');
await click(buttonByText('保存'));
assert.equal(statusState.seedream, true);
const providerSelect = fieldSelect('生图渠道');
await setSelect(providerSelect, 'compatible');
const compatibleKeyInput = container.querySelector('input[type=password]');
await setInput(compatibleKeyInput, 'sk-compatible-123456');
await click(buttonByText('保存'));
assert.equal(statusState.compatible, true);
await setSelect(providerSelect, 'seedream');
console.log('PASS settings + key save');

// Default single-candidate generation.
const before = generateCalls().length;
await click(buttonByText('生成婚纱照'));
assert.equal(generateCalls().length, before + 1);
const firstCall = generateCalls().at(-1);
assert.equal(firstCall.body.refs.length, 2);
assert.equal(firstCall.body.provider, 'seedream');
assert.match(firstCall.body.shootId, /^[0-9a-f-]{36}$/);
assert.equal(firstCall.body.baseImageId, undefined);
assert.equal(firstCall.body.suiteId, undefined);
assert.equal(container.querySelectorAll('img.ws-shot-image').length, 1);
assert.match(text(), /生成结果/);
console.log('PASS single-candidate generation');

// Two candidates share one shoot.
const candidateSelect = container.querySelector('select.ws-count-select');
await setSelect(candidateSelect, 2);
const beforeCandidates = generateCalls().length;
await click(buttonByText('生成婚纱照'));
assert.equal(generateCalls().length, beforeCandidates + 2);
const batchCalls = generateCalls().slice(-2);
assert.equal(batchCalls[0].body.shootId, batchCalls[1].body.shootId);
assert.notEqual(batchCalls[0].body.shootId, firstCall.body.shootId);
assert.equal(container.querySelectorAll('section.ws-shot').length, 2, 'two shoots expected');
await setSelect(candidateSelect, 1);
// Version numbers come from the full shoot, so the favorites filter still
// labels the second candidate "第 2 版" even though it is shown alone.
const candidateStars = container.querySelectorAll('section.ws-shot')[0].querySelectorAll('button[aria-pressed]');
assert.equal(candidateStars.length, 2, 'two candidate cards expected');
await click(candidateStars[1]);
const favoriteFilterEarly = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === '收藏');
await click(favoriteFilterEarly);
assert.match(text(), /第 2 版/);
const allFilterEarly = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === '全部');
await click(allFilterEarly);
const starsAfterFilter = container.querySelectorAll('section.ws-shot')[0].querySelectorAll('button[aria-pressed]');
await click(starsAfterFilter[1]);
console.log('PASS multiple candidates + shoot grouping');

// Suite mode: one image per selected scene.
await clickCheckbox('套系生成');
const sceneChips = [...container.querySelectorAll('button.ws-chip')];
assert.ok(sceneChips.length >= 7, 'scene chips missing');
const suiteButton = buttonByText('生成套系');
assert.ok(suiteButton, 'suite generate button missing');
const beforeSuite = generateCalls().length;
await click(suiteButton);
const suiteCalls = generateCalls().slice(beforeSuite);
assert.equal(suiteCalls.length, 2, 'two suite scenes should generate two images');
assert.equal(suiteCalls[0].body.suiteId, suiteCalls[1].body.suiteId);
assert.match(suiteCalls[0].body.suiteId, /^[0-9a-f-]{36}$/);
assert.notEqual(suiteCalls[0].body.options.scene, suiteCalls[1].body.options.scene);
assert.match(text(), /套系/);
await clickCheckbox('套系生成');
console.log('PASS scene suite');

// Compare mode: same parameters, two providers.
await clickCheckbox('双模型对比');
const beforeCompare = generateCalls().length;
await click(buttonByText('生成婚纱照'));
const compareCalls = generateCalls().slice(beforeCompare);
assert.equal(compareCalls.length, 2);
assert.deepEqual(compareCalls.map(call => call.body.provider), ['seedream', 'compatible']);
assert.equal(compareCalls[0].body.shootId, compareCalls[1].body.shootId);
assert.match(text(), /对比/);
await clickCheckbox('双模型对比');
console.log('PASS dual-model compare');

// Continue editing: reuse the newest result as reference 3.
const editButton = buttonByText('继续编辑');
assert.ok(editButton, 'continue-edit button missing');
await click(editButton);
assert.match(text(), /底图（参考图 3）/);
const targetImageId = container.querySelector('img.ws-shot-image').getAttribute('src').split('id=')[1];
const beforeEdit = generateCalls().length;
await click(buttonByText('生成婚纱照'));
assert.equal(generateCalls().length, beforeEdit + 1);
const editCall = generateCalls().at(-1);
assert.equal(editCall.body.baseImageId, targetImageId);
assert.equal(editCall.body.parentId, targetImageId);
assert.match(text(), /继续编辑自上一张/);
console.log('PASS continue editing + base image');

// Retake appends to the same shoot.
const retakeButtons = buttons().filter(button => button.textContent.trim() === '本组补拍');
assert.ok(retakeButtons.length > 0, 'retake button missing');
const beforeRetake = generateCalls().length;
await click(retakeButtons[0]);
assert.equal(generateCalls().length, beforeRetake + 1);
const retakeCall = generateCalls().at(-1);
assert.equal(retakeCall.body.shootId, editCall.body.shootId, 'retake must append to the edited shoot');
console.log('PASS retake into same shoot');

// Favorite the newest result and filter by favorites.
const favoriteButton = buttons().find(button => button.getAttribute('aria-pressed') !== null);
assert.ok(favoriteButton, 'favorite button missing');
await click(favoriteButton);
assert.ok(fetchCalls.some(call => call.url.includes('/wedding-studio/favorite')), 'favorite route not called');
const filterButtons = buttons().filter(button => ['全部', '收藏'].includes(button.textContent.trim()));
assert.equal(filterButtons.length, 2);
await click(filterButtons.find(button => button.textContent.trim() === '收藏'));
assert.ok(container.querySelectorAll('img.ws-shot-image').length >= 1);
console.log('PASS favorites');

// Parameter presets: save the current parameters and re-apply them.
await setSelect(fieldSelect('场景'), 'snow');
const presetNameInput = container.querySelector('.ws-preset-name');
await setInput(presetNameInput, '雪景预设');
await click(buttonByText('保存当前参数'));
assert.match(text(), /预设已保存/);
assert.ok(window.localStorage.getItem('wedding-studio.presets.v1').includes('雪景预设'));
const presetSelect = container.querySelector('select.ws-preset-select');
await setSelect(presetSelect, '雪景预设');
assert.equal(fieldSelect('场景').value, 'snow');
// Export writes the presets JSON into the textarea; import accepts a pasted list.
await click(buttonByText('导出'));
const presetArea = container.querySelector('.ws-preset-io-text');
assert.ok(presetArea, 'preset export textarea missing');
assert.match(presetArea.value, /雪景预设/);
await setTextarea(presetArea, JSON.stringify([{ name: '导入预设', options: { scene: 'snow' }, extraPrompt: '' }]));
const presetIOButtons = container.querySelectorAll('.ws-preset-io button');
assert.ok(presetIOButtons.length >= 2, 'preset import buttons missing');
await click(presetIOButtons[0]);
assert.match(text(), /预设已导入/);
const presetNames = [...container.querySelectorAll('select.ws-preset-select option')].map(option => option.textContent);
assert.ok(presetNames.includes('导入预设'), 'imported preset missing');
console.log('PASS parameter presets');

// Draft/final quick actions override the tier for one run.
const beforeDraft = generateCalls().length;
await click(buttonByText('试拍 1K'));
assert.equal(generateCalls().length, beforeDraft + 1);
assert.equal(generateCalls().at(-1).body.options.tier, '1K');
const beforeFinal = generateCalls().length;
await click(buttonByText('成片 2K'));
assert.equal(generateCalls().at(-1).body.options.tier, '2K');
assert.equal(generateCalls().length, beforeFinal + 1);
console.log('PASS draft/final quick actions');

// Real-person rejection offers a channel switch, which retries on the other channel.
fetchCalls.__nextError = { ok: false, error: '参考图可能被判定为含真人或敏感内容', code: 'person', retryProvider: 'compatible', suggestion: '换渠道' };
await click(buttonByText('生成婚纱照'));
assert.match(text(), /真人\/敏感内容/);
const switchButton = buttonByText('换渠道重试');
assert.ok(switchButton, 'switch-channel button missing');
const beforeSwitch = generateCalls().length;
await click(switchButton);
assert.equal(generateCalls().length, beforeSwitch + 1);
assert.equal(generateCalls().at(-1).body.provider, 'compatible');
console.log('PASS person rejection + channel switch');

// Prompt preview loads on demand and includes the base-image instruction.
const editButtonAgain = buttonByText('继续编辑');
assert.ok(editButtonAgain, 'continue-edit button missing before preview');
await click(editButtonAgain);
const details = container.querySelector('details.ws-preview');
await act(async () => {
  details.open = true;
  details.dispatchEvent(new window.Event('toggle'));
});
await flush(60);
const promptCalls = fetchCalls.filter(call => call.url.includes('/wedding-studio/prompt'));
assert.ok(promptCalls.length > 0, 'prompt route not called');
assert.ok(promptCalls.at(-1).body.baseImageId, 'prompt preview must send the selected base image');
assert.match(text(), /预览提示词/);
assert.match(text(), /参考图 3/);
console.log('PASS prompt preview');

// Clear history with the two-step confirmation.
await click(buttonByText('清空记录'));
assert.ok(buttonByText('再点一次确认清空'), 'clear confirmation missing');
await click(buttonByText('再点一次确认清空'));
assert.ok(fetchCalls.some(call => call.url.includes('/wedding-studio/clear')), 'clear route not called');
assert.equal(container.querySelector('img.ws-shot-image'), null);
assert.match(text(), /生成的照片会出现在这里/);
console.log('PASS clear history');

await act(async () => { root.unmount(); });

// After a reload the Host history is present but the photos and consent are
// not: retake must show the guard rather than crash on missing photos.
statusState.seedream = true;
statusState.compatible = true;
historyItems.push({
  id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  createdAt: Date.now(),
  provider: 'seedream',
  model: 'doubao-seedream-5-5-261028',
  baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
  prompt: 'historic prompt',
  options: { shotSize: 'half', camera: 'eye', outfit: 'white-dress', lighting: 'golden', scene: 'beach', style: 'realistic', aspect: '3:4', tier: '1.5K' },
  extraPrompt: '',
  aspect: '3:4',
  tier: '1.5K',
  mediaType: 'image/png',
  shootId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  parentId: null,
  suiteId: null,
  baseImageId: null,
  favorite: false,
  elapsedMs: 1000,
  url: '/wedding-studio/image?id=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
});
const reloadContainer = window.document.createElement('div');
window.document.body.appendChild(reloadContainer);
const reloadRoot = createRoot(reloadContainer);
await act(async () => { reloadRoot.render(React.createElement(bodyRegistration.component)); });
await flush(120);
const retakeAfterReload = [...reloadContainer.querySelectorAll('button')].find(button => button.textContent.trim() === '本组补拍');
assert.ok(retakeAfterReload, 'retake button missing after reload');
const beforeReloadRetake = fetchCalls.filter(call => call.url.includes('/wedding-studio/generate')).length;
await act(async () => { retakeAfterReload.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
await flush(60);
assert.match(reloadContainer.textContent, /请先上传新郎和新娘两张参考照片/);
assert.equal(fetchCalls.filter(call => call.url.includes('/wedding-studio/generate')).length, beforeReloadRetake, 'retake without photos must not call the Host');
await act(async () => { reloadRoot.unmount(); });
console.log('PASS retake guard after reload');

// Composer entry renders and opens the tab.
const composerContainer = window.document.createElement('div');
window.document.body.appendChild(composerContainer);
const composerRoot = createRoot(composerContainer);
await act(async () => { composerRoot.render(React.createElement(composerRegistration.component, { open: () => {}, text: '婚纱照' })); });
assert.match(composerContainer.textContent, /婚纱照/);
await act(async () => { composerRoot.unmount(); });
console.log('PASS composer entry');

console.log('ALL UI TESTS PASSED');
