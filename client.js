/**
 * Browser half of the wedding studio plugin.
 *
 * Registers a right-sidebar tab type (with a guide card), its body – a
 * two-photo, parameter-driven wedding-photo workbench – and a small composer
 * entry that opens the tab. Generation and credentials are Host routes under
 * `/wedding-studio`; this module only renders the form, plans the run and
 * displays results.
 *
 * v0.3.0 additions:
 *   - multiple candidates per shoot, dual-provider comparison, scene suites;
 *   - "continue editing" with a stored result as reference 3 (base image);
 *   - retake into the same shoot, favorites, parameter presets;
 *   - structured error codes with "switch channel and retry" for real-person
 *     moderation rejections.
 */
window.__ModuleLoader__.load({
  id: 'dsh-wedding-studio',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useRef, useState } = React;

    const NS = 'weddingStudio';
    const TAB_ID = 'dsh-wedding-studio';
    const TAB_KIND = 'wedding-studio';
    const ROUTE = '/wedding-studio';
    const SETTINGS_KEY = 'wedding-studio.settings.v1';
    const PRESETS_KEY = 'wedding-studio.presets.v1';

    /** A UUID for grouping one shoot; falls back when crypto.randomUUID is absent. */
    function newId() {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
      } catch { /* fall through */ }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const random = Math.random() * 16 | 0;
        const value = char === 'x' ? random : (random & 0x3 | 0x8);
        return value.toString(16);
      });
    }

    /** Read persisted settings, tolerating corrupt or absent storage. */
    function loadSettings() {
      const empty = { provider: 'seedream', channels: { seedream: { baseURL: '', model: '' }, compatible: { baseURL: '', model: '' } } };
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
      return empty;
    }

    /** Read saved parameter presets. */
    function loadPresets() {
      try {
        const parsed = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.name === 'string' && item.options).slice(-8) : [];
      } catch {
        return [];
      }
    }

    /** File extension used in download filenames. */
    function extensionOf(mediaType) {
      return {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'image/gif': 'gif',
      }[mediaType] ?? 'png';
    }

    /** History timestamp: time for today, month-day + time otherwise. */
    function formatTime(timestamp) {
      if (!timestamp) return '';
      const date = new Date(timestamp);
      const now = new Date();
      const timeText = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      if (date.toDateString() === now.toDateString()) return timeText;
      return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${timeText}`;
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
      'refs.consentNeed': '请先勾选下方授权确认再生成',
      'refs.reloadHint': '刷新后参考照片不会保留：继续编辑或重拍前请重新上传新郎、新娘两张照片。',
      'refs.notice': 'AI 合成的结果可能与本人存在差异；生图平台也可能因真人参考图拒绝生成。',
      'refs.badType': '请选择 PNG、JPEG 或 WebP 图片',
      'refs.tooLarge': '单张照片不能超过 25 MB',
      'refs.unreadable': '无法读取这张图片',
      'params.title': '拍摄参数',
      'params.size': '预计尺寸',
      'params.sizeChannel': '由渠道决定',
      'params.costLine': '参考成本：约 {cost} 元（Seedream {n} 张；兼容渠道按渠道计价，以控制台为准）',
      'params.costUnknown': '参考成本：单张价格以平台控制台为准',
      'params.timeLine': '预计耗时：约 {min}–{max} 分钟',
      'params.timeLineSingle': '预计耗时：约 {min} 分钟',
      'params.costTitle': '参考成本约 {cost} 元（Seedream {n} 张）',
      'params.presets': '参数预设',
      'params.presetPlaceholder': '预设名称',
      'params.presetSave': '保存当前参数',
      'params.presetDelete': '删除',
      'params.presetDeleted': '已删除预设：{name}',
      'params.presetSaved': '预设已保存',
      'params.presetApplied': '已套用预设：{name}',
      'params.presetNeedName': '先给预设起个名字',
      'params.presetEmpty': '暂无预设',
      'params.presetPick': '选择预设',
      'params.presetExport': '导出',
      'params.presetImport': '导入',
      'params.presetImportConfirm': '确认导入',
      'params.presetClose': '关闭',
      'params.presetExported': '预设已复制到剪贴板，也可手动复制下面的文本',
      'params.presetImportedCount': '预设已导入 {n} 条',
      'params.presetImportFail': '导入失败：请粘贴有效的预设 JSON（数组）',
      'params.presetIOPlaceholder': '在这里粘贴要导入的预设 JSON',
      'extra.label': '补充要求（可选）',
      'extra.placeholder': '例如：下着小雨、手捧向日葵、加一只金毛…',
      'candidates.label': '候选数',
      'candidates.hint': '{n} 张同参数候选，逐张计费',
      'compare.label': '双模型对比',
      'compare.hint': '同一套参数分别用两个渠道各出一张，便于挑选最像的版本',
      'compare.needBoth': '需要先给两个渠道都配置 API Key 才能对比',
      'suite.label': '套系生成',
      'suite.hint': '选择多个场景，一次排队生成（每张单独计费，最多 {n} 个场景）',
      'suite.needScene': '套系模式至少选择一个场景',
      'suite.badge': '套系',
      'suite.mode': '套系',
      'suite.generate': '生成套系',
      'suite.max': '最多选择 {n} 个场景',
      'base.title': '底图（参考图 3）',
      'base.hint': '在历史结果上点「继续编辑」，这张图会作为参考图 3 发给模型，只按补充要求修改。',
      'base.clear': '取消底图',
      'draft': '试拍 1K',
      'final': '成片 2K',
      'generate': '生成婚纱照',
      'generating': '正在生成…',
      'progress': '第 {i}/{n} 张 · {s} 秒',
      'progressLabel': '正在生成：{label}',
      'needRefs': '请先上传新郎和新娘两张参考照片',
      'error.title': '出错了',
      'error.network': '网络请求失败，请检查 DSH 是否在线后重试',
      'error.generic': '生成失败',
      'error.retry': '重试',
      'error.switch': '换渠道重试',
      'error.goConfigure': '去设置',
      'error.person': '参考图可能被判定为真人/敏感内容',
      'error.personFix': '换一张正面清晰照片，或改用另一渠道重试',
      'error.canceled': '已取消生成',
      'error.auth': 'API Key 无效、权限不足或未开通图片生成',
      'error.rate': '请求被限流，请稍后重试',
      'error.timeout': '生成超时，请稍后重试',
      'error.missingBase': '底图已不存在（可能已被删除或清理），已自动清除底图；请重新选一张或直接生成',
      'result.favoriteFail': '收藏操作失败',
      'result.title': '生成结果',
      'result.empty': '生成的照片会出现在这里。',
      'result.noFavorites': '还没有收藏的结果。点选结果卡片上的 ☆ 收藏，或用「全部」查看完整历史。',
      'result.viewAll': '查看全部',
      'result.closeViewer': '关闭',
      'result.download': '下载',
      'result.copyPrompt': '复制提示词',
      'result.copied': '已复制',
      'result.copyFailed': '复制失败，请手动选择提示词',
      'result.delete': '删除',
      'result.clear': '清空记录',
      'result.clearConfirm': '再点一次确认清空',
      'result.clearFail': '清空失败',
      'result.favorite': '收藏',
      'result.unfavorite': '取消收藏',
      'result.filterAll': '全部',
      'result.filterFavorite': '收藏',
      'result.retake': '本组补拍',
      'result.retakeOne': '重拍这张',
      'result.view': '查看大图',
      'result.deleteConfirm': '确认删除',
      'result.edit': '继续编辑',
      'result.version': '第 {n} 版',
      'result.groupMeta': '{provider} · {model}',
      'result.compareMeta': '对比 · {providers}',
      'result.count': '{n} 张',
      'result.suite': '套系 · {n} 张',
      'result.fromBase': '继续编辑自上一张',
      'result.session': '结果保存在本机，刷新或重开仍在；可随时下载或清空。',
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
      'settings.collapse': '收起',
      'settings.expand': '设置',
      'settings.modelHint': '可输入或从下拉建议里选模型 ID。',
      'settings.privacy': 'Key 保存在本机 DSH 凭据库；照片和提示词只发送给你选择的生图服务。',
      'settings.useRecommended': '填入推荐配置',
      'firstRun': '首次使用：先在「设置」里填写生图渠道的 API Key，再回来生成。',
      'loading': '正在加载选项…',
      'retry': '重试',
      'cancel': '取消',
      'preview.title': '查看本次提示词',
      'preview.loading': '加载提示词…',
      'preview.fail': '获取提示词失败',
      'status.configured': 'Key 已配置',
      'status.missing': '未配置 Key',
      'provider.seedream': '火山方舟 Seedream',
      'provider.compatible': '硅基流动 / OpenAI 兼容',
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
        // DSH's locale contract requires both baseline dictionaries. The plugin
        // ships Chinese copy only, so the `en` baseline mirrors the Chinese one
        // instead of adding an English translation.
        ctx.effect(() => ctx.locale.register(NS, { zh, en: zh }), 'wedding-studio: dictionaries');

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
          const [settingsOpen, setSettingsOpen] = useState(false);
          const [keyInput, setKeyInput] = useState('');
          const [savedHint, setSavedHint] = useState('');
          const [photos, setPhotos] = useState({ groom: null, bride: null });
          const [consent, setConsent] = useState(false);
          const [options, setOptions] = useState({
            shotSize: 'half', camera: 'eye', outfit: 'white-dress', lighting: 'golden',
            scene: 'beach', style: 'realistic', aspect: '3:4', tier: '1.5K',
          });
          const [extraPrompt, setExtraPrompt] = useState('');
          const [candidateCount, setCandidateCount] = useState(1);
          const [compareMode, setCompareMode] = useState(false);
          const [suiteMode, setSuiteMode] = useState(false);
          const [suiteScenes, setSuiteScenes] = useState(['beach', 'church']);
          const [baseImage, setBaseImage] = useState(null);
          const [presets, setPresets] = useState(loadPresets);
          const [presetName, setPresetName] = useState('');
          const [selectedPreset, setSelectedPreset] = useState('');
          const [presetHint, setPresetHint] = useState('');
          const [presetIOOpen, setPresetIOOpen] = useState(false);
          const [presetText, setPresetText] = useState('');
          const [busy, setBusy] = useState(null);
          const [tick, setTick] = useState(0);
          const [error, setError] = useState(null);
          const [results, setResults] = useState([]);
          const [historyError, setHistoryError] = useState('');
          const [filter, setFilter] = useState('all');
          const [clearArmed, setClearArmed] = useState(false);
          const [preview, setPreview] = useState(null);
          const [previewLoading, setPreviewLoading] = useState(false);
          const [previewOpen, setPreviewOpen] = useState(false);
          const [viewer, setViewer] = useState(null);
          const [deleteArmedId, setDeleteArmedId] = useState(null);
          const [copiedId, setCopiedId] = useState(null);
          const timerRef = useRef(null);
          const copyTimerRef = useRef(null);
          const hintTimerRef = useRef(null);
          const presetTimerRef = useRef(null);
          const previewAbortRef = useRef(null);
          const previewSeqRef = useRef(0);
          const abortRef = useRef(null);
          const lastPlanRef = useRef(null);
          const autoOpenedRef = useRef(false);
          const clearTimerRef = useRef(null);
          const deleteTimerRef = useRef(null);
          const fileInputs = { groom: useRef(null), bride: useRef(null) };
          const paramsRef = useRef(null);
          const refsRef = useRef(null);
          const settingsRef = useRef(null);

          const providers = catalog?.providers ?? [];
          const providerInfo = providers.find(item => item.id === settings.provider) ?? providers[0];
          const channel = settings.channels[settings.provider] ?? { baseURL: '', model: '' };
          const providerStatus = status[settings.provider];
          const limits = catalog?.limits ?? { candidates: 4, suiteScenes: 4, suiteSceneIds: [], history: 60 };
          const sceneEntries = catalog?.groups?.scene?.entries ?? [];

          /** Translation with placeholder substitution. */
          const tr = (key, values = {}) => {
            let text = t(key);
            for (const [name, value] of Object.entries(values)) text = text.split(`{${name}}`).join(String(value));
            return text;
          };

          /** Fetch a JSON route with same-origin credentials and structured errors. */
          const request = async (path, options2) => {
            let response;
            try {
              response = await fetch(ROUTE + path, {
                credentials: 'same-origin',
                cache: 'no-store',
                ...options2,
                headers: { 'content-type': 'application/json', ...(options2?.headers ?? {}) },
              });
            } catch (error2) {
              if (options2?.signal?.aborted) throw error2;
              const failure = new Error(t('error.network'));
              failure.code = 'network';
              throw failure;
            }
            let payload;
            try {
              payload = await response.json();
            } catch {
              throw new Error(`接口返回了无法解析的响应（HTTP ${String(response.status)}）`);
            }
            if (payload === null || typeof payload !== 'object') throw new Error('接口返回格式异常');
            if (!response.ok || payload.ok === false) {
              const failure = new Error(payload.error ?? `请求失败（HTTP ${String(response.status)}）`);
              failure.code = typeof payload.code === 'string' ? payload.code : 'unknown';
              failure.suggestion = typeof payload.suggestion === 'string' ? payload.suggestion : '';
              failure.retryProvider = typeof payload.retryProvider === 'string' ? payload.retryProvider : undefined;
              failure.status = response.status;
              throw failure;
            }
            return payload;
          };

          /** Downscale a picked photo to a bounded JPEG data URL. */
          const readPhoto = (file) => new Promise((resolve, reject) => {
            if (!file || !/^image\//.test(file.type)) {
              reject(new Error(t('refs.badType')));
              return;
            }
            if (file.size > 25 * 1024 * 1024) {
              reject(new Error(t('refs.tooLarge')));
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
                if (context === null) throw new Error(t('refs.unreadable'));
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.88), name: file.name });
              } catch (error2) {
                reject(error2 instanceof Error ? error2 : new Error(t('refs.unreadable')));
              } finally {
                URL.revokeObjectURL(objectUrl);
              }
            };
            image.onerror = () => {
              URL.revokeObjectURL(objectUrl);
              reject(new Error(t('refs.unreadable')));
            };
            image.src = objectUrl;
          });

          /** Persist settings; API keys never enter localStorage. */
          useEffect(() => {
            try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore quota */ }
          }, [settings]);

          /** Persist presets. */
          useEffect(() => {
            try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch { /* ignore quota */ }
          }, [presets]);

          /** Load the Host option catalog; the failure page offers a retry. */
          const loadCatalog = () => {
            setLoadError('');
            request('/options')
              .then(payload => {
                setCatalog(payload);
                if (payload.defaults?.options) setOptions(payload.defaults.options);
                const defaults = {};
                for (const provider of payload.providers ?? []) defaults[provider.id] = { configured: false, writable: true };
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

          /** Refresh one provider's credential badge. */
          const refreshStatus = (providerId) => {
            request('/status?provider=' + encodeURIComponent(providerId))
              .then(payload => {
                setStatus(current => ({ ...current, [providerId]: { configured: payload.configured, writable: payload.writable } }));
              })
              .catch(() => setStatus(current => ({ ...current, [providerId]: { configured: false, writable: false } })));
          };

          useEffect(() => {
            if (catalog === null) return;
            for (const provider of catalog.providers ?? []) refreshStatus(provider.id);
            // Auto-open settings once when the selected channel has no key yet.
            request('/status?provider=' + encodeURIComponent(settings.provider))
              .then(payload => {
                if (!autoOpenedRef.current && payload.configured === false) {
                  autoOpenedRef.current = true;
                  setSettingsOpen(true);
                }
              })
              .catch(() => undefined);
          }, [catalog]);

          /** Clean timers and abort an in-flight generation on unmount. */
          useEffect(() => () => {
            if (timerRef.current !== null) clearInterval(timerRef.current);
            if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
            if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
            if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
            if (clearTimerRef.current !== null) clearTimeout(clearTimerRef.current);
            if (deleteTimerRef.current !== null) clearTimeout(deleteTimerRef.current);
            if (abortRef.current !== null) abortRef.current.abort();
          }, []);

          /** A parameter change invalidates the previewed prompt. */
          useEffect(() => {
            if (previewAbortRef.current !== null) previewAbortRef.current.abort();
            previewSeqRef.current += 1;
            setPreview(null);
            setPreviewLoading(false);
          }, [options, extraPrompt, baseImage, settings.provider]);

          /** Bring an inline validation area into view when it raises an error. */
          useEffect(() => {
            if (error === null) return;
            const target = error.area === 'settings'
              ? settingsRef.current
              : (error.area === 'refs' || error.area === 'consent')
                ? refsRef.current
                : paramsRef.current;
            try { target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); } catch { /* jsdom */ }
          }, [error]);

          /** The "clear history" confirmation expires instead of staying armed forever. */
          useEffect(() => {
            if (!clearArmed) return undefined;
            if (clearTimerRef.current !== null) clearTimeout(clearTimerRef.current);
            clearTimerRef.current = window.setTimeout(() => setClearArmed(false), 6000);
            return () => {
              if (clearTimerRef.current !== null) clearTimeout(clearTimerRef.current);
              clearTimerRef.current = null;
            };
          }, [clearArmed]);

          /** Per-result delete confirmation expires as well. */
          useEffect(() => {
            if (deleteArmedId === null) return undefined;
            if (deleteTimerRef.current !== null) clearTimeout(deleteTimerRef.current);
            deleteTimerRef.current = window.setTimeout(() => setDeleteArmedId(null), 4000);
            return () => {
              if (deleteTimerRef.current !== null) clearTimeout(deleteTimerRef.current);
              deleteTimerRef.current = null;
            };
          }, [deleteArmedId]);

          /** Busy timer ticker for the elapsed counter. */
          useEffect(() => {
            if (busy === null) return undefined;
            timerRef.current = setInterval(() => setTick(value => value + 1), 1000);
            return () => {
              if (timerRef.current !== null) clearInterval(timerRef.current);
              timerRef.current = null;
            };
          }, [busy]);

          const setChannelField = (field, value) => {
            setSettings(current => ({
              ...current,
              channels: { ...current.channels, [current.provider]: { ...current.channels[current.provider], [field]: value } },
            }));
          };

          const pickPhoto = async (role, file) => {
            if (!file) return;
            setError(null);
            try {
              const photo = await readPhoto(file);
              setPhotos(current => ({ ...current, [role]: photo }));
            } catch (err) {
              setError({ message: err.message, area: 'refs', code: 'ui' });
            }
          };

          /** Save / clear the API key for the current channel. */
          const saveKey = async (value) => {
            try {
              await request('/key', { method: 'POST', body: JSON.stringify({ provider: settings.provider, apiKey: value }) });
              setSavedHint(t('settings.saved'));
              setKeyInput('');
              setError(null);
              refreshStatus(settings.provider);
              if (hintTimerRef.current !== null) clearTimeout(hintTimerRef.current);
              hintTimerRef.current = window.setTimeout(() => setSavedHint(''), 2500);
            } catch (err) {
              setError({ message: err.message, area: 'settings', code: err.code });
            }
          };

          /** Copy a result's prompt and report the outcome inside that card. */
          const copyPrompt = (item) => {
            if (navigator.clipboard?.writeText) {
              void navigator.clipboard.writeText(item.prompt).then(() => {
                setCopiedId(item.id);
                if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
                copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 2000);
              }).catch(() => setError({ message: t('result.copyFailed'), area: 'general', code: 'ui' }));
            } else {
              setError({ message: t('result.copyFailed'), area: 'general', code: 'ui' });
            }
          };

          /** Load the composed prompt for the current parameters. */
          const loadPreview = () => {
            if (previewAbortRef.current !== null) previewAbortRef.current.abort();
            const sequence = ++previewSeqRef.current;
            const controller = new AbortController();
            previewAbortRef.current = controller;
            setPreviewLoading(true);
            setPreview(null);
            request('/prompt', { method: 'POST', signal: controller.signal, body: JSON.stringify({ options, extraPrompt, baseImageId: baseImage?.id }) })
              .then(payload => {
                if (sequence !== previewSeqRef.current) return;
                setPreview({ text: payload.prompt });
              })
              .catch(err => {
                if (sequence !== previewSeqRef.current || controller.signal.aborted) return;
                setPreview({ error: t('preview.fail') + '：' + err.message });
              })
              .finally(() => {
                if (sequence === previewSeqRef.current) setPreviewLoading(false);
              });
          };

          /** While the preview is open, keep it in sync with the current parameters. */
          useEffect(() => {
            if (previewOpen) loadPreview();
            // The callback intentionally re-runs only for parameter changes.
          }, [previewOpen, options, extraPrompt, baseImage, settings.provider]);

          /** Toggle one scene in suite mode. */
          const toggleSuiteScene = (sceneId) => {
            setSuiteScenes(current => {
              if (current.includes(sceneId)) return current.filter(id => id !== sceneId);
              if (current.length >= limits.suiteScenes) return current;
              return [...current, sceneId];
            });
          };

          /** One parameter dropdown from the Host catalog. */
          const select = (group) => {
            const groupInfo = catalog?.groups?.[group];
            const entries = groupInfo?.entries ?? [];
            return h('label', { className: 'ws-field', key: group },
              h('span', { className: 'ws-field-label' }, groupInfo?.label ?? ''),
              h('select', {
                className: 'ws-input',
                value: options[group],
                onChange: event => setOptions(current => ({ ...current, [group]: event.target.value })),
              }, entries.map(item => h('option', { key: item.id, value: item.id }, item.label))));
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

          /** Provider label from the catalog or a built-in fallback. */
          const providerLabel = (providerId) => {
            const info = providers.find(item => item.id === providerId);
            return info ? info.label : t('provider.' + providerId);
          };

          /** Option label helper used by group headers and suite chips. */
          const optionLabel = (group, id) => {
            const entryItem = catalog?.groups?.[group]?.entries?.find(item => item.id === id);
            return entryItem ? entryItem.label : id;
          };

          /** The estimated output size for the current channel/ratio/tier. */
          const sizeHint = () => {
            const table = catalog?.sizes?.seedream;
            if (settings.provider === 'seedream' && table?.[options.aspect]?.[options.tier]) return table[options.aspect][options.tier];
            return t('params.sizeChannel');
          };

          /** Parameter presets. */
          const applyPreset = (preset) => {
            if (!preset) return;
            setOptions(current => ({ ...current, ...preset.options }));
            setExtraPrompt(preset.extraPrompt ?? '');
            setPresetHint(tr('params.presetApplied', { name: preset.name }));
            if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
            presetTimerRef.current = window.setTimeout(() => setPresetHint(''), 2500);
          };
          const savePreset = () => {
            const name = presetName.trim().slice(0, 40);
            if (name.length === 0) {
              setError({ message: t('params.presetNeedName'), area: 'params', code: 'ui' });
              return;
            }
            setPresets(current => [...current.filter(item => item.name !== name), { name, options, extraPrompt }].slice(-8));
            setSelectedPreset(name);
            setPresetName('');
            setPresetHint(t('params.presetSaved'));
            if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
            presetTimerRef.current = window.setTimeout(() => setPresetHint(''), 2500);
          };
          const deletePreset = (name) => {
            setPresets(current => current.filter(item => item.name !== name));
            setSelectedPreset(current => (current === name ? '' : current));
            setPresetHint(tr('params.presetDeleted', { name }));
            if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
            presetTimerRef.current = window.setTimeout(() => setPresetHint(''), 2500);
          };
          /** Export the presets as JSON (clipboard when available, textarea as fallback). */
          const exportPresets = () => {
            const text = JSON.stringify(presets);
            setPresetText(text);
            setPresetIOOpen(true);
            if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).catch(() => undefined);
            setPresetHint(t('params.presetExported'));
            if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
            presetTimerRef.current = window.setTimeout(() => setPresetHint(''), 2500);
          };
          /** Import presets from the textarea JSON, merging by name. */
          const importPresets = () => {
            try {
              const parsed = JSON.parse(presetText);
              if (!Array.isArray(parsed)) throw new Error('not an array');
              const cleaned = parsed
                .filter(item => item && typeof item.name === 'string' && item.options && typeof item.options === 'object')
                .slice(-8);
              if (cleaned.length === 0) throw new Error('no valid presets');
              setPresets(current => {
                const merged = current.filter(existing => !cleaned.some(item => item.name === existing.name));
                return [...merged, ...cleaned].slice(-8);
              });
              setSelectedPreset('');
              setPresetIOOpen(false);
              setPresetHint(tr('params.presetImportedCount', { n: cleaned.length }));
              if (presetTimerRef.current !== null) clearTimeout(presetTimerRef.current);
              presetTimerRef.current = window.setTimeout(() => setPresetHint(''), 2500);
            } catch {
              setError({ message: t('params.presetImportFail'), area: 'params', code: 'ui' });
            }
          };

          /** Build the ordered request plan for the current form. */
          const buildPlan = (providerOverride, optionOverride) => {
            if (photos.groom === null || photos.bride === null) {
              setError({ message: t('needRefs'), area: 'refs', code: 'ui' });
              return undefined;
            }
            if (!consent) {
              setError({ message: t('refs.consentNeed'), area: 'consent', code: 'ui' });
              return undefined;
            }
            const baseProvider = providerOverride ?? settings.provider;
            const runOptions = optionOverride ?? options;
            const shootId = newId();
            const parentId = baseImage !== null ? baseImage.id : null;
            const baseImageId = baseImage !== null ? baseImage.id : null;
            const makeRun = (providerId, optionsForRun, label) => {
              const runChannel = settings.channels[providerId] ?? { baseURL: '', model: '' };
              return {
                provider: providerId,
                baseURL: runChannel.baseURL || undefined,
                model: runChannel.model || undefined,
                options: optionsForRun,
                extraPrompt,
                shootId,
                parentId,
                baseImageId,
                label,
              };
            };
            if (suiteMode) {
              const scenes = suiteScenes.filter(id => limits.suiteSceneIds.length === 0 || limits.suiteSceneIds.includes(id));
              if (scenes.length === 0) {
                setError({ message: t('suite.needScene'), area: 'params', code: 'ui' });
                return undefined;
              }
              const suiteId = newId();
              return {
                label: t('suite.mode'),
                runs: scenes.map(scene => ({ ...makeRun(baseProvider, { ...runOptions, scene }, optionLabel('scene', scene)), suiteId })),
              };
            }
            if (compareMode) {
              const bothReady = status.seedream?.configured === true && status.compatible?.configured === true;
              if (!bothReady) {
                setError({ message: t('compare.needBoth'), area: 'settings', code: 'ui' });
                setSettingsOpen(true);
                return undefined;
              }
              return {
                label: t('compare.label'),
                runs: [makeRun('seedream', runOptions, providerLabel('seedream')), makeRun('compatible', runOptions, providerLabel('compatible'))],
              };
            }
            return {
              label: t('generate'),
              runs: Array.from({ length: candidateCount }, () => makeRun(baseProvider, runOptions, t('generate'))),
            };
          };

          /** Execute one plan sequentially, appending each result as it arrives. */
          const runPlan = async (plan) => {
            if (plan === undefined || busy !== null) return;
            // Every entry point (generate, retake, retry) goes through these
            // guards: a page reload keeps history but not the uploaded photos,
            // and the consent rule must hold for retakes as well.
            if (photos.groom === null || photos.bride === null) {
              setError({ message: t('needRefs'), area: 'refs', code: 'ui' });
              return;
            }
            if (!consent) {
              setError({ message: t('refs.consentNeed'), area: 'consent', code: 'ui' });
              return;
            }
            lastPlanRef.current = plan;
            setBusy({ total: plan.runs.length, index: 0, startedAt: Date.now(), label: plan.label });
            setTick(0);
            setError(null);
            const controller = new AbortController();
            abortRef.current = controller;
            let done = 0;
            try {
              for (const run of plan.runs) {
                setBusy(current => current === null ? current : { ...current, index: done, label: run.label });
                const payload = await request('/generate', {
                  method: 'POST',
                  signal: controller.signal,
                  body: JSON.stringify({
                    provider: run.provider,
                    baseURL: run.baseURL,
                    model: run.model,
                    refs: [photos.groom.dataUrl, photos.bride.dataUrl],
                    baseImageId: run.baseImageId ?? undefined,
                    options: run.options,
                    extraPrompt: run.extraPrompt,
                    shootId: run.shootId,
                    parentId: run.parentId ?? undefined,
                    suiteId: run.suiteId ?? undefined,
                  }),
                });
                done += 1;
                setResults(current => [payload.item, ...current]);
                setBusy(current => current === null ? current : { ...current, index: done });
              }
              lastPlanRef.current = null;
              if (baseImage !== null) setBaseImage(null);
            } catch (err) {
              if (controller.signal.aborted) {
                setError({ message: t('error.canceled'), area: 'general', code: 'canceled' });
              } else if (err.code === 'missing_base') {
                // The stored base image was deleted (or pruned); drop it so the
                // next action starts from a clean state instead of failing again.
                lastPlanRef.current = null;
                setBaseImage(null);
                setError({ message: t('error.missingBase'), area: 'general', code: 'missing_base' });
              } else {
                lastPlanRef.current = { label: plan.label, runs: plan.runs.slice(done) };
                setError({
                  message: err.message,
                  area: 'general',
                  code: err.code ?? 'unknown',
                  suggestion: err.suggestion,
                  retryProvider: err.retryProvider,
                  failedProvider: plan.runs[done]?.provider,
                });
                if (err.code === 'auth' || err.code === 'config') setSettingsOpen(true);
              }
            } finally {
              abortRef.current = null;
              setBusy(null);
            }
          };

          const generate = (providerOverride) => {
            if (busy !== null) return;
            setError(null);
            const plan = buildPlan(providerOverride);
            if (plan !== undefined) void runPlan(plan);
          };

          /** Quick actions: 1K draft and 2K final without touching the form tier. */
          const quickGenerate = (tier) => {
            if (busy !== null) return;
            setError(null);
            const plan = buildPlan(undefined, { ...options, tier });
            if (plan !== undefined) void runPlan(plan);
          };

          /** Retake: append another take to the same shoot with the item's parameters. */
          const retake = (item) => {
            if (busy !== null) return;
            setError(null);
            void runPlan({
              label: t('result.retake'),
              runs: [{
                provider: item.provider,
                baseURL: item.baseURL || undefined,
                model: item.model || undefined,
                options: item.options,
                extraPrompt: item.extraPrompt,
                shootId: item.shootId,
                parentId: null,
                baseImageId: item.baseImageId ?? null,
                suiteId: item.suiteId ?? null,
                label: t('result.retake'),
              }],
            });
          };

          /** Continue editing: reuse a stored result as reference 3. */
          const continueEditing = (item) => {
            setBaseImage(item);
            setOptions(current => ({ ...current, ...item.options }));
            setExtraPrompt(item.extraPrompt ?? '');
            setError(null);
            try { paramsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); } catch { /* jsdom */ }
          };

          /** Toggle a result's favorite flag. */
          const toggleFavorite = (item) => {
            request('/favorite', { method: 'POST', body: JSON.stringify({ id: item.id, favorite: !item.favorite }) })
              .then(payload => {
                setResults(current => current.map(entry => entry.id === item.id ? { ...entry, favorite: payload.item.favorite } : entry));
              })
              .catch(err => setHistoryError(t('result.favoriteFail') + '：' + err.message));
          };

          /** Delete one stored result from this machine (two-step confirmation). */
          const removeResult = (item) => {
            if (deleteArmedId !== item.id) {
              setDeleteArmedId(item.id);
              return;
            }
            setDeleteArmedId(null);
            request('/clear', { method: 'POST', body: JSON.stringify({ id: item.id }) })
              .then(() => {
                setResults(current => current.filter(entry => entry.id !== item.id));
                setBaseImage(current => (current !== null && current.id === item.id ? null : current));
              })
              .catch(err => setHistoryError(t('result.clearFail') + '：' + err.message));
          };

          /** Clear the locally stored result history. */
          const clearHistory = () => {
            if (!clearArmed) {
              setClearArmed(true);
              return;
            }
            setClearArmed(false);
            request('/clear', { method: 'POST', body: JSON.stringify({}) })
              .then(() => { setResults([]); setHistoryError(''); setBaseImage(null); })
              .catch(err => setHistoryError(t('result.clearFail') + '：' + err.message));
          };

          /** Abort the in-flight generation; the Host cancels its upstream call. */
          const cancel = () => {
            if (abortRef.current !== null) abortRef.current.abort();
          };

          /** Group history items into shoots (shootId), newest shoot first.
           *
           * Version numbers are assigned against the full shoot, so filtering to
           * favorites still shows "第 n 版" for the take's original position.
           */
          const shoots = useMemo(() => {
            const groups = new Map();
            for (const item of results) {
              const key = item.shootId || item.id;
              const group = groups.get(key);
              if (group === undefined) {
                groups.set(key, { id: key, items: [item], newest: item.createdAt ?? 0 });
              } else {
                group.items.push(item);
                group.newest = Math.max(group.newest, item.createdAt ?? 0);
              }
            }
            const list = [...groups.values()];
            for (const group of list) {
              group.items.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
              group.total = group.items.length;
              for (const [index, item] of group.items.entries()) item.version = index + 1;
            }
            list.sort((a, b) => b.newest - a.newest);
            if (filter !== 'favorite') return list;
            return list
              .map(group => ({ ...group, items: group.items.filter(item => item.favorite) }))
              .filter(group => group.items.length > 0);
          }, [results, filter]);

          /** Group header label: provider(s), model, suite/continued badges. */
          const groupHeader = (group) => {
            const providerIds = [...new Set(group.items.map(item => item.provider))];
            const models = [...new Set(group.items.map(item => item.model))];
            return providerIds.length > 1
              ? tr('result.compareMeta', { providers: providerIds.map(providerLabel).join(' / ') })
              : tr('result.groupMeta', { provider: providerLabel(providerIds[0]), model: models[0] ?? '' });
          };

          const errorCodeTitle = (code) => {
            if (code === 'person') return t('error.person');
            if (code === 'auth') return t('error.auth');
            if (code === 'rate') return t('error.rate');
            if (code === 'timeout') return t('error.timeout');
            return t('error.generic');
          };

          /** One result card. */
          const resultCard = (group, item, index) => {
            const total = group.total ?? group.items.length;
            const version = total > 1
              ? h('span', { className: 'ws-badge' }, tr('result.version', { n: item.version ?? index + 1 }))
              : null;
            const suiteBadge = item.suiteId ? h('span', { className: 'ws-badge ws-badge-suite' }, t('suite.badge') + ' · ' + optionLabel('scene', item.options?.scene)) : null;
            const providerBadge = [...new Set(group.items.map(entry => entry.provider))].length > 1
              ? h('span', { className: 'ws-badge' }, providerLabel(item.provider))
              : null;
            const meta = h('div', { className: 'ws-shot-item-meta' },
              version,
              suiteBadge,
              providerBadge,
              h('span', { className: 'ws-muted' }, item.model));
            const favoriteButton = h('button', {
              type: 'button',
              className: 'ws-icon-button' + (item.favorite ? ' ws-icon-active' : ''),
              title: item.favorite ? t('result.unfavorite') : t('result.favorite'),
              'aria-label': item.favorite ? t('result.unfavorite') : t('result.favorite'),
              'aria-pressed': item.favorite,
              onClick: () => toggleFavorite(item),
            }, item.favorite ? '★' : '☆');
            const downloadLink = h('a', {
              className: 'ws-ghost ws-small',
              href: item.url,
              download: 'wedding-' + String(item.id) + '.' + extensionOf(item.mediaType),
            }, t('result.download'));
            const copyButton = h('button', {
              type: 'button',
              className: 'ws-ghost ws-small',
              onClick: () => copyPrompt(item),
            }, copiedId === item.id ? t('result.copied') : t('result.copyPrompt'));
            const tools = h('div', { className: 'ws-row-actions ws-shot-actions' }, favoriteButton, downloadLink, copyButton);
            const deleting = deleteArmedId === item.id;
            const actions = h('div', { className: 'ws-row-actions ws-shot-actions' },
              h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: () => continueEditing(item) }, t('result.edit')),
              h('button', { type: 'button', className: 'ws-ghost ws-small', disabled: busy !== null, onClick: () => retake(item) }, t('result.retakeOne')),
              h('button', {
                type: 'button',
                className: 'ws-ghost ws-small' + (deleting ? ' ws-ghost-danger' : ''),
                onClick: () => removeResult(item),
              }, deleting ? t('result.deleteConfirm') : t('result.delete')));
            const preview = h('button', {
              type: 'button',
              className: 'ws-shot-open',
              title: t('result.view'),
              'aria-label': t('result.view'),
              onClick: () => setViewer(item),
            }, h('img', {
              className: 'ws-shot-image',
              src: item.url,
              alt: `${t('result.title')} · ${optionLabel('scene', item.options?.scene)} · ${tr('result.version', { n: item.version ?? index + 1 })}`,
              loading: 'lazy',
            }));
            return h('div', { className: 'ws-shot-item', key: item.id },
              preview,
              meta,
              tools,
              actions);
          };

          /** One shoot group. */
          const shootCard = (group) => {
            const first = group.items[0];
            const total = group.total ?? group.items.length;
            const aspect = first.options?.aspect ?? first.aspect;
            const tier = first.options?.tier ?? first.tier;
            const size = first.provider === 'seedream' ? catalog?.sizes?.seedream?.[aspect]?.[tier] : undefined;
            const time = formatTime(first.createdAt);
            return h('section', { className: 'ws-shot', key: group.id },
              h('div', { className: 'ws-shot-head' },
                h('div', { className: 'ws-shot-titles' },
                  h('div', { className: 'ws-shot-title' }, groupHeader(group)),
                  h('div', { className: 'ws-muted ws-shot-sub' }, [time, aspect, tier, size].filter(Boolean).join(' · '))),
                h('div', { className: 'ws-row-actions' },
                  first.suiteId
                    ? h('span', { className: 'ws-badge ws-badge-suite' }, tr('result.suite', { n: total }))
                    : h('span', { className: 'ws-badge' }, tr('result.count', { n: total })),
                  h('button', {
                    type: 'button',
                    className: 'ws-ghost ws-small',
                    disabled: busy !== null,
                    onClick: () => retake(group.items[group.items.length - 1]),
                  }, t('result.retake')))),
              group.items.some(item => item.parentId !== null)
                ? h('div', { className: 'ws-shot-badges' }, h('span', { className: 'ws-badge' }, t('result.fromBase')))
                : null,
              h('div', { className: 'ws-shot-grid' }, group.items.map((item, index) => resultCard(group, item, index))));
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

          const elapsedSeconds = busy === null ? 0 : Math.max(0, Math.floor((Date.now() - busy.startedAt) / 1000));
          const plannedImages = suiteMode ? suiteScenes.length : compareMode ? 2 : candidateCount;
          const seedreamImages = compareMode ? 1 : (settings.provider === 'seedream' ? plannedImages : 0);
          const unitCost = catalog?.costs?.seedream?.[options.tier];
          const costEstimate = seedreamImages > 0 && typeof unitCost === 'number' ? unitCost * seedreamImages : null;
          const etaMin = Math.max(1, Math.ceil(plannedImages * 20 / 60));
          const etaMax = Math.max(1, Math.ceil(plannedImages * 60 / 60));
          /** Tooltip cost for the one-click 1K/2K draft/final buttons. */
          const quickCostTitle = (tier) => {
            const unit = catalog?.costs?.seedream?.[tier];
            if (typeof unit !== 'number') return undefined;
            return tr('params.costTitle', { cost: (unit * candidateCount).toFixed(2), n: candidateCount });
          };
          const errorArea = error?.area ?? 'general';
          const isPersonError = error?.code === 'person';
          const failedProvider = error?.failedProvider;
          const otherProvider = settings.provider === 'seedream' ? 'compatible' : 'seedream';
          const switchTarget = (error?.retryProvider && error.retryProvider !== failedProvider) ? error.retryProvider : otherProvider;
          const canSwitch = isPersonError && switchTarget !== failedProvider && status[switchTarget]?.configured === true;
          const errorActions = [];
          if (error !== null && error.code !== 'ui' && error.code !== 'canceled') {
            if (canSwitch) {
              errorActions.push(h('button', {
                key: 'switch',
                type: 'button',
                className: 'ws-primary ws-small',
                onClick: () => generate(switchTarget),
              }, t('error.switch')));
            }
            if (lastPlanRef.current !== null) {
              errorActions.push(h('button', {
                key: 'retry',
                type: 'button',
                className: 'ws-ghost ws-small',
                onClick: () => { if (lastPlanRef.current !== null) void runPlan(lastPlanRef.current); },
              }, t('error.retry')));
            }
            if (error.code === 'auth' || error.code === 'config') {
              errorActions.push(h('button', { key: 'settings', type: 'button', className: 'ws-ghost ws-small', onClick: () => setSettingsOpen(true) }, t('error.goConfigure')));
            }
          }

          return h('div', { className: 'ws-root' },
            h('style', null, WS_STYLE),
            h('datalist', { id: 'ws-model-options' }, (providerInfo?.modelOptions ?? []).map(model => h('option', { key: model, value: model }))),

            h('div', { className: 'ws-header' },
              h('div', { className: 'ws-title' }, t('tab.title')),
              h('div', { className: 'ws-header-actions' },
                providerStatus !== undefined && providerStatus.configured === false
                  ? h('button', { type: 'button', className: 'ws-badge ws-badge-warn ws-badge-button', onClick: () => setSettingsOpen(true) }, t('status.missing'))
                  : h('span', { className: 'ws-badge ws-badge-ok' }, t('status.configured')),
                h('button', {
                  type: 'button',
                  className: 'ws-ghost',
                  'aria-expanded': settingsOpen,
                  'aria-controls': 'ws-settings',
                  onClick: () => setSettingsOpen(value => !value),
                }, settingsOpen ? t('settings.collapse') : t('settings.expand')))),

            providerStatus !== undefined && providerStatus.configured === false && !settingsOpen
              ? h('button', { type: 'button', className: 'ws-notice', onClick: () => setSettingsOpen(true) }, t('firstRun'))
              : null,

            settingsOpen
              ? h('section', { className: 'ws-section', id: 'ws-settings', ref: settingsRef },
                h('div', { className: 'ws-section-title' }, t('settings.title')),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.provider')),
                  h('select', {
                    className: 'ws-input',
                    value: settings.provider,
                    onChange: event => setSettings(current => ({ ...current, provider: event.target.value === 'compatible' ? 'compatible' : 'seedream' })),
                  }, providers.map(item => h('option', { key: item.id, value: item.id }, item.label)))),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.baseURL')),
                  h('input', {
                    className: 'ws-input',
                    spellCheck: false,
                    value: channel.baseURL,
                    placeholder: providerInfo?.defaultBaseURL ?? '',
                    onChange: event => setChannelField('baseURL', event.target.value),
                  })),
                h('label', { className: 'ws-field' },
                  h('span', { className: 'ws-field-label' }, t('settings.model')),
                  h('input', {
                    className: 'ws-input',
                    spellCheck: false,
                    value: channel.model,
                    list: 'ws-model-options',
                    placeholder: providerInfo?.defaultModel ?? '',
                    onChange: event => setChannelField('model', event.target.value),
                  })),
                h('p', { className: 'ws-help' }, t('settings.modelHint')),
                h('div', { className: 'ws-row-actions' },
                  providerInfo?.defaultBaseURL
                    ? h('button', {
                      type: 'button',
                      className: 'ws-ghost ws-small',
                      onClick: () => setSettings(current => ({
                        ...current,
                        channels: {
                          ...current.channels,
                          [current.provider]: {
                            baseURL: providerInfo.defaultBaseURL ?? '',
                            model: providerInfo.defaultModel ?? '',
                          },
                        },
                      })),
                    }, t('settings.useRecommended'))
                    : null),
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
                errorArea === 'settings' && error !== null
                  ? h('p', { className: 'ws-inline-error', role: 'alert' }, error.message)
                  : null,
                providerInfo?.hint ? h('p', { className: 'ws-help' }, providerInfo.hint) : null,
                providerInfo?.docURL ? h('p', { className: 'ws-help' }, h('a', { href: providerInfo.docURL, target: '_blank', rel: 'noreferrer' }, providerInfo.docURL)) : null,
                h('p', { className: 'ws-help' }, t('settings.privacy')))
              : null,

            h('section', { className: 'ws-section', ref: refsRef },
              h('div', { className: 'ws-section-title' }, t('refs.title')),
              h('div', { className: 'ws-photos' }, photoCard('groom', t('refs.groom')), photoCard('bride', t('refs.bride'))),
              h('p', { className: 'ws-help' }, t('refs.hint')),
              errorArea === 'refs' && error !== null ? h('p', { className: 'ws-inline-error', role: 'alert' }, error.message) : null,
              h('label', { className: 'ws-consent' },
                h('input', { type: 'checkbox', checked: consent, onChange: event => setConsent(event.target.checked) }),
                h('span', null, t('refs.consent'))),
              errorArea === 'consent' && error !== null ? h('p', { className: 'ws-inline-error', role: 'alert' }, error.message) : null,
              results.length > 0 && (photos.groom === null || photos.bride === null)
                ? h('p', { className: 'ws-help ws-inline-warn' }, t('refs.reloadHint'))
                : null,
              h('p', { className: 'ws-help' }, t('refs.notice'))),

            h('section', { className: 'ws-section', ref: paramsRef },
              h('div', { className: 'ws-section-title' }, t('params.title')),
              baseImage !== null
                ? h('div', { className: 'ws-base' },
                  h('img', { className: 'ws-base-thumb', src: baseImage.url, alt: t('base.title') }),
                  h('div', { className: 'ws-base-text' },
                    h('strong', null, t('base.title')),
                    h('p', { className: 'ws-help' }, t('base.hint'))),
                  h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: () => setBaseImage(null) }, t('base.clear')))
                : null,
              h('div', { className: 'ws-grid' },
                select('shotSize'), select('camera'), select('outfit'),
                select('lighting'), select('scene'), select('style'),
                select('aspect'), select('tier')),
              h('p', { className: 'ws-help' }, t('params.size') + '：' + sizeHint()),
              h('label', { className: 'ws-field ws-field-full' },
                h('span', { className: 'ws-field-label' }, t('extra.label')),
                h('textarea', {
                  className: 'ws-input ws-textarea',
                  rows: 2,
                  value: extraPrompt,
                  placeholder: t('extra.placeholder'),
                  onChange: event => setExtraPrompt(event.target.value),
                })),
              h('div', { className: 'ws-preset-row' },
                h('span', { className: 'ws-field-label' }, t('params.presets')),
                h('select', {
                  className: 'ws-input ws-preset-select',
                  value: selectedPreset,
                  onChange: event => {
                    const name = event.target.value;
                    setSelectedPreset(name);
                    const preset = presets.find(item => item.name === name);
                    if (preset) applyPreset(preset);
                  },
                }, [h('option', { key: '__empty', value: '' }, presets.length === 0 ? t('params.presetEmpty') : t('params.presetPick')),
                  ...presets.map(item => h('option', { key: item.name, value: item.name }, item.name))]),
                h('input', {
                  className: 'ws-input ws-preset-name',
                  spellCheck: false,
                  placeholder: t('params.presetPlaceholder'),
                  value: presetName,
                  onChange: event => setPresetName(event.target.value),
                }),
                h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: savePreset }, t('params.presetSave')),
                presets.length > 0
                  ? h('button', {
                    type: 'button',
                    className: 'ws-ghost ws-small',
                    disabled: selectedPreset.length === 0,
                    onClick: () => {
                      if (selectedPreset.length > 0) deletePreset(selectedPreset);
                    },
                  }, t('params.presetDelete'))
                  : null,
                h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: exportPresets }, t('params.presetExport')),
                presetIOOpen
                  ? null
                  : h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: () => setPresetIOOpen(true) }, t('params.presetImport')),
                presetHint.length > 0 ? h('span', { className: 'ws-saved', role: 'status', 'aria-live': 'polite' }, presetHint) : null),
              presetIOOpen
                ? h('div', { className: 'ws-preset-io' },
                  h('textarea', {
                    className: 'ws-input ws-textarea ws-preset-io-text',
                    rows: 3,
                    value: presetText,
                    placeholder: t('params.presetIOPlaceholder'),
                    onChange: event => setPresetText(event.target.value),
                  }),
                  h('div', { className: 'ws-row-actions' },
                    h('button', { type: 'button', className: 'ws-primary ws-small', onClick: importPresets }, t('params.presetImportConfirm')),
                    h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: () => setPresetIOOpen(false) }, t('params.presetClose'))))
                : null,
              errorArea === 'params' && error !== null ? h('p', { className: 'ws-inline-error', role: 'alert' }, error.message) : null,
              h('details', {
                className: 'ws-preview',
                onToggle: event => setPreviewOpen(event.currentTarget.open),
              },
              h('summary', null, t('preview.title')),
              previewLoading
                ? h('p', { className: 'ws-help', role: 'status', 'aria-live': 'polite' }, t('preview.loading'))
                : preview === null
                  ? null
                  : preview.error
                    ? h('p', { className: 'ws-inline-error', role: 'alert' }, preview.error)
                    : h('pre', { className: 'ws-prompt' }, preview.text))),

            h('section', { className: 'ws-section' },
              h('div', { className: 'ws-toggle-row' },
                h('label', { className: 'ws-toggle' },
                  h('input', {
                    type: 'checkbox',
                    checked: suiteMode,
                    onChange: event => {
                      setSuiteMode(event.target.checked);
                      if (event.target.checked) setCompareMode(false);
                    },
                  }),
                  h('span', null, t('suite.label'))),
                h('label', { className: 'ws-toggle' },
                  h('input', {
                    type: 'checkbox',
                    checked: compareMode,
                    onChange: event => {
                      setCompareMode(event.target.checked);
                      if (event.target.checked) setSuiteMode(false);
                    },
                  }),
                  h('span', null, t('compare.label'))),
                h('label', { className: 'ws-inline-field' },
                  h('span', { className: 'ws-field-label' }, t('candidates.label')),
                  h('select', {
                    className: 'ws-input ws-count-select',
                    value: candidateCount,
                    disabled: suiteMode || compareMode,
                    onChange: event => setCandidateCount(Math.min(limits.candidates, Math.max(1, Number(event.target.value) || 1))),
                  }, Array.from({ length: limits.candidates }, (_, index) => index + 1).map(count => h('option', { key: count, value: count }, String(count)))))),
              suiteMode
                ? h('div', { className: 'ws-suite' },
                  h('p', { className: 'ws-help' }, tr('suite.hint', { n: limits.suiteScenes })),
                  h('div', { className: 'ws-chips' }, sceneEntries.map(item => h('button', {
                    type: 'button',
                    key: item.id,
                    className: 'ws-chip' + (suiteScenes.includes(item.id) ? ' ws-chip-active' : ''),
                    'aria-pressed': suiteScenes.includes(item.id),
                    disabled: !suiteScenes.includes(item.id) && suiteScenes.length >= limits.suiteScenes,
                    title: !suiteScenes.includes(item.id) && suiteScenes.length >= limits.suiteScenes ? tr('suite.max', { n: limits.suiteScenes }) : undefined,
                    onClick: () => toggleSuiteScene(item.id),
                  }, item.label))))
                : null,
              compareMode
                ? h('p', { className: 'ws-help' }, t('compare.hint'))
                : h('p', { className: 'ws-help' }, tr('candidates.hint', { n: candidateCount })),
              h('p', { className: 'ws-help' }, costEstimate === null
                ? t('params.costUnknown')
                : tr('params.costLine', { cost: costEstimate.toFixed(2), n: seedreamImages })),
              h('p', { className: 'ws-help' }, etaMin === etaMax
                ? tr('params.timeLineSingle', { min: etaMin })
                : tr('params.timeLine', { min: etaMin, max: etaMax }))),

            h('div', { className: 'ws-generate-row' },
              h('button', {
                type: 'button',
                className: 'ws-primary',
                disabled: busy !== null,
                onClick: () => generate(),
              }, busy !== null ? t('generating') : (suiteMode ? t('suite.generate') : t('generate'))),
              h('button', {
                type: 'button',
                className: 'ws-ghost ws-small',
                disabled: busy !== null || suiteMode || compareMode,
                title: quickCostTitle('1K'),
                onClick: () => quickGenerate('1K'),
              }, t('draft')),
              h('button', {
                type: 'button',
                className: 'ws-ghost ws-small',
                disabled: busy !== null || suiteMode || compareMode,
                title: quickCostTitle('2K'),
                onClick: () => quickGenerate('2K'),
              }, t('final')),
              busy !== null
                ? h('button', { type: 'button', className: 'ws-ghost', onClick: cancel }, t('cancel'))
                : null),
            busy !== null
              ? h('div', { className: 'ws-progress', role: 'status', 'aria-live': 'polite' },
                h('span', { className: 'ws-progress-dot', 'aria-hidden': true }),
                tr('progress', { i: Math.min(busy.index + 1, busy.total), n: busy.total, s: elapsedSeconds }),
                h('span', { className: 'ws-muted' }, busy.total > 1 && busy.label.length > 0 && busy.label !== t('generate') ? tr('progressLabel', { label: busy.label }) : null))
              : null,

            error !== null && error.code === 'canceled'
              ? h('p', { className: 'ws-help', role: 'status', 'aria-live': 'polite' }, error.message)
              : null,
            error !== null && error.code !== 'canceled'
              ? h('div', { className: 'ws-error', role: 'alert' },
                h('strong', null, error.code === 'ui' || error.code === 'missing_base' || error.code === undefined ? t('error.title') : errorCodeTitle(error.code)),
                h('p', null, error.message),
                error.suggestion ? h('p', { className: 'ws-help' }, error.suggestion) : null)
              : null,
            isPersonError
              ? h('p', { className: 'ws-help' }, t('error.personFix'))
              : null,
            errorActions.length > 0
              ? h('div', { className: 'ws-row-actions ws-error-actions' }, errorActions)
              : null,

            h('section', { className: 'ws-section ws-results' },
              h('div', { className: 'ws-section-head' },
                h('div', { className: 'ws-section-title' }, t('result.title')),
                h('div', { className: 'ws-row-actions' },
                  h('button', {
                    type: 'button',
                    className: 'ws-ghost ws-small' + (filter === 'all' ? ' ws-ghost-active' : ''),
                    onClick: () => setFilter('all'),
                  }, t('result.filterAll')),
                  h('button', {
                    type: 'button',
                    className: 'ws-ghost ws-small' + (filter === 'favorite' ? ' ws-ghost-active' : ''),
                    onClick: () => setFilter('favorite'),
                  }, t('result.filterFavorite')),
                  results.length > 0
                    ? h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: clearHistory },
                      clearArmed ? t('result.clearConfirm') : t('result.clear'))
                    : null)),
              historyError.length > 0 ? h('p', { className: 'ws-inline-error', role: 'alert' }, historyError) : null,
              results.length === 0
                ? h('p', { className: 'ws-help' }, t('result.empty'))
                : filter === 'favorite' && shoots.length === 0
                  ? h('div', { className: 'ws-empty-favorites' },
                    h('p', { className: 'ws-help' }, t('result.noFavorites')),
                    h('button', { type: 'button', className: 'ws-ghost ws-small', onClick: () => setFilter('all') }, t('result.viewAll')))
                  : shoots.map(group => shootCard(group)),
              results.length > 0 ? h('p', { className: 'ws-help' }, t('result.session')) : null),
            viewer !== null
              ? h('div', { className: 'ws-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('result.title'), onClick: () => setViewer(null) },
                h('img', { className: 'ws-viewer-image', src: viewer.url, alt: t('result.title') }),
                h('div', { className: 'ws-viewer-actions' },
                  h('a', {
                    className: 'ws-primary ws-small',
                    href: viewer.url,
                    download: 'wedding-' + String(viewer.id) + '.' + extensionOf(viewer.mediaType),
                    onClick: event => event.stopPropagation(),
                  }, t('result.download')),
                  h('button', {
                    type: 'button',
                    className: 'ws-ghost ws-small',
                    onClick: event => { event.stopPropagation(); setViewer(null); },
                  }, t('result.closeViewer'))))
              : null);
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
.ws-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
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
.ws-row-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ws-primary {
  display: inline-flex; align-items: center; justify-content: center;
  flex: 1; padding: 8px 14px; cursor: pointer;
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
.ws-primary.ws-small { flex: none; width: auto; padding: 5px 10px; font-weight: 500; }
.ws-ghost {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 5px 10px; cursor: pointer; text-decoration: none;
  color: var(--dsw-alias-label-secondary); font: inherit;
  background: transparent; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 8px);
}
.ws-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ws-ghost:disabled { cursor: default; opacity: 0.5; }
.ws-ghost.ws-small { padding: 2px 8px; font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-ghost-active { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-selected); }
.ws-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: var(--dsw-font-xxs-12-font-size, 12px); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.ws-badge-ok { background: var(--dsw-alias-state-success-tertiary); }
.ws-badge-warn { background: var(--dsw-alias-state-warn-tertiary); }
.ws-badge-suite { background: var(--dsw-alias-state-business-tertiary, var(--dsw-alias-bg-layer-1)); }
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
.ws-error-actions { justify-content: flex-start; }
.ws-retry { align-self: flex-start; margin-top: 4px; }
.ws-rings { flex: none; display: block; }
.ws-generate-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-generate-row .ws-primary { flex: 1 1 140px; }
.ws-results { padding-bottom: 8px; }
.ws-open {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font: inherit;
  background: var(--dsw-alias-button-elevated-fill);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
}
.ws-open:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ws-progress { display: flex; align-items: center; gap: 8px; font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); }
.ws-progress-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-brand-primary); display: inline-block; flex: none; animation: ws-pulse 1.2s ease-in-out infinite; }
@keyframes ws-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
.ws-base { display: flex; align-items: center; gap: 10px; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-1); }
.ws-base-thumb { width: 56px; height: 72px; object-fit: cover; border-radius: var(--dsw-radius-sm, 6px); flex: none; }
.ws-base-text { flex: 1; min-width: 0; }
.ws-base-text p { margin: 2px 0 0; }
.ws-preset-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ws-preset-select { width: auto; min-width: 96px; }
.ws-preset-name { width: 120px; }
.ws-preset-io { display: flex; flex-direction: column; gap: 6px; }
.ws-preset-io-text { min-height: 64px; font-family: monospace; font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-toggle-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ws-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: var(--dsw-font-xs-13-font-size, 13px); color: var(--dsw-alias-label-secondary); cursor: pointer; }
.ws-inline-field { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.ws-count-select { width: 64px; }
.ws-suite { display: flex; flex-direction: column; gap: 6px; }
.ws-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ws-chip {
  padding: 4px 10px; cursor: pointer; font: inherit;
  font-size: var(--dsw-font-xs-13-font-size, 13px);
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
}
.ws-chip:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ws-chip-active { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-selected); background: var(--dsw-alias-interactive-bg-hover); }
.ws-shot { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg, 12px); background: var(--dsw-alias-bg-layer-1); }
.ws-shot-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.ws-shot-titles { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ws-shot-title { font-size: var(--dsw-font-xs-13-font-size, 13px); font-weight: 600; }
.ws-shot-sub { font-size: var(--dsw-font-xxs-12-font-size, 12px); }
.ws-shot-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.ws-shot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
.ws-shot-item { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-1); }
.ws-shot-image { width: 100%; border-radius: var(--dsw-radius-sm, 6px); display: block; background: var(--dsw-alias-bg-layer-1); }
.ws-shot-open { padding: 0; border: none; background: transparent; cursor: zoom-in; display: block; width: 100%; }
.ws-viewer {
  position: fixed; inset: 0; z-index: 40;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  padding: 16px; background: rgba(0, 0, 0, 0.72);
}
.ws-viewer-image {
  max-width: 100%; max-height: calc(100% - 56px); object-fit: contain;
  border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-1);
}
.ws-viewer-actions { display: flex; align-items: center; gap: 8px; }
.ws-ghost-danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-secondary); }
.ws-inline-warn { color: var(--dsw-alias-state-warn-primary); }
.ws-empty-favorites { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-root button:focus-visible, .ws-root a:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.ws-shot-item-meta { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: var(--dsw-font-xxs-12-font-size, 12px); justify-content: space-between; }
.ws-shot-actions { justify-content: flex-end; gap: 4px; }
.ws-icon-button {
  border: none; background: transparent; cursor: pointer; font-size: 16px; line-height: 1;
  color: var(--dsw-alias-label-secondary); padding: 2px 4px; border-radius: var(--dsw-radius-sm, 6px);
}
.ws-icon-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ws-icon-active { color: var(--dsw-alias-state-warn-primary); }
`;
