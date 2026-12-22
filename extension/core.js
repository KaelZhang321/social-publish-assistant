import {validateBinding} from './xhs-contract.js';
import {retireHistory, HISTORY_TEST_RECORDS, validateRetirementAuthorization} from './history-retirement.js';

export const APP_VERSION = '0.6.0';
export const ADAPTER_VERSION = 'xhs-dom-2';
export const STATE_VERSION = 4;
export const MAX_TASKS = 100;
export const MAX_ARCHIVES = 500;
export const MAX_PROPOSALS = 5;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_FILE_BYTES = 512000;

export const EDITORS = Object.freeze({
  x: 'https://x.com/compose/post',
  weibo: 'https://weibo.com/',
  xhs: 'https://creator.xiaohongshu.com/publish/publish',
  wechat: 'https://mp.weixin.qq.com/',
  substack: 'https://substack.com/home',
});

export const PLATFORM_RULES = Object.freeze({
  xhs: {label: '小红书', mode: '实验：单图填入 + 回读', titleMax: 20, bodyMax: 1000, titleRequired: true, weightedMax: null, media: '1 张 PNG/JPEG，≤5 MiB，单边 ≤20000，≤4000 万像素', intent: '仅填入，不发布'},
  x: {label: 'X', mode: '人工复制 + 手动入口 + 人工回执', titleMax: 0, bodyMax: null, titleRequired: false, weightedMax: 280, media: '随任务引用，不自动上传', intent: '人工发布'},
  weibo: {label: '微博', mode: '人工复制 + 手动入口 + 人工回执', titleMax: 0, bodyMax: 2000, titleRequired: false, weightedMax: null, media: '随任务引用，不自动上传', intent: '人工发布'},
  wechat: {label: '公众号', mode: '人工复制 + 手动入口 + 人工回执', titleMax: 200, bodyMax: 20000, titleRequired: true, weightedMax: null, media: '随任务引用，不自动上传', intent: '人工发布'},
  substack: {label: 'Substack', mode: '人工复制 + 手动入口 + 人工回执', titleMax: 200, bodyMax: 20000, titleRequired: true, weightedMax: null, media: '随任务引用，不自动上传', intent: '默认草稿'},
});

// Fixed error-code table shared by UI, worker and exported diagnostics/results.
export const ERROR_CODES = Object.freeze({
  PERMISSION_REQUIRED: '缺少创作中心访问权限；请在设置本人点击“连接小红书”并允许访问',
  LOGIN_REQUIRED: '平台要求本人登录、验证或处理风险提示；完成后再只读检查',
  RISK_PROMPT: '页面出现登录/验证/风险提示；操作已停止，不会绕过',
  UNSUPPORTED_PAGE: '当前页不是空白普通图文页或笔记管理页；请切换页面',
  PAGE_NOT_EMPTY: '编辑器已有标题、正文或图片；禁止覆盖旧内容',
  MEDIA_BASELINE_CHANGED: '上传后图片或编辑器状态变化；已停止写入，请保留现场只读核对',
  PAGE_CHANGED: '页面 URL、账号或结构变化，可能是平台改版；不会自动修复',
  UNKNOWN_KEEP_LOCK: '可能已写入且结果未知；禁止重试，请查看原现场并只读核对',
  RECEIPT_INVALID: '回执链接格式、域名或账号不匹配；仅接受标准 HTTPS 作品链接',
  RESTORE_CONFLICT: '恢复内容与本地记录冲突；已隔离为未知，请并排审计后一键处理',
  PRECHECK_FAILED: '写入前检查未通过；尚未产生副作用，处理后重新检查',
  RESULT_UNKNOWN: '执行中或页面变化，可能已写入；禁止重试，查看现场并只读核对',
});

export function errorCodeFor(message) {
  const m = String(message ?? '');
  if (/权限|授权|permission/i.test(m)) return 'PERMISSION_REQUIRED';
  if (/风险|验证|captcha|登录/i.test(m)) return 'RISK_PROMPT';
  if (/非空|旧稿|已有图片|已有正文|已有内容/.test(m)) return 'PAGE_NOT_EMPTY';
  if (/基线|上传后|媒体|预览图片|上传文件/.test(m)) return 'MEDIA_BASELINE_CHANGED';
  if (/仅支持|不支持的创作中心|未知页面参数|管理页不能|页面结构/.test(m)) return 'UNSUPPORTED_PAGE';
  if (/账号已变化|页面变化|页面跳转|URL 已变化|URL 或账号|页面 URL/.test(m)) return 'PAGE_CHANGED';
  if (/回执/.test(m)) return 'RECEIPT_INVALID';
  if (/冲突/.test(m)) return 'RESTORE_CONFLICT';
  if (/禁止重试|可能已写入|结果未知|重试/.test(m)) return 'UNKNOWN_KEEP_LOCK';
  return 'PRECHECK_FAILED';
}

const STATES = ['draft', 'ready', 'handed_off', 'submission_unknown', 'published_recorded'];
const CONFLICT_STATEMENT = '我已在目标账号核查，确认此稿未发布';
const CONFLICT_RECEIPT_STATEMENT = '我已人工核对远端账号与完整正文';
const FORBIDDEN_PACKAGE_KEYS = new Set(['id', 'status', 'revision', 'confirmation', 'receipt', 'attempt', 'xhs', 'restoreConflict', 'archivedAt', 'restoreConflictResolution', 'conflictResolution', 'log', 'testMode']);
const PACKAGE_KEYS = ['format', 'version', 'packageId', 'producer', 'tasks'];
const PACKAGE_TASK_KEYS = ['clientTaskId', 'platform', 'account', 'profile', 'accountProfileId', 'title', 'body', 'tags', 'images'];
const PACKAGE_IMAGE_KEYS = ['name', 'digest', 'type', 'width', 'height', 'size'];
const PACKAGE_PRODUCER_KEYS = ['tool', 'version'];

const fail = (message) => { throw new Error(message); };
const own = (obj, key) => Object.hasOwn(obj, key);
const active = (t) => ['handed_off', 'submission_unknown'].includes(t.status);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sha256Hex = /^[a-f0-9]{64}$/;
const tagList = (v) => Array.isArray(v) && v.length <= 10 && v.every((x) => typeof x === 'string' && x.trim() && x.trim().length <= 40);
const cleanTags = (v) => [...new Set(v.map((x) => x.trim()))];

// A preview is an immutable authorization, not a request to use the newest profile.
export function previewSnapshot(s, t, tabId, url) {
  const p = s.profiles.find((p) => p.id === t?.accountProfileId);
  if (!p) fail('账号配置不存在');
  return {taskId: t.id, revision: t.revision, platform: t.platform, account: t.account, title: t.title, body: t.body, imageDigest: t.media?.digest ?? null, media: t.media ? structuredClone(t.media) : null, tabId, url, profile: structuredClone(p)};
}

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  return value;
}

export const equal = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function verifyPreview(s, t, preview) {
  if (!preview || !equal(preview, previewSnapshot(s, t, preview.tabId, preview.url))) fail('预览账号、目标、稿件或图片已变化，请重新检查并预览');
}

export function assertWriteAllowed(s, t) {
  assertUnique(s, t);
  if (s.testPaused || s.tasks.some((x) => x.id !== t.id && x.testMode && !x.testReviewed && x.status !== 'published_recorded')) fail('测试会话活跃或已暂停，请人工查看结果后明确解除暂停');
  if (t.testMode && !t.testReviewed && s.tasks.some((x) => x.id !== t.id && active(x))) fail('测试前需先处理其他交接中或未知任务');
  if (t.restoreConflict) fail('恢复冲突尚未解决，禁止写入');
}

function identities(s, t) {
  const variants = [t, ...(t.restoreConflict?.records ?? [])];
  return variants.map((x) => {
    const p = s.profiles.find((p) => p.id === x.accountProfileId);
    // Local profile IDs (including historical import fallbacks) are never platform identity.
    // Personal/null evidence stays conservative even after profile edits, restart or restore.
    const personal = x.platform === 'xhs' && (
      x.xhs?.bindingMode === 'personal_manual' ||
      x.xhs?.identityEvidence === 'user_attested_personal_binding' ||
      (x.xhs?.identity && own(x.xhs.identity, 'stableId') && !x.xhs.identity.stableId) ||
      p?.evidence === 'user_attested_personal_binding' ||
      (p && !p.stableId) ||
      (x.platformAccountId && (x.platformAccountId === x.accountProfileId || x.platformAccountId === x.account || s.profiles.some((p) => p.id === x.platformAccountId)))
    );
    const stable = personal ? null : (x.xhs?.identity?.stableId ?? x.platformAccountId ?? p?.stableId ?? (!x.accountProfileId && x.platform !== 'xhs' ? x.account : null));
    return {platform: x.platform, stable, account: x.account};
  });
}

function locked(s, t) {
  // An archived uploaded-unknown task that the user reconciled after checking the platform keeps its evidence but no longer holds the account lock.
  const blocking = (other) => other.restoreConflict || (active(other) && other.reconciliation?.attested !== true);
  return [...s.tasks, ...s.archives].some((other) => other.id !== t.id && blocking(other) && identities(s, t).some((a) => identities(s, other).some((b) => a.platform === b.platform && (a.account === b.account || !a.stable || !b.stable || a.stable === b.stable))));
}

function text(v, name, max, empty = false) {
  if (typeof v !== 'string' || (!empty && !v.trim()) || v.length > max) fail(`${name} 无效或过长`);
  return v.trim();
}

export function normalize(input) {
  if (!isPlainObject(input)) fail('任务必须是对象');
  const platform = text(input.platform, '平台', 20);
  if (!Object.hasOwn(EDITORS, platform)) fail('不支持的平台');
  const account = text(input.account, '账号', 80).toLowerCase();
  if (!/^[a-z0-9_-]{1,80}$/.test(account)) fail('账号使用平台 handle / ID / Substack 子域名（不含 @）');
  if (platform === 'x' && !/^[a-z0-9_]{1,15}$/.test(account)) fail('X handle 无效');
  if (platform === 'weibo' && !/^\d+$/.test(account)) fail('微博账号填数字 UID');
  if (platform === 'substack' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(account)) fail('Substack 填 publication 子域名');
  return {platform, account, title: text(input.title ?? '', '标题', 200, true), body: text(input.body, '正文', 20000)};
}

const signature = (t) => {
  const n = normalize(t);
  return JSON.stringify([n.platform, n.account, n.title, n.body]);
};
const retiredDuplicate = (s, t) => (s.retirements ?? []).some(r => r.taskId === t.id || signature(r.record) === signature(t) || (t.platform === 'xhs' && r.record.platform === 'xhs' && r.record.title.trim() === t.title.trim() && r.record.body.trim() === t.body.trim()));
const duplicate = (s, t) => retiredDuplicate(s, t) || [...s.tasks, ...s.archives].some((other) => other.id !== t.id && signature(other) === signature(t));
const assertUnique = (s, t) => { if ((s.retirements ?? []).some(r => r.taskId === t.id) || duplicate(s, t)) fail('稿件与现有任务或归档重复'); };

const weightedLength = (body) => [...body].reduce((sum, c) => sum + (c.codePointAt(0) > 127 ? 2 : 1), 0);

export function preflight(t) {
  const issues = [];
  const chars = [...t.body].length;
  if (t.platform === 'x' && weightedLength(t.body) > 280) issues.push('X 保守加权计数超过 280；不支持长帖，链接不做缩短估算');
  if (t.platform === 'xhs' && (t.title.length > 20 || t.body.length > 1000)) issues.push('小红书标题超过 20 字或正文超过 1000 字');
  if (['xhs', 'wechat', 'substack'].includes(t.platform) && !t.title) issues.push('该平台需要标题');
  if (t.platform === 'weibo' && chars > 2000) issues.push('微博本地上限 2000 字');
  return issues;
}

export function validateReceipt(t, raw, account) {
  if (account !== t.account) fail('回执账号必须与任务账号完全一致');
  let u;
  try { u = new URL(raw); } catch { fail('回执 URL 无效'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) fail('回执仅允许标准 HTTPS URL，无凭据、端口或片段');
  const host = u.hostname, p = u.pathname;
  let ok = false;
  if (t.platform === 'x') ok = host === 'x.com' && new RegExp(`^/${t.account}/status/[0-9]+/?$`, 'i').test(p) && !u.search;
  if (t.platform === 'weibo') ok = host === 'weibo.com' && new RegExp(`^/${t.account}/[A-Za-z0-9]+/?$`).test(p) && !u.search;
  if (t.platform === 'xhs') ok = host === 'www.xiaohongshu.com' && /^\/explore\/[a-f0-9]{24}\/?$/.test(p) && [...u.searchParams.keys()].every((k) => ['xsec_token', 'xsec_source'].includes(k));
  if (t.platform === 'wechat') ok = host === 'mp.weixin.qq.com' && /^\/s\/[A-Za-z0-9_-]+$/.test(p) && !u.search;
  if (t.platform === 'substack') ok = host === `${t.account}.substack.com` && /^\/p\/[a-zA-Z0-9_-]+\/?$/.test(p) && !u.search;
  if (!ok) fail('回执 hostname / path / 账号不匹配（不接受短链、重定向或自定义域名）');
  return u.href;
}

// Read-only live precheck for receipt input; never writes or changes task state.
export function previewReceipt(t, raw, account) {
  const value = String(raw ?? '').trim();
  if (!value) return {ok: false, code: 'RECEIPT_INVALID', message: '输入完整 HTTPS 作品链接进行预检（不会保存）'};
  if (account !== t.account) return {ok: false, code: 'RECEIPT_INVALID', message: '回执账号必须与任务账号完全一致'};
  try {
    const normalized = validateReceipt(t, value, account);
    return {ok: true, code: 'OK', normalized, message: '格式、域名与账号匹配；仅为只读预检，尚未保存回执'};
  } catch (error) {
    return {ok: false, code: 'RECEIPT_INVALID', message: error.message};
  }
}

// ---------------------------------------------------------------------------
// Task packages (v1) and image descriptors
// ---------------------------------------------------------------------------

export function validateTaskPackage(raw) {
  if (!isPlainObject(raw)) fail('任务包必须是对象');
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_PACKAGE_KEYS.has(key)) fail(`任务包不能携带状态或控制字段：${key}`);
    if (!PACKAGE_KEYS.includes(key)) fail(`任务包包含不支持字段：${key}`);
  }
  if (raw.format !== 'social-publish-task-package' || raw.version !== 1) fail('任务包格式或版本不支持（需 social-publish-task-package v1）');
  if (!Array.isArray(raw.tasks) || !raw.tasks.length || raw.tasks.length > MAX_TASKS) fail('任务包需包含 1–100 个任务');
  let packageId = null;
  if (own(raw, 'packageId')) {
    if (typeof raw.packageId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(raw.packageId)) fail('packageId 无效');
    packageId = raw.packageId;
  }
  let producer = {tool: 'unknown', version: '0'};
  if (own(raw, 'producer')) {
    if (!isPlainObject(raw.producer)) fail('producer 必须是对象');
    for (const key of Object.keys(raw.producer)) if (!PACKAGE_PRODUCER_KEYS.includes(key)) fail(`producer 包含不支持字段：${key}`);
    producer = {tool: typeof raw.producer.tool === 'string' && raw.producer.tool.trim() ? raw.producer.tool.trim().slice(0, 40) : 'unknown', version: typeof raw.producer.version === 'string' ? raw.producer.version.trim().slice(0, 40) : '0'};
  }
  const tasks = raw.tasks.map((item, index) => {
    const label = `第 ${index + 1} 条任务`;
    if (!isPlainObject(item)) fail(`${label}必须是对象`);
    for (const key of Object.keys(item)) {
      if (FORBIDDEN_PACKAGE_KEYS.has(key)) fail(`${label}不能携带状态或控制字段：${key}`);
      if (!PACKAGE_TASK_KEYS.includes(key)) fail(`${label}包含不支持字段：${key}`);
    }
    const platform = text(item.platform, `${label}的平台`, 20);
    if (!Object.hasOwn(EDITORS, platform)) fail(`${label}平台不支持`);
    let clientTaskId = null;
    if (own(item, 'clientTaskId')) clientTaskId = text(item.clientTaskId, `${label}的 clientTaskId`, 128);
    let tags = [];
    if (own(item, 'tags')) {
      if (!tagList(item.tags)) fail(`${label}的 tags 无效（最多 10 个、每个 1–40 字）`);
      tags = cleanTags(item.tags);
    }
    let images = [];
    if (own(item, 'images')) {
      if (!Array.isArray(item.images) || item.images.length > 1) fail(`${label}最多支持 1 张图片`);
      images = item.images.map((img) => {
        if (!isPlainObject(img)) fail(`${label}图片描述必须是对象`);
        for (const key of Object.keys(img)) if (!PACKAGE_IMAGE_KEYS.includes(key)) fail(`${label}图片描述包含不支持字段：${key}`);
        const name = text(img.name, `${label}图片文件名`, 255);
        const out = {name};
        if (own(img, 'digest')) {
          if (typeof img.digest !== 'string' || !sha256Hex.test(img.digest)) fail(`${label}图片摘要无效`);
          out.digest = img.digest;
        }
        if (own(img, 'type')) {
          if (!['image/png', 'image/jpeg'].includes(img.type)) fail(`${label}图片仅支持 PNG/JPEG`);
          out.type = img.type;
        }
        for (const key of ['width', 'height']) {
          if (own(img, key)) {
            if (!Number.isInteger(img[key]) || img[key] < 1 || img[key] > 20000) fail(`${label}图片尺寸无效`);
            out[key] = img[key];
          }
        }
        if (out.width && out.height && out.width * out.height > 40000000) fail(`${label}图片超过 4000 万像素`);
        if (own(img, 'size')) {
          if (!Number.isInteger(img.size) || img.size < 1 || img.size > MAX_IMAGE_BYTES) fail(`${label}图片大小无效`);
          out.size = img.size;
        }
        return out;
      });
    }
    if (platform === 'xhs') {
      if (own(item, 'profile') && own(item, 'accountProfileId')) fail(`${label}不能同时提供 profile 与 accountProfileId`);
      const refSource = own(item, 'profile') ? item.profile : own(item, 'accountProfileId') ? item.accountProfileId : item.account;
      if (refSource === undefined) fail(`${label}：小红书任务需提供 profile（常用账号别名或昵称）`);
      const profile = text(refSource, `${label}的 profile`, 80);
      return {platform, profile, ...(clientTaskId ? {clientTaskId} : {}), title: text(item.title ?? '', '标题', 200, true), body: text(item.body, '正文', 20000), tags, images};
    }
    if (own(item, 'profile') || own(item, 'accountProfileId')) fail(`${label}：仅小红书任务使用 profile`);
    const n = normalize({platform, account: item.account, title: item.title, body: item.body});
    return {...n, ...(clientTaskId ? {clientTaskId} : {}), tags, images};
  });
  return {format: 'social-publish-task-package', version: 1, ...(packageId ? {packageId} : {}), producer, tasks};
}

function mediaFromImage(label, img) {
  if (!img.digest || !img.type || !img.width || !img.height || !img.size) fail(`${label}：图片缺少摘要或尺寸，请在侧栏导入时同时选择对应图片文件`);
  return {digest: img.digest, type: img.type, width: img.width, height: img.height, size: img.size, name: img.name};
}

function validateStoredMedia(t) {
  if (t.media === undefined) return;
  const m = t.media;
  if (!isPlainObject(m) || (m.digest !== undefined && !sha256Hex.test(m.digest))) fail('任务记录的图片元数据无效');
  if (m.type !== undefined && !['image/png', 'image/jpeg'].includes(m.type)) fail('任务记录的图片类型无效');
  for (const key of ['width', 'height']) if (m[key] !== undefined && (!Number.isInteger(m[key]) || m[key] < 1 || m[key] > 20000)) fail('任务记录的图片尺寸无效');
  if (m.size !== undefined && (!Number.isInteger(m.size) || m.size < 1 || m.size > MAX_IMAGE_BYTES)) fail('任务记录图片大小无效');
}

function validateStoredMeta(t) {
  if (t.tags !== undefined && !tagList(t.tags)) fail('任务标签无效');
  if (t.clientTaskId !== undefined && (typeof t.clientTaskId !== 'string' || !t.clientTaskId.trim() || t.clientTaskId.length > 128)) fail('clientTaskId 无效');
  if (t.source !== undefined && (!isPlainObject(t.source) || typeof t.source.tool !== 'string' || t.source.tool.length > 40 || typeof t.source.version !== 'string' || t.source.version.length > 40 || (t.source.packageId !== undefined && typeof t.source.packageId !== 'string'))) fail('任务来源无效');
  if (t.note !== undefined && (typeof t.note !== 'string' || t.note.length > 500)) fail('备注无效');
  validateStoredMedia(t);
}

function sanitizeMeta(raw) {
  const meta = {};
  if (own(raw, 'clientTaskId') && raw.clientTaskId !== undefined) meta.clientTaskId = text(raw.clientTaskId, 'clientTaskId', 128);
  if (own(raw, 'tags') && raw.tags !== undefined) {
    if (!tagList(raw.tags)) fail('标签无效（最多 10 个、每个 1–40 字）');
    meta.tags = cleanTags(raw.tags);
  }
  if (own(raw, 'source') && raw.source !== undefined) {
    if (!isPlainObject(raw.source)) fail('来源信息无效');
    meta.source = {tool: text(raw.source.tool ?? 'unknown', '来源工具', 40), version: text(raw.source.version ?? '0', '来源版本', 40)};
    if (raw.source.packageId) meta.source.packageId = text(raw.source.packageId, '来源任务包 ID', 128);
  }
  return meta;
}

function resolveProfileRef(s, ref, label) {
  const needle = ref.toLowerCase();
  const matches = s.profiles.filter((p) => p.id === ref || (p.stableId && p.stableId.toLowerCase() === needle) || (typeof p.alias === 'string' && p.alias.toLowerCase() === needle) || p.nickname.toLowerCase() === needle);
  if (!matches.length) fail(`${label}：未找到匹配的小红书常用账号“${ref}”，请先在设置确认账号或修改 profile`);
  if (matches.length > 1) fail(`${label}：账号“${ref}”匹配到多个常用账号，请改用唯一别名或本地账号 ID`);
  return matches[0];
}

function addImportedCandidates(s, candidates, env, now) {
  for (const t of candidates) {
    if (duplicate(s, t)) continue;
    if (s.tasks.length >= MAX_TASKS) fail('队列最多 100 个任务');
    const task = {...t, id: env.id(), revision: 1, status: 'draft', confirmation: null, receipt: null, log: [{at: now, event: 'created'}]};
    if (t.tags && !t.tags.length) delete task.tags;
    s.tasks.push(task);
  }
  return s;
}

function importPackage(s, rawPackage, env, now) {
  const pkg = validateTaskPackage(rawPackage);
  const candidates = pkg.tasks.map((t, i) => {
    const label = `第 ${i + 1} 条任务`;
    let base;
    if (t.platform === 'xhs') {
      const p = resolveProfileRef(s, t.profile, label);
      base = {platform: 'xhs', account: p.id, accountProfileId: p.id, platformAccountId: p.stableId ?? null, title: t.title, body: t.body};
    } else {
      base = normalize({platform: t.platform, account: t.account, title: t.title, body: t.body});
    }
    const meta = {};
    if (t.clientTaskId) meta.clientTaskId = t.clientTaskId;
    if (t.tags.length) meta.tags = t.tags;
    meta.source = {tool: pkg.producer.tool, version: pkg.producer.version, ...(pkg.packageId ? {packageId: pkg.packageId} : {})};
    if (t.images.length) base.media = mediaFromImage(label, t.images[0]);
    return {...base, ...meta};
  });
  return addImportedCandidates(s, candidates, env, now);
}

// ---------------------------------------------------------------------------
// State, migration, backup
// ---------------------------------------------------------------------------

export function emptyState() {
  return {version: STATE_VERSION, tasks: [], profiles: [], archives: [], testPaused: false, proposals: [], retirements: []};
}

function validateProposal(p) {
  if (!isPlainObject(p) || typeof p.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(p.id) || typeof p.createdAt !== 'string') fail('待确认任务包记录无效');
  const pkg = validateTaskPackage(p.package);
  if (pkg.tasks.some((t) => t.images.length)) fail('待确认任务包不能包含图片');
}

export function migrateState(raw) {
  const s = structuredClone(raw);
  if (!s || ![1, 3, 4].includes(s.version) || !Array.isArray(s.tasks) || s.tasks.length > MAX_TASKS) fail('本地数据格式无效');
  if (s.version === 1) { s.version = STATE_VERSION; s.profiles = []; s.archives = []; s.testPaused = false; s.proposals = []; }
  else if (s.version === 3) { s.version = STATE_VERSION; s.proposals = []; }
  if (!Array.isArray(s.profiles) || !Array.isArray(s.archives) || s.archives.length > MAX_ARCHIVES) fail('本地数据格式无效');
  if (!Array.isArray(s.proposals) || s.proposals.length > MAX_PROPOSALS) fail('待确认任务包记录无效');
  for (const p of s.proposals) validateProposal(p);
  s.retirements ??= [];
  if (!Array.isArray(s.retirements) || s.retirements.length > 4 || new Set(s.retirements.map(r => r.taskId)).size !== s.retirements.length) fail('退役审计无效');
  for (const r of s.retirements) {
    if (!Object.hasOwn(HISTORY_TEST_RECORDS, r.taskId) || r.record?.id !== r.taskId || r.record?.title !== HISTORY_TEST_RECORDS[r.taskId] || r.kind !== 'user-requested-abandonment' || r.remoteStatus !== 'remote_status_unknown') fail('退役审计无效');
    normalize(r.record);
    validateRetirementAuthorization(r.authorization);
    if (!r.backup?.verified || !sha256Hex.test(r.backup.digest ?? '') || typeof r.backup.id !== 'string' || typeof r.at !== 'string' || !Number.isInteger(r.record.revision) || r.record.revision < 1 || !Array.isArray(r.record.log) || !['handed_off','submission_unknown'].includes(r.record.status) || r.record.receipt || r.record.restoreConflict) fail('退役审计证据不完整');
  }
  for (const t of [...s.tasks, ...s.archives]) {
    normalize(t);
    if (typeof t.id !== 'string' || !Number.isInteger(t.revision) || t.revision < 1 || !STATES.includes(t.status) || !Array.isArray(t.log)) fail('任务记录无效');
    if (t.receipt && ['draft', 'ready'].includes(t.status)) fail('回执不能恢复成草稿');
    if (t.xhs?.attempt && ['draft', 'ready'].includes(t.status)) fail('存在执行记录不能恢复成草稿');
    validateStoredMeta(t);
  }
  if ([...s.tasks, ...s.archives].some(t => s.retirements.some(r => r.taskId === t.id))) fail('退役任务不能同时存在于可操作记录');
  if (new Set([...s.tasks, ...s.archives].map((t) => t.id)).size !== s.tasks.length + s.archives.length) fail('任务 ID 重复');
  for (const p of s.profiles) if (typeof p.id !== 'string' || p.platform !== 'xhs' || typeof p.nickname !== 'string' || !['user_attested_personal_binding', 'visible_platform_stable_id'].includes(p.evidence)) fail('账号配置无效');
  return s;
}

export function exportBackup(state) {
  return {format: 'social-publish-backup', version: 1, state: structuredClone(state)};
}

export function restoreBackup(current, backup) {
  if (backup?.format !== 'social-publish-backup' || backup.version !== 1 || ![1, 3, 4].includes(backup.state?.version)) fail('备份格式或版本不支持');
  const incoming = migrateState(backup.state), s = migrateState(current);
  for (const r of incoming.retirements) {
    const existing = s.retirements.find(x => x.taskId === r.taskId);
    if (existing && !equal(existing, r)) fail('退役审计冲突；保留原始备份并人工审计');
    const localRecord = [...s.tasks, ...s.archives].find(t => t.id === r.taskId);
    if (localRecord && !equal(localRecord, r.record)) fail('退役审计与当前记录冲突；不能丢失任何执行证据');
    if (!existing) s.retirements.push(structuredClone(r));
  }
  const retiredIds = new Set(s.retirements.map(r => r.taskId));
  s.tasks = s.tasks.filter(t => !retiredIds.has(t.id));
  s.archives = s.archives.filter(t => !retiredIds.has(t.id));
  const findExisting = (id) => s.tasks.find((x) => x.id === id) ?? s.archives.find((x) => x.id === id);
  const removeExisting = (id) => {
    s.tasks = s.tasks.filter((x) => x.id !== id);
    s.archives = s.archives.filter((x) => x.id !== id);
  };
  // Preserve both safety histories. An ambiguous same-ID merge is quarantined, never made sendable.
  const entries = [
    ...incoming.tasks.map((t) => ({t, archived: false})),
    ...incoming.archives.map((t) => ({t, archived: true})),
  ];
  for (const {t, archived} of entries) {
    if (s.retirements.some(r => r.taskId === t.id)) {
      const retired = s.retirements.find(r => r.taskId === t.id);
      if (!equal(retired.record, t)) fail('退役任务与恢复记录冲突；不能覆盖审计或恢复发送');
      continue;
    }
    const existing = findExisting(t.id);
    const existingArchived = existing ? s.archives.includes(existing) : false;
    if (!existing) {
      if (duplicate(s, t)) fail('恢复记录与现有或退役稿件重复');
      if (archived) {
        if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
        s.archives.push(t);
      } else {
        if (s.tasks.length >= MAX_TASKS) fail('任务队列已满，请先归档或导出备份');
        assertUnique(s, t);
        s.tasks.push(t);
      }
      continue;
    }
    if (equal(existing, t)) {
      // A backup saying "archived" may move an already completed/unknown local copy into audit-only storage,
      // but never flips a finished history back into an active or sendable task.
      if (archived && !existingArchived && !['draft', 'ready'].includes(existing.status)) {
        removeExisting(t.id);
        if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
        s.archives.push(existing);
      }
      continue;
    }
    if ([existing, t].every((x) => ['draft', 'ready'].includes(x.status) && !x.receipt && !x.xhs?.attempt && !x.restoreConflict)) continue;
    const records = [existing, t].flatMap((x) => x.restoreConflict?.records ?? [x]).map((x) => { const r = structuredClone(x); delete r.restoreConflict; delete r.conflictResolution; return r; });
    const unique = [...new Map(records.map((x) => [JSON.stringify(x), x])).values()];
    const receiptRecord = unique.find((x) => x.receipt), attemptRecord = unique.find((x) => x.xhs?.attempt);
    const merged = {...existing, status: 'submission_unknown', confirmation: null, restoreConflict: {records: unique}, log: [...new Map(unique.flatMap((x) => x.log).map((x) => [JSON.stringify(x), x])).values()]};
    delete merged.conflictResolution;
    if (receiptRecord) merged.receipt = structuredClone(receiptRecord.receipt);
    if (attemptRecord) merged.xhs = {...merged.xhs, ...structuredClone(attemptRecord.xhs)};
    removeExisting(t.id);
    if (archived || existingArchived) {
      delete merged.archivedAt;
      merged.archivedAt = t.archivedAt ?? existing.archivedAt ?? null;
      if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
      s.archives.push(merged);
    } else {
      delete merged.archivedAt;
      s.tasks.push(merged);
    }
  }
  for (const p of incoming.profiles) if (!s.profiles.some((x) => x.id === p.id)) s.profiles.push({...p, sessionId: null});
  s.testPaused = s.testPaused || incoming.testPaused;
  for (const t of s.tasks) if (['draft', 'ready'].includes(t.status)) assertUnique(s, t);
  return migrateState(s);
}

// Read-only preview of a backup restore. Counts only; never mutates current state.
export function previewRestore(current, backup) {
  if (backup?.format !== 'social-publish-backup' || backup.version !== 1 || ![1, 3, 4].includes(backup.state?.version)) fail('备份格式或版本不支持');
  const incoming = migrateState(backup.state), s = migrateState(current);
  const counts = {newTasks: 0, newArchives: 0, unchanged: 0, keptLocalDrafts: 0, conflicts: 0, movedToArchive: 0, newProfiles: 0};
  const conflicts = [];
  const findExisting = (id) => s.tasks.find((x) => x.id === id) ?? s.archives.find((x) => x.id === id);
  const entries = [...incoming.tasks.map((t) => ({t, archived: false})), ...incoming.archives.map((t) => ({t, archived: true}))];
  let activeConflicts = 0, archivedConflicts = 0;
  for (const {t, archived} of entries) {
    if (s.retirements.some(r => r.taskId === t.id)) {
      const retired = s.retirements.find(r => r.taskId === t.id);
      if (!equal(retired.record, t)) fail('退役任务与恢复记录冲突；不能覆盖审计或恢复发送');
      continue;
    }
    const existing = findExisting(t.id);
    if (!existing) {
      if (archived) counts.newArchives++; else counts.newTasks++;
      continue;
    }
    const existingArchived = s.archives.includes(existing);
    if (equal(existing, t)) {
      counts.unchanged++;
      if (archived && !existingArchived && !['draft', 'ready'].includes(existing.status)) counts.movedToArchive++;
      continue;
    }
    if ([existing, t].every((x) => ['draft', 'ready'].includes(x.status) && !x.receipt && !x.xhs?.attempt && !x.restoreConflict)) {
      counts.keptLocalDrafts++;
      continue;
    }
    counts.conflicts++;
    if (archived || existingArchived) archivedConflicts++; else activeConflicts++;
    conflicts.push({id: t.id, platform: t.platform, existingStatus: existing.status, incomingStatus: t.status, existingArchived, incomingArchived: archived});
  }
  for (const p of incoming.profiles) if (!s.profiles.some((x) => x.id === p.id)) counts.newProfiles++;
  const tasksAfter = s.tasks.length + counts.newTasks + activeConflicts;
  const archivesAfter = s.archives.length + counts.newArchives + archivedConflicts;
  const warnings = [];
  if (tasksAfter > MAX_TASKS) warnings.push({code: 'TASK_CAPACITY', message: `恢复后待办约 ${tasksAfter} 条，超过上限 ${MAX_TASKS}；确认将被拒绝`});
  if (archivesAfter > MAX_ARCHIVES) warnings.push({code: 'ARCHIVE_CAPACITY', message: `恢复后归档约 ${archivesAfter} 条，超过上限 ${MAX_ARCHIVES}；确认将被拒绝`});
  if (counts.conflicts) warnings.push({code: 'RESTORE_CONFLICT', message: `有 ${counts.conflicts} 条冲突将被隔离为未知并保留双方证据，需要之后并排审计`});
  return {format: 'social-publish-restore-preview', version: 1, backupVersion: backup.state.version, counts, conflicts, capacity: {tasksAfter, archivesAfter}, warnings};
}

// Archive / published-record summary exports (no full body or logs).
function archiveRow(t, archived) {
  const obs = t.xhs?.platformObservation;
  return {
    id: t.id,
    ref: t.clientTaskId ?? null,
    platform: t.platform,
    platformLabel: PLATFORM_RULES[t.platform]?.label ?? t.platform,
    account: t.account,
    title: t.title,
    status: t.status,
    archived: !!archived,
    archivedAt: t.archivedAt ?? null,
    recordedAt: t.receipt?.recordedAt ?? null,
    receiptUrl: t.receipt?.url ?? null,
    receiptVerification: t.receipt?.verification ?? null,
    conflictChoice: t.conflictResolution?.choice ?? null,
    conflictRecordCount: (t.conflictResolution?.records ?? t.restoreConflict?.records ?? []).length,
    restoreConflict: !!t.restoreConflict,
    executionStage: t.xhs?.attempt?.stage ?? 'not_started',
    executionResult: t.xhs?.attempt?.result ?? null,
    evidence: {...evidenceOf(t), platformStatus: obs?.note?.status ?? null},
    tags: t.tags ?? [],
    note: t.note ?? null,
  };
}

export function archiveSummaryRows(state) {
  const s = migrateState(state);
  return [
    ...s.tasks.filter((t) => t.status === 'published_recorded').map((t) => archiveRow(t, false)),
    ...s.archives.map((t) => archiveRow(t, true)),
  ].sort((a, b) => String(b.archivedAt ?? b.recordedAt ?? '').localeCompare(String(a.archivedAt ?? a.recordedAt ?? '')));
}

export function exportArchiveSummary(state) {
  const s = migrateState(state), rows = archiveSummaryRows(s);
  return {format: 'social-publish-archive-summary', version: 1, generatedAt: new Date().toISOString(), adapterVersion: ADAPTER_VERSION, count: rows.length, rows};
}

const csvCell = (value) => {
  let v = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(v)) v = `'${v}`; // neutralize spreadsheet formula injection
  return `"${v.replace(/"/g, '""')}"`;
};

export function archiveSummaryCsv(state) {
  const rows = archiveSummaryRows(state);
  const columns = ['id', 'ref', 'platform', 'platformLabel', 'account', 'title', 'status', 'archived', 'archivedAt', 'recordedAt', 'receiptUrl', 'receiptVerification', 'conflictChoice', 'conflictRecordCount', 'restoreConflict', 'executionStage', 'executionResult', 'formReadback', 'platformStatus', 'fullTextCheck', 'publicVisible', 'tags', 'note'];
  const line = (row) => columns.map((c) => {
    const v = row[c];
    if (Array.isArray(v)) return csvCell(v.join('、'));
    if (v && typeof v === 'object') return csvCell(JSON.stringify(v));
    return csvCell(v);
  }).join(',');
  return `\uFEFF${[line(Object.fromEntries(columns.map((c) => [c, c]))), ...rows.map(line)].join('\r\n')}\r\n`;
}

// Standalone conflict audit bundle: preserves both sides' original records and timelines.
export function exportConflictAudit(state) {
  const s = migrateState(state);
  const items = [...s.tasks.map((t) => ({t, archived: false})), ...s.archives.map((t) => ({t, archived: true}))]
    .filter(({t}) => t.restoreConflict || t.conflictResolution)
    .map(({t, archived}) => ({
      id: t.id,
      ref: t.clientTaskId ?? null,
      platform: t.platform,
      account: t.account,
      title: t.title,
      status: t.status,
      revision: t.revision,
      archived,
      archivedAt: t.archivedAt ?? null,
      receipt: t.receipt ? {url: t.receipt.url, verification: t.receipt.verification, recordedAt: t.receipt.recordedAt} : null,
      execution: {stage: t.xhs?.attempt?.stage ?? 'not_started', result: t.xhs?.attempt?.result ?? null, attemptId: t.xhs?.attempt?.id ?? null, startedAt: t.xhs?.attempt?.startedAt ?? null},
      restoreConflict: t.restoreConflict ? {records: t.restoreConflict.records} : null,
      conflictResolution: t.conflictResolution ?? null,
      log: t.log ?? [],
    }));
  return {format: 'social-publish-conflict-audit', version: 1, generatedAt: new Date().toISOString(), adapterVersion: ADAPTER_VERSION, count: items.length, items};
}

export function diagnostic(s) {
  return {
    version: APP_VERSION,
    schema: s.version,
    tasks: s.tasks.length,
    archived: s.archives.length,
    pendingProposals: s.proposals?.length ?? 0,
    stages: s.tasks.map((t) => ({status: t.status, stage: t.xhs?.attempt?.stage ?? 'not_started', code: t.lastError?.code ?? null})),
    adapter: 'experimental_fixture_only',
    adapterVersion: ADAPTER_VERSION,
    errorCodes: Object.keys(ERROR_CODES),
    capabilities: {autoSubmit: false, platformApi: false, network: false},
  };
}

// ---------------------------------------------------------------------------
// Result summary / export for agents
// ---------------------------------------------------------------------------

function evidenceOf(t) {
  const obs = t.xhs?.platformObservation;
  return {
    formReadback: !!t.xhs?.formObservation,
    platformStatus: obs?.note?.status ?? null,
    fullTextCheck: 'not_checked',
    publicVisible: 'not_checked',
  };
}

function resultTask(t, archived) {
  const obs = t.xhs?.platformObservation;
  return {
    id: t.id,
    clientTaskId: t.clientTaskId ?? null,
    platform: t.platform,
    status: t.status,
    archived: !!archived,
    revision: t.revision,
    tags: t.tags ?? [],
    createdAt: t.log?.[0]?.at ?? null,
    archivedAt: t.archivedAt ?? null,
    execution: {stage: t.xhs?.attempt?.stage ?? 'not_started', result: t.xhs?.attempt?.result ?? null},
    platformObservation: obs?.note ? {noteId: obs.note.id, status: obs.note.status} : null,
    receipt: t.receipt ? {url: t.receipt.url, verification: t.receipt.verification, recordedAt: t.receipt.recordedAt} : null,
    evidence: evidenceOf(t),
    restoreConflict: !!t.restoreConflict,
    note: t.note ?? null,
  };
}

function resultCounts(s) {
  const byStatus = Object.fromEntries(STATES.map((st) => [st, 0]));
  for (const t of [...s.tasks, ...s.archives]) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  return {tasks: s.tasks.length, archived: s.archives.length, pendingProposals: s.proposals.length, byStatus};
}

export function exportResultPackage(state, {redacted = true} = {}) {
  const s = migrateState(state);
  const rows = [...s.tasks.map((t) => resultTask(t, false)), ...s.archives.map((t) => resultTask(t, true))];
  for (const row of rows) {
    const source = [...s.tasks, ...s.archives].find((t) => t.id === row.id);
    if (redacted) {
      delete row.receipt?.url;
      delete row.id;
      delete row.note;
      delete row.platformObservation?.noteId;
    } else {
      row.account = source.account;
      row.title = source.title;
      row.body = source.body;
      if (row.receipt && source.receipt?.url) row.receipt.url = source.receipt.url;
    }
  }
  return {
    format: 'social-publish-result-export',
    version: 1,
    generatedAt: new Date().toISOString(),
    redacted: !!redacted,
    adapterVersion: ADAPTER_VERSION,
    capabilities: {autoSubmit: false, platformApi: false, network: false},
    counts: resultCounts(s),
    pendingProposals: s.proposals.map((p) => ({id: p.id, createdAt: p.createdAt, producer: p.package.producer, taskCount: p.package.tasks.length})),
    tasks: rows,
  };
}

// Compact, always-redacted summary used by the native bridge (no titles/bodies/accounts/URLs).
export function agentSummary(state) {
  const s = migrateState(state);
  const row = (t, archived) => ({
    ref: t.clientTaskId ?? null,
    platform: t.platform,
    status: t.status,
    archived: !!archived,
    revision: t.revision,
    stage: t.xhs?.attempt?.stage ?? 'not_started',
    result: t.xhs?.attempt?.result ?? null,
    hasReceipt: !!t.receipt,
    hasPlatformStatus: !!t.xhs?.platformObservation?.note,
    restoreConflict: !!t.restoreConflict,
    evidence: {formReadback: !!t.xhs?.formObservation, fullTextCheck: 'not_checked', publicVisible: 'not_checked'},
    lastErrorCode: t.lastError?.code ?? null,
    tags: t.tags ?? [],
  });
  return {
    version: APP_VERSION,
    schema: s.version,
    adapterVersion: ADAPTER_VERSION,
    counts: resultCounts(s),
    capabilities: {autoSubmit: false, platformApi: false, network: false},
    tasks: [...s.tasks.map((t) => row(t, false)), ...s.archives.map((t) => row(t, true))],
    pendingProposals: s.proposals.map((p) => ({id: p.id, createdAt: p.createdAt, producer: p.package.producer, taskCount: p.package.tasks.length})),
  };
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function validateMediaBaseline(t, b) {
  const x = t.xhs;
  if (!b || typeof b !== 'object' || Array.isArray(b) || b.v !== 1) fail('上传媒体基线无效');
  if (b.url !== x.url || !b.identity || b.identity.nickname !== x.identity.nickname || (b.identity.stableId ?? null) !== (x.identity.stableId ?? null)) fail('上传媒体基线目标不符');
  const f = b.file;
  if (!f || typeof f.name !== 'string' || !f.name || f.name.length > 255 || !['image/png', 'image/jpeg'].includes(f.type) || !Number.isInteger(f.size) || f.size < 1 || f.size > 5 * 1024 * 1024 || !Number.isFinite(f.lastModified)) fail('上传媒体基线文件信息无效');
  if (!Number.isInteger(b.width) || !Number.isInteger(b.height) || b.width < 1 || b.height < 1 || b.width > 20000 || b.height > 20000) fail('上传媒体基线尺寸无效');
  if (b.mode === 'pixel') { if (typeof b.fingerprint !== 'string' || !/^[a-f0-9]{16}$/.test(b.fingerprint)) fail('上传媒体基线指纹无效'); }
  else if (b.mode === 'structural') { if (typeof b.src !== 'string' || !b.src || b.src.length > 4096) fail('上传媒体基线来源无效'); }
  else fail('上传媒体基线模式无效');
}

function resolveConflict(s, t, cmd, now, log) {
  const validChoices = ['draft', 'published', 'archive'];
  if (!validChoices.includes(cmd.choice) || cmd.acknowledged !== true) fail('请明确核对后选择冲突处理方式');
  if (cmd.account !== t.account) fail('冲突处理账号必须与任务账号完全一致');
  const records = structuredClone(t.restoreConflict.records ?? []);
  const resolution = {at: now, choice: cmd.choice, records};
  if (cmd.choice === 'draft') {
    if (cmd.notPublished !== true || cmd.statement !== CONFLICT_STATEMENT) fail('恢复草稿需确认目标账号未发布且账号一致');
    const note = text(cmd.note, '处理依据（至少 10 字）', 500);
    if (note.length < 10) fail('请提供至少 10 字的核查依据');
    assertUnique(s, t);
    delete t.restoreConflict;
    delete t.xhs;
    delete t.receipt;
    t.confirmation = null;
    t.revision++;
    t.status = 'draft';
    t.conflictResolution = {...resolution, note};
    log(`restore_conflict_resolved_draft: ${note}`);
    return s;
  }
  if (cmd.choice === 'published') {
    if (cmd.statement !== CONFLICT_RECEIPT_STATEMENT) fail('需确认已人工核对远端账号与完整正文');
    const url = validateReceipt(t, cmd.url, cmd.account);
    delete t.restoreConflict;
    t.receipt = {url, account: cmd.account, recordedAt: now, verification: 'user_recorded_not_remotely_verified'};
    t.status = 'published_recorded';
    t.conflictResolution = resolution;
    if (t.testMode) s.testPaused = true;
    log('restore_conflict_resolved_published_user_recorded');
    return s;
  }
  if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
  const archived = {...structuredClone(t), archivedAt: now, conflictResolution: resolution};
  if (Array.isArray(archived.log) && archived.log.length < 500) archived.log.push({at: now, event: 'restore_conflict_archived_audit_only'});
  s.archives.push(archived);
  s.tasks = s.tasks.filter((x) => x.id !== t.id);
  return s;
}

export function reduce(state, cmd, env = {id: () => crypto.randomUUID(), now: () => new Date().toISOString()}) {
  if (!cmd || typeof cmd !== 'object') fail('命令无效');
  const s = migrateState(state);
  const now = env.now();
  if (cmd.type === 'restore') return restoreBackup(s, cmd.backup);
  if (cmd.type === 'history_retire') return retireHistory(s, cmd, now, equal);

  if (cmd.type === 'profile_save') {
    const i = cmd.identity;
    if (cmd.attested !== true || !i || typeof i.nickname !== 'string' || !i.nickname.trim() || i.nickname.length > 80 || typeof cmd.sessionId !== 'string') fail('请本人明确确认当前账号');
    if (cmd.strict === true && !i.stableId) fail('严格模式需要页面可见稳定 ID，不会自动降级');
    const existing = cmd.profileId ? s.profiles.find((p) => p.id === cmd.profileId) : null;
    if (cmd.profileId && !existing) fail('账号配置不存在');
    const profile = {id: existing?.id ?? env.id(), revision: (existing?.revision ?? 0) + 1, platform: 'xhs', alias: typeof cmd.alias === 'string' ? cmd.alias.slice(0, 80) : i.nickname, nickname: i.nickname, stableId: i.stableId ?? null, evidence: i.stableId ? 'visible_platform_stable_id' : 'user_attested_personal_binding', confirmedAt: now, lastCheckedAt: now, sessionId: cmd.sessionId};
    if (existing) Object.assign(existing, profile); else s.profiles.push(profile);
    for (const t of s.tasks) if (t.accountProfileId === profile.id && ['draft', 'ready'].includes(t.status) && !t.xhs?.attempt) {
      t.platformAccountId = profile.stableId;
      t.revision++;
      t.confirmation = null;
      delete t.xhs;
      t.status = 'draft';
      t.log.push({at: now, event: 'profile_changed_confirmation_invalidated'});
    }
    return s;
  }

  if (cmd.type === 'profile_move') {
    const i = s.profiles.findIndex((p) => p.id === cmd.id);
    if (i < 0) fail('账号配置不存在');
    if (![1, -1].includes(cmd.direction)) fail('排序方向无效');
    const to = i + cmd.direction;
    if (to < 0 || to >= s.profiles.length) return s;
    [s.profiles[i], s.profiles[to]] = [s.profiles[to], s.profiles[i]];
    return s;
  }

  if (cmd.type === 'profile_delete') {
    const i = s.profiles.findIndex((p) => p.id === cmd.id);
    if (i < 0) fail('账号配置不存在');
    const used = [...s.tasks, ...s.archives].some((t) => t.accountProfileId === cmd.id);
    if (used) fail('该账号仍被任务或归档引用，不能删除；仅未使用的账号配置可删除，历史记录不受影响');
    s.profiles.splice(i, 1);
    return s;
  }

  if (cmd.type === 'test_resume') {
    if (!s.testPaused || cmd.reviewed !== true || s.tasks.some((t) => t.testMode && !t.testReviewed && ['draft', 'ready'].includes(t.status))) fail('请先查看当前测试结果并明确确认人工处理；未知锁不会解除');
    for (const t of s.tasks) if (t.testMode) t.testReviewed = true;
    s.testPaused = false;
    return s;
  }

  if (cmd.type === 'archive') {
    const t = s.tasks.find((t) => t.id === cmd.id);
    if (!t || t.status !== 'published_recorded') fail('仅有完成记录的任务可归档；未知任务须先对账');
    if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
    s.archives.push({...t, archivedAt: now});
    s.tasks = s.tasks.filter((x) => x.id !== t.id);
    return s;
  }

  if (cmd.type === 'import') {
    if (!Array.isArray(cmd.tasks) || !cmd.tasks.length || cmd.tasks.length > MAX_TASKS) fail('每次导入 1–100 个任务');
    const candidates = cmd.tasks.map((raw) => {
      const t = normalize(raw);
      if (raw.accountProfileId) {
        if (!s.profiles.some((p) => p.id === raw.accountProfileId && p.id === t.account && p.platform === t.platform)) fail('账号配置不符');
        t.accountProfileId = raw.accountProfileId;
        t.platformAccountId = s.profiles.find((p) => p.id === raw.accountProfileId).stableId;
      }
      if (raw.testMode === true) t.testMode = true;
      return {...t, ...sanitizeMeta(raw)};
    });
    if (candidates.some((t) => t.testMode) && (s.testPaused || candidates.length !== 1 || s.tasks.some((t) => t.testMode && !t.testReviewed && t.status !== 'published_recorded'))) fail('测试模式仅允许单平台单任务；完成后暂停');
    return addImportedCandidates(s, candidates, env, now);
  }

  if (cmd.type === 'agent_import') {
    // Internal native-controller command, deliberately absent from panel allowlist.
    const a = cmd.authorization;
    if (!a || a.intent !== 'fill_only' || a.scope !== 'single_xhs_draft' || a.source !== 'authenticated_local_caller_delegation' || typeof a.id !== 'string' || typeof a.userInstruction !== 'string') fail('缺少单篇委托授权');
    const pkg = validateTaskPackage(cmd.package);
    if (pkg.tasks.length !== 1 || pkg.tasks[0].platform !== 'xhs' || pkg.tasks[0].images.length !== 1) fail('仅单篇小红书单图');
    const p = resolveProfileRef(s, pkg.tasks[0].profile, '委托账号');
    if (p.sessionId !== cmd.sessionId || !['visible_platform_stable_id', 'user_attested_personal_binding'].includes(p.evidence)) fail('须由本人先确认当前会话账号');
    const ids = new Set(s.tasks.map(t => t.id));
    const next = importPackage(s, pkg, env, now);
    const added = next.tasks.filter(t => !ids.has(t.id));
    if (added.length !== 1) fail('重复内容未导入');
    const t = added[0];
    assertWriteAllowed(next, t);
    if (locked(next, t)) fail('该账号已有交接中或未知任务；禁止导入替身稿');
    if (preflight(t).length) fail('文案预检失败');
    t.agentAuthorization = structuredClone(a);
    t.log.push({at: now, event: 'agent_delegated_fill_only_authorized', authorizationId: a.id, source: a.source});
    return next;
  }
  if (cmd.type === 'import_package') return importPackage(s, cmd.package, env, now);

  if (cmd.type === 'proposal_add') {
    if (typeof cmd.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(cmd.id)) fail('提案 ID 无效');
    const pkg = validateTaskPackage(cmd.package);
    if (pkg.tasks.some((t) => t.images.length)) fail('含图片的任务包请在插件侧栏导入并同时选择图片文件');
    const key = JSON.stringify(canonical(pkg.tasks));
    if (s.proposals.some((p) => JSON.stringify(canonical(p.package.tasks)) === key)) return s;
    if (s.proposals.length >= MAX_PROPOSALS) fail('待确认任务包已达上限，请先在侧栏处理');
    s.proposals.push({id: cmd.id, createdAt: now, package: pkg});
    return s;
  }

  if (cmd.type === 'proposal_accept') {
    const proposal = s.proposals.find((p) => p.id === cmd.id);
    if (!proposal) fail('待确认任务包不存在');
    const next = importPackage(s, proposal.package, env, now);
    next.proposals = next.proposals.filter((p) => p.id !== cmd.id);
    return migrateState(next);
  }

  if (cmd.type === 'proposal_discard') {
    if (!s.proposals.some((p) => p.id === cmd.id)) fail('待确认任务包不存在');
    s.proposals = s.proposals.filter((p) => p.id !== cmd.id);
    return s;
  }

  if (cmd.type === 'annotate') {
    const target = s.tasks.find((x) => x.id === cmd.id) ?? s.archives.find((x) => x.id === cmd.id);
    if (!target) fail('任务不存在');
    if (own(cmd, 'note')) {
      if (typeof cmd.note !== 'string' || cmd.note.length > 500) fail('备注无效或过长');
      if (cmd.note.trim()) target.note = cmd.note.trim(); else delete target.note;
    }
    if (own(cmd, 'tags')) {
      if (!Array.isArray(cmd.tags) || cmd.tags.length > 8 || !cmd.tags.every((x) => typeof x === 'string' && x.trim() && x.trim().length <= 30)) fail('标签无效（最多 8 个、每个 1–30 字）');
      const tags = cleanTags(cmd.tags);
      if (tags.length) target.tags = tags; else delete target.tags;
    }
    if (Array.isArray(target.log) && target.log.length < 500) target.log.push({at: now, event: 'annotated'});
    return s;
  }

  const t = s.tasks.find((t) => t.id === cmd.id);
  if (!t) fail('任务不存在');
  const log = (event) => { if (t.log.length >= 500) fail('日志已达上限，请保留当前队列并停止操作'); t.log.push({at: now, event}); };

  switch (cmd.type) {
    case 'media':
      if (!['draft', 'ready'].includes(t.status) || t.xhs?.attempt || t.revision !== cmd.revision || !sha256Hex.test(cmd.digest)) fail('图片版本状态无效');
      if (t.media?.digest !== cmd.digest) {
        t.media = {digest: cmd.digest, width: cmd.width, height: cmd.height, type: cmd.mime};
        t.revision++;
        t.confirmation = null;
        delete t.xhs;
        t.status = 'draft';
        log('media_changed_confirmation_invalidated');
      }
      break;
    case 'xhs_stage':
      if (!t.xhs?.attempt || t.xhs.attempt.result !== 'unknown' || t.revision !== cmd.revision || !['writing_text', 'readback'].includes(cmd.stage)) fail('执行阶段无效');
      if (cmd.baseline !== undefined) {
        if (cmd.stage !== 'writing_text') fail('仅文案阶段可持久化上传媒体基线');
        if (t.xhs.attempt.mediaBaseline) fail('上传媒体基线已持久化，禁止覆盖');
        validateMediaBaseline(t, cmd.baseline);
        t.xhs.attempt.mediaBaseline = structuredClone(cmd.baseline);
      }
      t.xhs.attempt.stage = cmd.stage;
      break;
    case 'xhs_bind':
      validateBinding(t, cmd);
      if (t.xhs?.attempt) fail('已有填表尝试，禁止重新绑定或重试，请先对账');
      t.xhs = {tabId: cmd.tabId, url: cmd.url, revision: t.revision, identity: {nickname: cmd.identity.nickname, stableId: cmd.identity.stableId}, bindingMode: cmd.bindingMode ?? 'strict_stable_id', identityEvidence: cmd.identityEvidence ?? 'visible_platform_stable_id', personalAttested: cmd.personalAttested === true, localAccountId: cmd.localAccountId ?? null};
      log(cmd.bindingMode === 'personal_manual' ? 'xhs_user_attested_personal_binding_not_platform_id' : 'xhs_visible_identity_bound');
      break;
    case 'xhs_begin':
      assertWriteAllowed(s, t);
      validateBinding(t, cmd);
      if (!t.xhs || t.xhs.tabId !== cmd.tabId || t.xhs.url !== cmd.url || t.xhs.revision !== t.revision || JSON.stringify(t.xhs.identity) !== JSON.stringify(cmd.identity) || (cmd.bindingMode ?? 'strict_stable_id') !== t.xhs.bindingMode || (t.xhs.bindingMode === 'personal_manual' && (cmd.personalAttested !== t.xhs.personalAttested || cmd.identityEvidence !== t.xhs.identityEvidence || cmd.localAccountId !== t.xhs.localAccountId)) || t.xhs.attempt) fail('绑定不符或已有尝试；禁止重试');
      if (locked(s, t)) fail('该账号已有交接中/未知任务锁');
      if (t.accountProfileId) {
        verifyPreview(s, t, cmd.preview);
        if (!equal(cmd.preview, t.confirmation?.preview) || cmd.preview.tabId !== cmd.tabId || cmd.preview.url !== cmd.url || cmd.preview.imageDigest !== cmd.imageDigest) fail('预览授权不符，请重新预览');
      }
      if (!sha256Hex.test(cmd.imageDigest)) fail('缺少图片摘要');
      t.xhs.attempt = {id: env.id(), revision: t.revision, imageDigest: cmd.imageDigest, result: 'unknown', stage: 'uploading', sideEffectsPossible: true, startedAt: now};
      t.status = 'handed_off';
      log('xhs_fill_attempt_durable_no_submit');
      break;
    case 'xhs_result':
      if (!t.xhs?.attempt || t.xhs.revision !== cmd.revision || t.xhs.attempt.result !== 'unknown' || t.status !== 'handed_off') fail('填表结果状态无效');
      if (cmd.success !== true && cmd.definitelyNotWritten === true) {
        t.xhs.lastSafeFailure = {at: now, stage: 'prewrite', executionId: t.xhs.attempt.id};
        delete t.xhs.attempt;
        t.status = 'ready';
        log('xhs_definitely_no_side_effect_recheck_allowed');
        break;
      }
      t.xhs.attempt.result = cmd.success === true ? 'form_readback' : 'unknown';
      t.xhs.attempt.stage = cmd.success === true ? 'form_readback' : 'result_unknown';
      t.executionStatus = cmd.success === true ? 'filled' : 'unknown';
      if (t.testMode) s.testPaused = true;
      if (cmd.success === true) t.xhs.formObservation = cmd.observation;
      else t.status = 'submission_unknown';
      log(cmd.success === true ? 'xhs_full_form_readback_not_submitted' : 'xhs_fill_unknown_do_not_retry');
      break;
    case 'xhs_observation':
      if (t.platform !== 'xhs' || !t.xhs || t.revision !== cmd.revision || !['handed_off', 'submission_unknown', 'published_recorded'].includes(t.status)) fail('不可记录观察');
      t.xhs.platformObservation = cmd.observation;
      log('xhs_platform_dom_observation_separate_from_user_receipt');
      break;
    case 'edit': {
      if (active(t) || t.status === 'published_recorded') fail('交接中、未知状态或已记录任务不可改稿');
      const next = normalize(cmd.task);
      assertUnique(s, {...next, id: t.id});
      if (signature(t) !== signature(next)) {
        Object.assign(t, next);
        if (cmd.task.accountProfileId) {
          const p = s.profiles.find((p) => p.id === cmd.task.accountProfileId && p.id === next.account);
          if (!p) fail('账号配置不符');
          t.accountProfileId = p.id;
          t.platformAccountId = p.stableId;
        } else {
          delete t.accountProfileId;
          delete t.platformAccountId;
        }
        t.revision++;
        t.confirmation = null;
        delete t.xhs;
        t.status = 'draft';
        log('edited_confirmation_invalidated');
      }
      break;
    }
    case 'confirm':
      assertUnique(s, t);
      if (!['draft', 'ready'].includes(t.status)) fail('该状态不可确认');
      if (cmd.account !== t.account || cmd.platform !== t.platform || cmd.revision !== t.revision || cmd.reviewed !== true) fail('请确认平台、账号和当前稿件版本');
      if (preflight(t).length) fail(preflight(t).join('；'));
      if (cmd.preview) verifyPreview(s, t, cmd.preview);
      t.confirmation = {platform: t.platform, account: t.account, revision: t.revision, ...(cmd.preview ? {preview: structuredClone(cmd.preview)} : {}), ...(cmd.agentAuthorizationId && t.agentAuthorization?.id === cmd.agentAuthorizationId ? {source: 'authenticated_local_caller_delegation', authorizationId: cmd.agentAuthorizationId} : {})};
      t.status = 'ready';
      log('revision_confirmed');
      break;
    case 'handoff':
      assertWriteAllowed(s, t);
      if (cmd.platform !== t.platform || cmd.account !== t.account || cmd.revision !== t.revision) fail('交接版本或账号已变化，请刷新后重试');
      if (t.status !== 'ready' || t.confirmation?.revision !== t.revision || t.confirmation?.account !== t.account || t.confirmation?.platform !== t.platform) fail('当前稿件尚未确认，或状态不允许再次交接');
      if (locked(s, t)) fail('该平台账号已有交接中/未知任务锁，请先对账');
      t.status = 'handed_off';
      log('manual_handoff');
      break;
    case 'unknown':
      if (t.status !== 'handed_off') fail('仅交接中的任务可标记未知');
      t.status = 'submission_unknown';
      if (t.testMode) s.testPaused = true;
      log('submission_unknown');
      break;
    case 'reconcile':
      if (!active(t)) fail('仅交接中/未知任务可对账');
      if (t.restoreConflict) fail('恢复冲突需保留两侧证据，不能解除锁');
      if (t.xhs?.attempt) fail('可能已写入编辑器，不能用未发布声明解除上传保护；请只读对账并保留记录');
      if (cmd.notPublished !== true || cmd.account !== t.account || cmd.statement !== CONFLICT_STATEMENT) fail('需具体确认未发布且账号一致');
      {
        const note = text(cmd.note, '对账依据（至少 10 字）', 500);
        if (note.length < 10) fail('请提供至少 10 字的核查依据');
        log(`reconciled_not_published: ${note}`);
      }
      t.status = 'draft';
      t.confirmation = null;
      delete t.xhs;
      break;
    case 'reconcile_uploaded':
      if (t.status !== 'submission_unknown' || !t.xhs?.attempt || t.restoreConflict) fail('仅有已上传但结果未知的任务可用现场核对归档');
      if (cmd.attested !== true || cmd.account !== t.account) fail('需人工核对并确认账号一致');
      {
        const note = text(cmd.note, '现场核对依据（至少 10 字）', 500);
        if (note.length < 10) fail('请提供至少 10 字的现场核对依据');
        log(`reconciled_after_upload_manual_check: ${note}`);
      }
      if (s.archives.length >= MAX_ARCHIVES) fail('归档容量已满，请导出备份');
      s.archives.push({...t, archivedAt: now, reconciliation: {at: now, account: cmd.account, note: String(cmd.note).trim(), attested: true, kind: 'manual_check_after_upload_unknown', preservedStatus: t.status}});
      s.tasks = s.tasks.filter((x) => x.id !== t.id);
      return s;
    case 'resolve_conflict':
      if (!t.restoreConflict || t.status !== 'submission_unknown') fail('该任务没有待处理的恢复冲突');
      return resolveConflict(s, t, cmd, now, log);
    case 'receipt':
      if (t.restoreConflict) fail('恢复冲突不能覆盖既有回执或执行证据');
      if (!active(t)) fail('先人工交接后才能记录回执');
      if (cmd.attested !== true) fail('必须人工核对远端正文和发布账号');
      t.receipt = {url: validateReceipt(t, cmd.url, cmd.account), account: cmd.account, recordedAt: now, verification: 'user_recorded_not_remotely_verified'};
      t.status = 'published_recorded';
      if (t.testMode) s.testPaused = true;
      log('user_recorded_not_remotely_verified');
      break;
    default:
      fail('不支持的命令');
  }
  if (!STATES.includes(t.status)) fail('状态无效');
  return s;
}

export function createStore(storage, env) {
  let tail = Promise.resolve();
  return (command) => {
    const run = tail.then(async () => {
      const saved = await storage.get('queue');
      const current = migrateState(saved.queue ?? emptyState());
      if (saved.queue?.version === 1) await storage.set({queue: current, migrationBackupV1: saved.queue});
      else if (saved.queue?.version === 3) await storage.set({queue: current, migrationBackupV3: saved.queue});
      if (command.type === 'list') return current;
      const next = reduce(current, command, env);
      await storage.set({queue: next});
      return next;
    });
    tail = run.catch(() => {});
    return run;
  };
}