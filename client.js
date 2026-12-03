/**
 * Browser half of the wedding studio plugin.
 *
 * Registers a right-sidebar tab type (with a guide card), its body – a
 * two-photo, parameter-driven wedding-photo workbench – and a small composer
 * entry that opens the tab. Generation and credentials are Host routes under
 * `/wedding-studio`; this module only renders the form and displays results.
 */
window.__ModuleLoader__.load({
  id: 'dsh-wedding-studio',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const NS = 'weddingStudio';
    const TAB_ID = 'dsh-wedding-studio';
    const TAB_KIND = 'wedding-studio';
    const ROUTE = '/wedding-studio';
    const SETTINGS_KEY = 'wedding-studio.settings.v1';

    /** Effective UI language for catalog labels. */
    const languageOf = (ctx) => {
      try {
        const active = ctx.locale?.getSnapshot?.()?.active;
        if (typeof active === 'string' && active.length > 0) return active.startsWith('en') ? 'en' : 'zh';
      } catch { /* fall through */ }
      return typeof navigator !== 'undefined' && navigator.language?.startsWith('en') ? 'en' : 'zh';
    };

    /** One labels object: the catalog labels and the UI copy. */
    const labelOf = (item, lang) => (item && item.label ? item.label[lang] ?? item.label.zh : '');

    /** Read persisted settings, tolerating corrupt or absent storage. */
    function loadSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw !== null) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            const channels = parsed.channels && typeof parsed.channels === 'object' ? parsed.channels : {};
            return {
              provider: parsed.provider === 'compatible' ? 'compatible' : 'seedream',
              channels: {
                seedream: { baseURL: channels.seedream?.baseURL ?? '', model: channels.seedream?.model ?? '' },
                compatible: { baseURL: channels.compatible?.baseURL ?? '', model: channels.compatible?.model ?? '' },
              },
            };
          }
        }
      } catch { /* ignore corrupt state */ }
      return { provider: 'seedream', channels: { seedream: { baseURL: '', model: '' }, compatible: { baseURL: '', model: '' } } };
    }

    /** Fetch a JSON route with same-origin credentials. */
    async function request(path, options) {
      const response = await fetch(ROUTE + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...options,
        headers: { 'content-type': 'application/json', ...(options?.headers ?? {}) },
      });
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error(`接口返回了无法解析的响应（HTTP ${String(response.status)}）`);
      }
      if (payload === null || typeof payload !== 'object') throw new Error('接口返回格式异常');
      if (!response.ok || payload.ok === false) throw new Error(payload.error ?? `请求失败（HTTP ${String(response.status)}）`);
      return payload;
    }

    /** Downscale a picked photo to a bounded JPEG data URL. */
    function readPhoto(file) {
      return new Promise((resolve, reject) => {
        if (!file || !/^image\//.test(file.type)) {
          reject(new Error('请选择 PNG、JPEG 或 WebP 图片'));
          return;
        }
        if (file.size > 25 * 1024 * 1024) {
          reject(new Error('单张照片不能超过 25 MB'));
          return;
        }
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
          try {
            const maxSide = 1400;
            const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const context = canvas.getContext('2d');
            if (context === null) throw new Error('浏览器无法处理这张图片');
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.88), name: file.name });
          } catch (error) {
            reject(error instanceof Error ? error : new Error('图片处理失败'));
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        };
        image.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('无法读取这张图片'));
        };
        image.src = objectUrl;
      });
    }

    /** The plugin's copy dictionaries. */
    const zh = {
      'tab.title': '婚纱照工作台',
      'guide.title': '婚纱照工作台',
      'guide.description': '双人真人参考，选景别、机位、穿搭、光影一键出图',
      'open.button': '婚纱照',
      'refs.title': '参考照片',
      'refs.groom': '新郎',
      'refs.bride': '新娘',
      'refs.upload': '上传头像照',
      'refs.replace': '点击更换',
      'refs.hint': '正面、清晰、光线均匀的照片效果最好；照片会作为参考图发送给所选生图服务。',
      'refs.consent': '我确认使用的是本人或已获得两位当事人授权的照片',
      'refs.notice': 'AI 合成的结果可能与本人存在差异；生图平台也可能因真人参考图拒绝生成。',
      'params.title': '拍摄参数',
      'extra.label': '补充要求（可选）',
      'extra.placeholder': '例如：下着小雨、手捧向日葵、加一只金毛…',
      'generate': '一键生成婚纱照',
      'generating': '正在生成，通常 20–60 秒…',
      'elapsed': '已用 {n} 秒',
      'needRefs': '请先上传新郎和新娘两张参考照片',
      'error.title': '出错了',
      'result.title': '生成结果',
      'result.download': '下载',
      'result.copyPrompt': '复制提示词',
      'result.copied': '已复制',
      'result.empty': '生成的照片会出现在这里。',
      'settings.title': '接口设置',
      'settings.provider': '生图渠道',
      'settings.baseURL': '接口地址',
      'settings.model': '模型',
      'settings.key': 'API Key',
      'settings.keyPlaceholder': '粘贴 API Key',
      'settings.save': '保存',
      'settings.clear': '清除',
      'settings.saved': '已保存',
      'settings.configured': 'Key 已配置',
      'settings.missing': '未配置 Key',
      'firstRun': '首次使用：先在「设置」里填写生图渠道的 API Key，再回来生成。',
      'settings.privacy': 'Key 保存在本机 DSH 凭据库；照片和提示词只发送给你选择的生图服务。',
      'settings.help': '火山方舟：控制台 → 开通「图片生成」→ 创建 API Key；模型 ID 在控制台模型列表中查看。',
      'settings.collapse': '收起',
      'settings.expand': '设置',
      'loading': '正在加载选项…',
      'loadFailed': '加载工作台选项失败',
      'retry': '重试',
      'cancel': '取消',
      'canceled': '已取消生成',
      'settings.needBaseURL': '这个渠道需要先填写接口地址，例如 https://api.siliconflow.cn/v1',
      'settings.goConfigure': '去设置',
      'result.copied': '已复制',
      'result.copyFailed': '复制失败，请手动选择提示词',
      'result.sessionOnly': '结果保存在本机，刷新或重开仍在；可随时下载或清空。',
      'result.persisted': '结果保存在本机（$DSH_HOME/wedding-studio），刷新或重开仍在。',
      'result.clear': '清空记录',
      'result.clearConfirm': '再点一次确认清空',
      'result.clearFail': '清空失败',
      'result.loadFail': '读取历史记录失败',
      'result.delete': '删除',
      'preview.title': '查看本次提示词',
      'preview.loading': '加载提示词…',
      'preview.fail': '获取提示词失败',
      'settings.modelHint': '可输入或从下拉建议里选模型 ID。',
      'retryGenerate': '重试生成',
    };
    const en = {
      'tab.title': 'Wedding studio',
      'guide.title': 'Wedding studio',
      'guide.description': 'Two real-photo references, shot size, camera, outfit and lighting in one click',
      'open.button': 'Wedding',
      'refs.title': 'Reference photos',
      'refs.groom': 'Groom',
      'refs.bride': 'Bride',
      'refs.upload': 'Upload portrait',
      'refs.replace': 'Click to replace',
      'refs.hint': 'Front-facing, sharp, evenly lit photos work best; the photos are sent to the chosen image service.',
      'refs.consent': 'I confirm these are photos of me or that I have permission from both people',
      'refs.notice': 'AI-composited results may differ from the real people, and the image service may reject real-person references.',
      'params.title': 'Shooting parameters',
      'extra.label': 'Extra notes (optional)',
      'extra.placeholder': 'e.g. light rain, sunflower bouquet, a golden retriever…',
      'generate': 'Generate wedding photo',
      'generating': 'Generating, usually 20–60 s…',
      'elapsed': '{n} s elapsed',
      'needRefs': 'Upload both the groom and the bride reference photos first',
      'error.title': 'Something went wrong',
      'result.title': 'Results',
      'result.download': 'Download',
      'result.copyPrompt': 'Copy prompt',
      'result.copied': 'Copied',
      'result.empty': 'Generated photos appear here.',
      'settings.title': 'API settings',
      'settings.provider': 'Provider',
      'settings.baseURL': 'Base URL',
      'settings.model': 'Model',
      'settings.key': 'API Key',
      'settings.keyPlaceholder': 'Paste your API key',
      'settings.save': 'Save',
      'settings.clear': 'Clear',
      'settings.saved': 'Saved',
      'settings.configured': 'Key configured',
      'settings.missing': 'Key missing',
      'firstRun': 'First run: add the image service API key under Settings, then generate.',
      'settings.privacy': 'The key is stored in the local DSH credential store; photos and prompts go only to the chosen image service.',
      'settings.help': 'Volcengine Ark: open the console, enable image generation, create an API key; the model ID is listed in the console.',
      'settings.collapse': 'Collapse',
      'settings.expand': 'Settings',
      'loading': 'Loading options…',
      'loadFailed': 'Failed to load the workbench options',
      'retry': 'Retry',
      'cancel': 'Cancel',
      'canceled': 'Generation canceled',
      'settings.needBaseURL': 'This channel needs a base URL first, for example https://api.siliconflow.cn/v1',
      'settings.goConfigure': 'Open settings',
      'result.copied': 'Copied',
      'result.copyFailed': 'Copy failed; select the prompt manually',
      'result.sessionOnly': 'Results live only in this workbench session; download them before closing the tab.',
      'result.persisted': 'Results are stored on this machine ($DSH_HOME/wedding-studio) and survive reloads.',
      'result.clear': 'Clear history',
      'result.clearConfirm': 'Click again to clear',
      'result.clearFail': 'Failed to clear history',
      'result.loadFail': 'Failed to load history',
      'result.delete': 'Delete',
      'preview.title': 'Preview this prompt',
      'preview.loading': 'Loading prompt…',
      'preview.fail': 'Failed to load the prompt',
      'settings.modelHint': 'Type a model ID or pick one of the suggestions.',
      'retryGenerate': 'Retry',
    };

    /** Two interlocking rings: the guide card glyph and the composer pill. */
    function RingsIcon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 36 36', 'aria-hidden': true, className: 'ws-rings' },
        h('g', { fill: 'none', strokeWidth: 2.8, strokeLinecap: 'round' },
          h('circle', { cx: 14, cy: 18, r: 7.6, stroke: 'var(--dsw-alias-brand-primary)' }),
          h('circle', { cx: 22, cy: 18, r: 7.6, stroke: 'var(--dsw-alias-state-warn-primary)' })));
    }

    /** A small pill button used by the composer entry. */
    function OpenButton(props) {
      const open = props.open;
      const text = typeof props.text === 'string' ? props.text : '婚纱照';
      return h('button', {
        type: 'button',
        className: 'ws-open',
        title: text,
        onClick: () => { if (typeof open === 'function') open(); },
      }, h(RingsIcon), text);
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        const t = (key) => {
          try {
            const bound = ctx.locale.bind(NS);
            const value = bound(key);
            return typeof value === 'string' && value !== key ? value : key;
          } catch {
            return key;
          }
        };
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'wedding-studio: dictionaries');

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => t('tab.title'),
          guide: [{
            id: 'studio',
            order: 45,
            title: () => t('guide.title'),
            description: () => t('guide.description'),
            icon: RingsIcon,
          }],
        }), 'wedding-studio: tab type');

        /** The workbench body. */
        function Workbench() {
          const [catalog, setCatalog] = useState(null);
          const [loadError, setLoadError] = useState('');
          const [settings, setSettings] = useState(loadSettings);
          const [status, setStatus] = useState({});
          const [photos, setPhotos] = useState({ groom: null, bride: null });
          const [consent, setConsent] = useState(false);
          const [options, setOptions] = useState({
            shotSize: 'half', camera: 'eye', outfit: 'white-dress', lighting: 'golden',
            scene: 'beach', style: 'realistic', aspect: '3:4', tier: '1.5K',
          });
          const [extraPrompt, setExtraPrompt] = useState('');
          const [busy, setBusy] = useState(false);
          const [elapsed, setElapsed] = useState(0);
          const [error, setError] = useState('');
          const [errorSettings, setErrorSettings] = useState(false);
          const [results, setResults] = useState([]);
          const [historyError, setHistoryError] = useState('');
          const [clearArmed, setClearArmed] = useState(false);
          const [preview, setPreview] = useState(null);
          const [previewLoading, setPreviewLoading] = useState(false);
          const [copiedId, setCopiedId] = useState(null);
          const [settingsOpen, setSettingsOpen] = useState(false);
          const [keyInput, setKeyInput] = useState('');
          const [savedHint, setSavedHint] = useState('');
          const timerRef = useRef(null);
          const copyTimerRef = useRef(null);
          const hintTimerRef = useRef(null);
          const abortRef = useRef(null);
          const autoOpenedRef = useRef(false);
          const fileInputs = { groom: useRef(null), bride: useRef(null) };

          const providerInfo = catalog?.providers?.find(item => item.id === settings.provider)
            ?? catalog?.providers?.[0]
            ?? { id: 'seedream', label: { zh: '火山方舟 Seedream', en: 'Volcengine Ark Seedream' }, defaultBaseURL: '', defaultModel: '', hint: undefined };
          const channel = settings.channels[settings.provider] ?? { baseURL: '', model: '' };
          const providerStatus = status[settings.provider];
          const lang = languageOf(ctx);
          const errorArea = error === t('needRefs')
            ? 'refs'
            : error === t('refs.consent')
              ? 'consent'
              : error === t('settings.needBaseURL')
                ? 'settings'
                : 'general';

          /** Persist settings; API keys never enter localStorage. */
          useEffect(() => {
            try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore quota */ }
          }, [settings]);

          /** Load the Host option catalog; the failure page offers a retry. */
          const loadCatalog = () => {
            setLoadError('');
            request('/options')
              .then(payload => {
                setCatalog(payload);
                const defaults = {};
                for (const provider of payload.providers ?? []) {
                  defaults[provider.id] = { configured: false, writable: true };
                }
                setStatus(current => ({ ...defaults, ...current }));
              })
              .catch(err => setLoadError(err.message));
          };
          useEffect(() => { loadCatalog(); }, []);

          /** Load the locally stored result history once on mount. */
          useEffect(() => {
            request('/history')
              .then(payload => {
                setResults(Array.isArray(payload.items) ? payload.items : []);
                setHistoryError('');
              })
              .catch(err => setHistoryError(err.message));
          }, []);

          /** Clear the locally stored result history. */
          const clearHistory = () => {
            if (!clearArmed) {
              setClearArmed(true);
              return;
            }
            setClearArmed(false);
            request('/clear', { method: 'POST', body: JSON.stringify({}) })
              .then(() => { setResults([]); setHistoryError(''); })
              .catch(err => setHistoryError(t('result.clearFail') + '：' + err.message));
          };

          /** Load the composed prompt for the current parameters. */
          const loadPreview = () => {
            if (previewLoading) return;
            setPreviewLoading(true);
            setPreview(null);
            request('/prompt', { method: 'POST', body: JSON.stringify({ options, extraPrompt }) })
              .then(payload => setPreview({ text: payload.prompt }))
              .catch(err => setPreview({ error: t('preview.fail') + '：' + err.message }))
              .finally(() => setPreviewLoading(false));
          };

          /** Refresh one provider's credential badge; first-run auto-opens settings. */
          const refreshStatus = (providerId) => {
            request('/status?provider=' + encodeURIComponent(providerId))
              .then(payload => {
                setStatus(current => ({ ...current, [providerId]: { configured: payload.configured, writable: payload.writable } }));
                if (!autoOpenedRef.current && payload.configured === false) {
                  autoOpenedRef.current = true;
                  setSettingsOpen(true);
                }
              })
              .catch(() => setStatus(current => ({ ...current, [providerId]: { configured: false, writable: false } })));
          };

          useEffect(() => {
            if (catalog !== null) refreshStatus(settings.provider);
          }, [catalog, settings.provider]);

          /** Clean timers and abort an in-flight generation on unmount. */
          useEffect(() => () => {
            if (timerRef.current !== null) clearInterval(timerRef.current);
            if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
            if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
            if (abortRef.current !== null) abortRef.current.abort();
          }, []);

          /** A parameter change invalidates the previewed prompt. */
          useEffect(() => {
            setPreview(null);
            setPreviewLoading(false);
          }, [options, extraPrompt]);

          const setChannelField = (field, value) => {
            setSettings(current => ({
              ...current,
              channels: { ...current.channels, [current.provider]: { ...current.channels[current.provider], [field]: value } },
            }));
          };

          const pickPhoto = async (role, file) => {
            if (!file) return;
            setErrorSettings(false);
            try {
              const photo = await readPhoto(file);
              setPhotos(current => ({ ...current, [role]: photo }));
              setError('');
            } catch (err) {
              setError(err.message);
            }
          };

          const generate = async () => {
            if (busy) return;
            setErrorSettings(false);
            if (photos.groom === null || photos.bride === null) {
              setError(t('needRefs'));
              return;
            }
            if (!consent) {
              setError(t('refs.consent'));
              return;
            }
            if (settings.provider === 'compatible' && channel.baseURL.trim().length === 0) {
              setError(t('settings.needBaseURL'));
              setSettingsOpen(true);
              return;
            }
            setBusy(true);
            setError('');
            setElapsed(0);
            const controller = new AbortController();
            abortRef.current = controller;
            const startedAt = Date.now();
            timerRef.current = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
            try {
              const payload = await request('/generate', {
                method: 'POST',
                signal: controller.signal,
                body: JSON.stringify({
                  provider: settings.provider,
                  baseURL: channel.baseURL || undefined,
                  model: channel.model || undefined,
                  refs: [photos.groom.dataUrl, photos.bride.dataUrl],
                  options,
                  extraPrompt,
                }),
              });
              setResults(current => [{ ...payload.item }, ...current].slice(0, 6));
              setHistoryError('');
            } catch (err) {
              if (controller.signal.aborted) {
                setError(t('canceled'));
              } else {
                const message = err instanceof Error ? err.message : String(err);
                setError(message);
                if (/API Key|接口地址|接口设置/.test(message)) {
                  setErrorSettings(true);
                  setSettingsOpen(true);
                }
              }
            } finally {
              if (timerRef.current !== null) clearInterval(timerRef.current);
              timerRef.current = null;
              abortRef.current = null;
              setBusy(false);
            }
          };

          /** Abort the in-flight generation; the Host cancels its upstream call. */
          const cancel = () => {
            if (abortRef.current !== null) abortRef.current.abort();
          };

          const saveKey = async (value) => {
            try {
              await request('/key', { method: 'POST', body: JSON.stringify({ provider: settings.provider, apiKey: value }) });
              setSavedHint(t('settings.saved'));
              setKeyInput('');
              setErrorSettings(false);
              refreshStatus(settings.provider);
              if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
              hintTimerRef.current = window.setTimeout(() => setSavedHint(''), 2500);
            } catch (err) {
              setError(err.message);
            }
          };

          /** Copy a result's prompt and report the outcome inside that card. */
          const copyPrompt = (item) => {
            if (navigator.clipboard?.writeText) {
              void navigator.clipboard.writeText(item.prompt).then(() => {
                setCopiedId(item.id);
                if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
                copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 2000);
              }).catch(() => setError(t('result.copyFailed')));
            } else {
              setError(t('result.copyFailed'));
            }
          };

          /** File extension used in the download filename. */
          const extensionOf = (mediaType) => ({
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/webp': 'webp',
            'image/gif': 'gif',
          }[mediaType] ?? 'png');

          /** Delete one stored result from this machine. */
          const removeResult = (item) => {
            request('/clear', { method: 'POST', body: JSON.stringify({ id: item.id }) })
              .then(() => setResults(current => current.filter(entry => entry.id !== item.id)))
              .catch(err => setHistoryError(t('result.clearFail') + '：' + err.message));
          };
          /** One parameter dropdown from the Host catalog. */
          const select = (group) => {
            const groupInfo = catalog?.groups?.[group];
            const entries = groupInfo?.entries ?? [];
            return h('label', { className: 'ws-field', key: group },
              h('span', { className: 'ws-field-label' }, labelOf(groupInfo?.label, lang)),
              h('select', {
                className: 'ws-input',
                value: options[group],
                onChange: event => setOptions(current => ({ ...current, [group]: event.target.value })),
              }, entries.map(item => h('option', { key: item.id, value: item.id }, labelOf(item, lang)))));
          };

          const photoCard = (role, label) => {
            const photo = photos[role];
            return h('div', { className: 'ws-photo', key: role },
              h('input', {
                ref: fileInputs[role],
                className: 'ws-file',
                type: 'file',
                accept: 'image/png,image/jpeg,image/webp',
                onChange: event => { void pickPhoto(role, event.target.files?.[0] ?? null); event.target.value = ''; },
              }),
              h('button', {
                type: 'button',
                className: 'ws-photo-button',
                onClick: () => fileInputs[role].current?.click(),
                title: photo === null ? t('refs.upload') : t('refs.replace'),
                'aria-label': (photo === null ? t('refs.upload') : t('refs.replace')) + ' · ' + label,
              },
              photo === null
                ? h('span', { className: 'ws-photo-empty' }, h('span', { className: 'ws-photo-plus', 'aria-hidden': true }, '+'), h('span', null, t('refs.upload')))
                : h('img', { className: 'ws-photo-image', src: photo.dataUrl, alt: label })),
              h('span', { className: 'ws-photo-label' }, label));
          };

          if (loadError.length > 0) {
            return h('div', { className: 'ws-root ws-padded' },
              h('div', { className: 'ws-error', role: 'alert' },
                h('strong', null, t('error.title')),
                h('p', null, loadError),
                h('button', { type: 'button', className: 'ws-ghost ws-retry', onClick: loadCatalog }, t('retry'))));
          }
          if (catalog === null) {
            return h('div', { className: 'ws-root ws-padded' }, h('p', { className: 'ws-muted' }, t('loading')));
          }

          /** Result cards are built outside the outer vnode tree to keep it readable. */
          const resultCards = results.map((item) => {
            const elapsed = Number.isFinite(item.elapsedMs) ? ' · ' + (item.elapsedMs / 1000).toFixed(1) + ' s' : '';
            const meta = h('span', { className: 'ws-muted' }, item.model + elapsed);
            const feedback = copiedId === item.id
              ? h('span', { className: 'ws-saved', role: 'status', 'aria-live': 'polite' }, t('result.copied'))
              : null;
            return h('div', { className: 'ws-result', key: item.id },
              h('img', { className: 'ws-result-image', src: item.url, alt: t('result.title') }),
              h('div', { className: 'ws-result-meta' }, meta),
              h('div', { className: 'ws-row-actions ws-right-actions' },
                feedback,
                h('button', { type: 'button', className: 'ws-ghost', onClick: () => copyPrompt(item) }, t('result.copyPrompt')),
                h('a', {
                  className: 'ws-ghost',
                  href: item.url,
                  download: 'wedding-' + String(item.id) + '.' + extensionOf(item.mediaType),
                }, t('result.download')),
                h('button', { type: 'button', className: 'ws-ghost', onClick: () => removeResult(item) }, t('result.delete'))));
          });

          return h('div', { className: 'ws-root' },
            h('style', null, WS_STYLE),
            h('datalist', { id: 'ws-model-options' },
              (providerInfo.modelOptions ?? []).map(model => h('option', { key: model, value: model }))),

            h('div', { className: 'ws-header' },
              h('div', { className: 'ws-title' }, t('tab.title')),
              h('div', { className: 'ws-header-actions' },
                providerStatus !== undefined && providerStatus.configured === false
                  ? h('button', {
                    type: 'button',
                    className: 'ws-badge ws-badge-warn ws-badge-button',
                    onClick: () => setSettingsOpen(true),
                  }, t('settings.missing'))
                  : null,
                h('button', {
                  type: 'button',
                  className: 'ws-ghost',
                  'aria-expanded': settingsOpen,
                  'aria-controls': 'ws-settings',
                  onClick: () => setSettingsOpen(v => !v),
                }, settingsOpen ? t('settings.collapse') : t('settings.expand')))),

            providerStatus !== undefined && providerStatus.configured === false && !settingsOpen
              ? h('button', { type: 'button', className: 'ws-notice', onClick: () => setSettingsOpen(true) }, t('firstRun'))
              : null,

            settingsOpen
              ? h('section', { className: 'ws-section', id: 'ws-settings' },
                h('div', { className: 'ws-section-title' }, t('settings.title')),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.provider')),
                  h('select', {
                    className: 'ws-input',
                    value: settings.provider,
                    onChange: event => setSettings(current => ({ ...current, provider: event.target.value })),
                  }, (catalog.providers ?? []).map(item => h('option', { key: item.id, value: item.id }, labelOf(item, lang))))),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.baseURL')),
                  h('input', {
                    className: 'ws-input',
                    spellCheck: false,
                    value: channel.baseURL,
                    placeholder: providerInfo.defaultBaseURL,
                    onChange: event => setChannelField('baseURL', event.target.value),
                  })),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.model')),
                  h('input', {
                    className: 'ws-input',
                    spellCheck: false,
                    value: channel.model,
                    list: 'ws-model-options',
                    placeholder: providerInfo.defaultModel,
                    onChange: event => setChannelField('model', event.target.value),
                  })),
                h('p', { className: 'ws-help' }, t('settings.modelHint')),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.key')),
                  h('input', {
                    className: 'ws-input',
                    type: 'password',
                    autoComplete: 'off',
                    value: keyInput,
                    placeholder: t('settings.keyPlaceholder'),
                    onChange: event => setKeyInput(event.target.value),
                  })),
                h('div', { className: 'ws-row' },
                  h('span', { className: 'ws-badge ' + (providerStatus?.configured ? 'ws-badge-ok' : 'ws-badge-warn') },
                    providerStatus?.configured ? t('settings.configured') : t('settings.missing')),
                  h('div', { className: 'ws-row-actions' },
                    savedHint.length > 0 ? h('span', { className: 'ws-saved', role: 'status', 'aria-live': 'polite' }, savedHint) : null,
                    h('button', { type: 'button', className: 'ws-ghost', onClick: () => { void saveKey(''); } }, t('settings.clear')),
                    h('button', {
                      type: 'button',
                      className: 'ws-primary ws-small',
                      disabled: keyInput.trim().length === 0,
                      onClick: () => { void saveKey(keyInput); },
                    }, t('settings.save')))),
                errorArea === 'settings' && error.length > 0
                  ? h('p', { className: 'ws-inline-error', role: 'alert' }, error)
                  : null,
                providerInfo.hint ? h('p', { className: 'ws-help' }, providerInfo.hint[lang] ?? providerInfo.hint.zh) : null,
                providerInfo.docURL ? h('p', { className: 'ws-help' },
                  h('a', { href: providerInfo.docURL, target: '_blank', rel: 'noreferrer' }, providerInfo.docURL)) : null,
                h('p', { className: 'ws-help' }, t('settings.privacy')))
              : null,

            h('section', { className: 'ws-section' },
              h('div', { className: 'ws-section-title' }, t('refs.title')),
              h('div', { className: 'ws-photos' },
                photoCard('groom', t('refs.groom')),
                photoCard('bride', t('refs.bride'))),
              h('p', { className: 'ws-help' }, t('refs.hint')),
              errorArea === 'refs' && error.length > 0
                ? h('p', { className: 'ws-inline-error', role: 'alert' }, error)
                : null,
              h('label', { className: 'ws-consent' },
                h('input', {
                  type: 'checkbox',
                  checked: consent,
                  onChange: event => setConsent(event.target.checked),
                }),
                h('span', null, t('refs.consent'))),
              errorArea === 'consent' && error.length > 0
                ? h('p', { className: 'ws-inline-error', role: 'alert' }, error)
                : null,
              h('p', { className: 'ws-help' }, t('refs.notice'))),

            h('section', { className: 'ws-section' },
              h('div', { className: 'ws-section-title' }, t('params.title')),
              h('div', { className: 'ws-grid' },
                select('shotSize'), select('camera'), select('outfit'),
                select('lighting'), select('scene'), select('style'),
                select('aspect'), select('tier')),
              h('label', { className: 'ws-field ws-field-full' },
                h('span', { className: 'ws-field-label' }, t('extra.label')),
                h('textarea', {
                  className: 'ws-input ws-textarea',
                  rows: 2,
                  value: extraPrompt,
                  placeholder: t('extra.placeholder'),
                  onChange: event => setExtraPrompt(event.target.value),
                })),
              h('details', {
                className: 'ws-preview',
                onToggle: event => { if (event.currentTarget.open) loadPreview(); },
              },
              h('summary', null, t('preview.title')),
              previewLoading
                ? h('p', { className: 'ws-help', role: 'status', 'aria-live': 'polite' }, t('preview.loading'))
                : preview === null
                  ? null
                  : preview.error
                    ? h('p', { className: 'ws-inline-error', role: 'alert' }, preview.error)
                    : h('pre', { className: 'ws-prompt' }, preview.text))),

            error.length > 0 && errorArea === 'general'
              ? h('div', { className: 'ws-error', role: 'alert' },
                h('strong', null, t('error.title')),
                h('p', null, error),
                h('div', { className: 'ws-row-actions' },
                  errorSettings
                    ? h('button', { type: 'button', className: 'ws-ghost ws-retry', onClick: () => setSettingsOpen(true) }, t('settings.goConfigure'))
                    : null,
                  errorSettings
                    ? null
                    : h('button', { type: 'button', className: 'ws-ghost ws-retry', onClick: () => { void generate(); } }, t('retryGenerate'))))
              : null,

            h('div', { className: 'ws-generate-row' },
              h('button', {
                type: 'button',
                className: 'ws-primary',
                disabled: busy,
                onClick: () => { void generate(); },
              }, busy ? t('generating') : t('generate')),
              busy
                ? h('span', { className: 'ws-muted', role: 'status', 'aria-live': 'polite' }, t('elapsed').replace('{n}', String(elapsed)))
                : null,
              busy
                ? h('button', { type: 'button', className: 'ws-ghost', onClick: cancel }, t('cancel'))
                : null),

            h('section', { className: 'ws-section ws-results' },
              h('div', { className: 'ws-section-head' },
                h('div', { className: 'ws-section-title' }, t('result.title')),
                results.length > 0
                  ? h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: clearHistory },
                    clearArmed ? t('result.clearConfirm') : t('result.clear'))
                  : null),
              historyError.length > 0
                ? h('p', { className: 'ws-inline-error', role: 'alert' }, historyError)
                : null,
              results.length === 0 ? h('p', { className: 'ws-help' }, t('result.empty')) : resultCards,
              results.length > 0 ? h('p', { className: 'ws-help' }, t('result.persisted')) : null));

          // The design keeps all copy on the Host for options; UI chrome comes
          // from the locale dictionaries above.
        }

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          locale: NS,
        }, Workbench)), 'wedding-studio: tab body');

        ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'wedding-studio-open',
          order: 20,
          locale: NS,
          inject: () => ({ open: () => { try { ctx.sidebarRight.openTab(TAB_KIND); } catch { /* sidebar unavailable */ } }, text: t('open.button') }),
        }, OpenButton)), 'wedding-studio: composer entry');
      },
    };
  },
});

/** Component-local styles; only theme tokens are referenced. */
const WS_STYLE = `
.ws-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 100%;
  padding: 12px 14px 20px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsw-font-s-14-font-size, 14px);
  line-height: var(--dsw-font-s-14-line-height, 22px);
  font-family: var(--dsw-font-family, inherit);
  background: transparent;
}
.ws-root * { box-sizing: border-box; }
.ws-padded { padding: 16px; }
.ws-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ws-header-actions { display: flex; align-items: center; gap: 6px; }
.ws-badge-button { cursor: pointer; border: none; font: inherit; }
.ws-notice {
  display: block; width: 100%; padding: 8px 10px; cursor: pointer; text-align: left;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-state-warn-tertiary);
  border: none; border-radius: var(--dsw-radius-md, 8px);
  font: inherit; font-size: var(--dsw-font-xs-13-font-size, 13px);
}
.ws-title { font-weight: 500; font-size: var(--dsw-font-m-18-font-size, 16px); }
.ws-section { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l2); }
.ws-section-title { font-weight: 600; color: var(--dsw-alias-label-primary); }
.ws-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ws-preview summary { cursor: pointer; font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); }
.ws-preview summary:hover { color: var(--dsw-alias-label-primary); }
.ws-prompt {
  margin: 6px 0 0; padding: 8px; max-height: 220px; overflow: auto;
  white-space: pre-wrap; word-break: break-word;
  font-size: var(--dsw-font-xxs-12-font-size, 12px); line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md, 8px);
}
.ws-photos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ws-photo { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ws-file { display: none; }
.ws-photo-button {
  position: relative; display: flex; align-items: center; justify-content: center;
  width: 100%; aspect-ratio: 3 / 4; overflow: hidden; padding: 0; cursor: pointer;
  border: 1px dashed var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font: inherit;
}
.ws-photo-button:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-selected); }
.ws-photo-empty { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: var(--dsw-font-xs-13-font-size, 13px); }
.ws-photo-plus { font-size: 22px; line-height: 1; color: var(--dsw-alias-label-tertiary); }
.ws-photo-image { width: 100%; height: 100%; object-fit: cover; display: block; }
.ws-photo-label { font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); text-align: center; }
.ws-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)); gap: 8px 10px; }
.ws-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ws-field-full { grid-column: 1 / -1; }
.ws-field-label { font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); }
.ws-input {
  width: 100%; min-width: 0; padding: 6px 8px;
  color: var(--dsw-alias-label-primary); font: inherit;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 8px);
  outline: none;
}
.ws-input:focus-visible {
  border-color: var(--dsw-alias-border-selected);
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.ws-textarea { resize: vertical; min-height: 46px; }
.ws-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.ws-row-actions { display: flex; align-items: center; gap: 6px; }
.ws-right-actions { justify-content: flex-end; }
.ws-primary {
  display: inline-flex; align-items: center; justify-content: center;
  width: 100%; padding: 8px 14px; cursor: pointer;
  color: var(--dsw-alias-label-primary-foreground); font: inherit; font-weight: 600;
  background: var(--dsw-alias-button-primary-fill);
  border: none; border-radius: var(--dsw-radius-md, 8px);
}
.ws-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.ws-primary:disabled {
  cursor: default;
  color: var(--dsw-alias-label-dimmed);
  background: var(--dsw-alias-button-primary-dimmed);
}
.ws-primary.ws-small { width: auto; padding: 5px 10px; font-weight: 500; }
.ws-ghost {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 5px 10px; cursor: pointer; text-decoration: none;
  color: var(--dsw-alias-label-secondary); font: inherit;
  background: transparent; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 8px);
}
.ws-ghost:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ws-ghost.ws-small { padding: 2px 8px; font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-label-secondary); }
.ws-badge-ok { background: var(--dsw-alias-state-success-tertiary); }
.ws-badge-warn { background: var(--dsw-alias-state-warn-tertiary); }
.ws-help { margin: 0; font-size: var(--dsw-font-xxs-12-font-size, 12px); line-height: 18px; color: var(--dsw-alias-label-secondary); }
.ws-help a { color: var(--dsw-alias-link); text-decoration: none; }
.ws-inline-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: var(--dsw-font-xs-13-font-size, 13px); }
.ws-consent { display: flex; align-items: flex-start; gap: 6px; cursor: pointer; font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); }
.ws-consent input { margin: 3px 0 0; }
.ws-muted { color: var(--dsw-alias-label-secondary); }
.ws-saved { color: var(--dsw-alias-state-success-primary); font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-error {
  display: flex; flex-direction: column; gap: 2px; padding: 8px 10px;
  color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-state-error-secondary);
  border-radius: var(--dsw-radius-md, 8px);
  font-size: var(--dsw-font-xs-13-font-size, 13px);
}
.ws-error p { margin: 0; color: var(--dsw-alias-label-secondary); }
.ws-retry { align-self: flex-start; margin-top: 4px; }
.ws-rings { flex: none; display: block; }
.ws-generate-row { display: flex; align-items: center; gap: 10px; }
.ws-generate-row .ws-primary { flex: 1; }
.ws-results { padding-bottom: 8px; }
.ws-result { display: flex; flex-direction: column; gap: 6px; }
.ws-result-image { width: 100%; border-radius: var(--dsw-radius-lg, 12px); background: var(--dsw-alias-bg-layer-1); display: block; }
.ws-result-meta { display: flex; justify-content: space-between; gap: 8px; font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-open {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font: inherit;
  background: var(--dsw-alias-button-elevated-fill);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
}
.ws-open:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ws-open-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-brand-primary); display: inline-block; }
`;
