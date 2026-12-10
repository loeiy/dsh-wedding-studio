/**
 * Wedding-studio prompt catalogs and prompt assembly.
 *
 * The Host owns the wording of every option so the browser only sends ids.
 * Each entry carries the Chinese label shown in the workbench and the Chinese
 * phrase that is spliced into the model prompt. The plugin ships a Chinese UI
 * only (no English resources), so labels are plain strings.
 *
 * Prompt assembly is deliberately deterministic: a vertical workbench does not
 * want the Agent to reinterpret the user's parameters, so the same option ids
 * always produce the same model prompt.
 */

/** Create a closed option catalog entry: `id` → label + prompt phrase. */
const entry = (id, label, phrase) => ({ id, label, phrase });

/** The option groups the workbench offers, in display order. */
export const OPTION_CATALOG = {
  shotSize: {
    label: '景别',
    entries: [
      entry('full', '全身', '全身入画的中远景，完整展示婚纱与身姿'),
      entry('three-quarter', '七分身', '七分身构图，从头顶到膝盖以下，兼顾表情与婚纱轮廓'),
      entry('half', '半身', '半身构图，腰部以上，人物表情与眼神清晰'),
      entry('closeup', '特写', '近景特写，肩部以上，突出两人相视的神情与妆容细节'),
    ],
  },
  camera: {
    label: '机位',
    entries: [
      entry('eye', '平视', '机位与人物视线同高，平视拍摄'),
      entry('low', '低角度仰拍', '低机位仰拍，人物显得修长挺拔，背景留出天空'),
      entry('high', '高角度俯拍', '略高机位俯拍，环境包围人物'),
      entry('side', '侧面', '侧面机位，强调两人侧脸轮廓与互动'),
      entry('over-shoulder', '过肩', '过肩机位，从一人肩后取另一人的神情'),
      entry('back', '背影', '机位在人物身后，拍背影与牵手回眸'),
    ],
  },
  outfit: {
    label: '穿搭',
    entries: [
      entry('white-dress', '西式白纱', '新娘穿白色蕾丝拖尾婚纱、头纱与捧花，新郎穿黑色西装、白衬衫与领结'),
      entry('light-dress', '轻婚纱', '新娘穿缎面轻婚纱与珍珠耳饰，新郎穿浅色西装'),
      entry('xinhua', '新中式秀禾', '新娘穿正红色秀禾服与金线刺绣、手持团扇，新郎穿中式立领礼服'),
      entry('qipao', '旗袍', '新娘穿红金刺绣改良旗袍，新郎穿深色中山装'),
      entry('evening', '晚礼服', '新娘穿香槟色晚礼服，新郎穿深色三件套西装'),
      entry('hanfu', '汉服婚服', '新娘穿凤冠霞帔汉服婚服，新郎穿红色圆领袍'),
    ],
  },
  lighting: {
    label: '光影',
    entries: [
      entry('golden', '黄昏逆光', '黄昏逆光，金色轮廓光与暖色空气感，轻微镜头光晕'),
      entry('soft', '阴天柔光', '阴天柔和散射光，肤色通透自然'),
      entry('church', '教堂暖光', '教堂彩色玻璃透入的暖光，光柱与空气尘埃'),
      entry('studio', '影棚布光', '影棚柔光箱布光，干净背景，高级时装质感'),
      entry('neon', '夜景霓虹', '城市夜景霓虹，蓝紫色环境光，冷暖对比'),
      entry('moon', '月夜冷光', '月夜冷色月光与暖色补光，夜空星点'),
    ],
  },
  scene: {
    label: '场景',
    entries: [
      entry('beach', '海边礁石', '海边礁石与落日海浪，远处海平线'),
      entry('grass', '草原', '开阔草原与远山，风吹草浪'),
      entry('church', '教堂', '欧式教堂内部，暖色长椅与拱门'),
      entry('oldtown', '古镇', '江南古镇青石板路与白墙黛瓦'),
      entry('city', '城市夜景', '城市天际线夜景，车流光轨'),
      entry('studio', '纯色影棚', '纯色影棚背景，无杂物，突出人物'),
      entry('snow', '雪景', '雪地与雪山背景，落雪与呼吸白雾'),
    ],
  },
  style: {
    label: '风格',
    entries: [
      entry('realistic', '写实摄影', '专业婚纱摄影，写实人像，真实皮肤纹理与发丝细节'),
      entry('cinematic', '电影感', '电影感剧照，浅景深，体积光，电影调色'),
      entry('film', '胶片质感', '胶片质感，轻微颗粒，柔和低饱和色调'),
      entry('artistic', '新中式画意', '新中式画意，工笔淡彩意境，留白构图'),
    ],
  },
  aspect: {
    label: '画幅',
    entries: [
      entry('3:4', '竖幅 3:4', '竖幅 3:4'),
      entry('9:16', '竖屏 9:16', '竖屏 9:16'),
      entry('2:3', '竖幅 2:3', '竖幅 2:3'),
      entry('3:2', '横幅 3:2', '横幅 3:2'),
      entry('1:1', '方形 1:1', '方形 1:1'),
      entry('4:3', '横幅 4:3', '横幅 4:3'),
      entry('16:9', '横幅 16:9', '横幅 16:9'),
    ],
  },
  tier: {
    label: '清晰度',
    entries: [
      entry('1K', '1K 草稿', '1K'),
      entry('1.5K', '1.5K 推荐', '1.5K'),
      entry('2K', '2K 成片', '2K'),
    ],
  },
};

/** All option-group ids, used to validate an incoming request. */
export const OPTION_GROUPS = Object.keys(OPTION_CATALOG);

/** Default option ids; also used when a request omits a group. */
export const DEFAULT_OPTIONS = {
  shotSize: 'half',
  camera: 'eye',
  outfit: 'white-dress',
  lighting: 'golden',
  scene: 'beach',
  style: 'realistic',
  aspect: '3:4',
  tier: '1.5K',
};

/** Multi-scene suite ceiling: one image per selected scene. */
export const MAX_SUITE_SCENES = 4;

/** Candidate ceiling for a single shoot (same prompt, multiple takes). */
export const MAX_CANDIDATES = 4;

/** Scene ids that can be queued in suite mode. */
export const SUITE_SCENES = OPTION_CATALOG.scene.entries.map(item => item.id);

/** The browser-facing version of the catalog (phrases never leave the Host). */
export function publicCatalog() {
  const out = {};
  for (const [group, value] of Object.entries(OPTION_CATALOG)) {
    out[group] = {
      label: value.label,
      entries: value.entries.map(({ id, label }) => ({ id, label })),
    };
  }
  return out;
}

/** Resolve one option group entry, falling back to the declared default. */
function pick(group, id) {
  const catalog = OPTION_CATALOG[group];
  const found = catalog.entries.find(item => item.id === id);
  if (found !== undefined) return found;
  const fallback = catalog.entries.find(item => item.id === DEFAULT_OPTIONS[group]);
  return fallback ?? catalog.entries[0];
}

/** Normalized option ids from a request (invalid values fall back to defaults). */
export function normalizeOptions(input) {
  const source = typeof input === 'object' && input !== null ? input : {};
  const out = {};
  for (const group of OPTION_GROUPS) {
    const value = source[group];
    out[group] = pick(group, typeof value === 'string' ? value : undefined).id;
  }
  return out;
}

/** Keep a user-supplied extra prompt bounded and free of control characters. */
export function cleanExtraPrompt(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, 800);
}

/** The instruction appended when a previous result is reused as a base image. */
const BASE_IMAGE_INSTRUCTION = '参考图 3 是上一版成片（底图）：请保持底图的构图、场景、光影与画幅，只按额外要求做修改，不要把底图整体重画；参考图 1 与参考图 2 仍分别对应两位主角，用于锁定面孔、发型与体型。';

/**
 * Build the final Chinese prompt from normalized option ids and an extra note.
 *
 * @param {Record<string, string>} options - normalized option ids.
 * @param {string} extraPrompt - optional free-form requirement.
 * @param {{ hasBaseImage?: boolean }} [context] - whether a base image is sent as reference 3.
 * @returns {string} the prompt sent to the image model.
 */
export function buildPrompt(options, extraPrompt, context = {}) {
  const shot = pick('shotSize', options.shotSize);
  const camera = pick('camera', options.camera);
  const outfit = pick('outfit', options.outfit);
  const lighting = pick('lighting', options.lighting);
  const scene = pick('scene', options.scene);
  const style = pick('style', options.style);
  const aspect = pick('aspect', options.aspect);
  const parts = [
    '专业婚纱摄影成片。画面中有两位主角：男主角（参考图 1）与女主角（参考图 2）。严格保持参考图 1 与参考图 2 中人物的五官、脸型、发型与体型，不要替换成长相相似的其他人物。',
  ];
  if (context.hasBaseImage === true) parts.push(BASE_IMAGE_INSTRUCTION);
  parts.push(
    `景别与构图：${shot.phrase}。`,
    `机位：${camera.phrase}。`,
    `穿搭：${outfit.phrase}。`,
    `光影：${lighting.phrase}。`,
    `场景：${scene.phrase}。`,
    `画面风格：${style.phrase}，画幅 ${aspect.phrase}。`,
  );
  const extra = cleanExtraPrompt(extraPrompt);
  if (extra.length > 0) parts.push(`额外要求：${extra}。`);
  parts.push('两人自然互动、神情幸福，目光聚焦自然；画面干净，不出现文字、水印、边框与多余人物；摄影级细节。');
  return parts.join('');
}
