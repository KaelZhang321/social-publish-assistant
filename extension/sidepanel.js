import {EDITORS, APP_VERSION, ADAPTER_VERSION, ERROR_CODES, PLATFORM_RULES, MAX_TASKS, MAX_ARCHIVES, MAX_FILE_BYTES, preflight, previewReceipt, previewRestore, exportBackup, exportResultPackage, exportArchiveSummary, archiveSummaryCsv, exportConflictAudit, diagnostic, validateTaskPackage, canonical} from './core.js';

const $ = (id) => document.getElementById(id);
const XHS_ORIGIN = 'https://creator.xiaohongshu.com/*';
const EMPTY = () => ({version: 4, tasks: [], profiles: [], archives: [], proposals: [], testPaused: false});
const STATUS_NAMES = {
  draft: '待检查',
  ready: '待用户确认',
  handed_off: '已交接，尚待发布核对',
  submission_unknown: '结果未知，禁止重试',
  published_recorded: '用户记录已发布（未远端核验）',
};
const STATUS_ICONS = {draft: '○', ready: '◆', handed_off: '→', submission_unknown: '⚠', published_recorded: '✓'};
const CHOICE_NAMES = {draft: '确认未发布，恢复草稿', published: '记录为已发布（人工回执）', archive: '归档留证，不再发送'};

let state = EMPTY();
let view = 'pending';
let editing = null;
let onboardTarget = null;
let busy = false;
let historyLimit = 30;
let bridge = null;
let proposalsSignature = '';
let overviewSignature = '';
let profilesSignature = '';
let renderPending = false;
const cards = new Map(); // `${context}:${id}` -> article element
const ui = new Map(); // task id -> local UI state (file nodes, previews, feedback)
const imageCache = new Map(); // sha256 digest -> image object (session only, never persisted)

// ---------------------------------------------------------------------------
// Small DOM and error helpers (no HTML string injection anywhere)
// ---------------------------------------------------------------------------
function el(tag, content, parent) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (parent) parent.append(node);
  return node;
}

function message(text) { $('message').textContent = text; }

function problem(error) {
  const p = error?.problem;
  if (p) return `发生什么：${p.what}（${p.stage ?? '处理中'}）${p.code ? ` [${p.code}]` : ''}。有没有可能写入：${p.possibleWrite ? '可能已写入，禁止重试' : '尚未开始写入'}。现在能做什么：${p.next}。`;
  return `发生什么：${error?.message ?? error}。有没有可能写入：未获得后台确认，请保留现场。现在能做什么：重新只读检查，不要重复上传。`;
}

function localOf(id) {
  let local = ui.get(id);
  if (!local) { local = {}; ui.set(id, local); }
  return local;
}

function applyFeedback(id, text, kind = '') {
  const local = localOf(id);
  local.feedback = text;
  local.feedbackKind = kind;
  const target = local.cardNode?.querySelector('[role="status"]');
  if (target) {
    target.textContent = text;
    target.className = `feedback${kind ? ` is-${kind}` : ''}`;
  }
}

function reportError(error, card) {
  const taskId = card?.dataset.id;
  if (taskId) {
    applyFeedback(taskId, problem(error), 'error');
  } else {
    message(problem(error));
  }
}

async function request(m) {
  const r = await chrome.runtime.sendMessage(m);
  if (!r?.ok) {
    const e = new Error(r?.error ?? '后台无响应');
    e.problem = r?.problem;
    throw e;
  }
  state = r.state;
  return r;
}

function safe(fn, target) {
  return async () => {
    try { await fn(); }
    catch (e) {
      const node = target ?? $('message');
      node.textContent = problem(e);
    }
  };
}

function button(parent, label, fn, opts = {}) {
  const b = el('button', label, parent);
  b.type = 'button';
  if (opts.primary) b.classList.add('btn-primary');
  if (opts.anchor) b.dataset.primary = 'true';
  if (opts.danger) b.classList.add('btn-danger');
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    const focused = document.activeElement === b;
    const card = b.closest('article');
    const taskId = card?.dataset.id;
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      reportError(e, card);
    } finally {
      b.disabled = false;
      if (focused && taskId !== undefined) {
        const current = localOf(taskId).cardNode;
        if (current?.isConnected && (document.activeElement === document.body || !document.activeElement)) {
          (current.querySelector('[data-primary]') ?? current.querySelector('[role="status"]') ?? current).focus();
        }
      }
    }
  });
  return b;
}

async function send(m) {
  const r = await request(m);
  render();
  return r;
}

function fmt(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 32);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function downloadText(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function download(data, name) {
  downloadText(JSON.stringify(data, null, 2), name, 'application/json');
}

const THEME_KEY = 'spa-theme';
function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  const btn = $('theme-toggle');
  if (btn) {
    btn.textContent = next === 'dark' ? '◐' : '◑';
    btn.title = next === 'dark' ? '切换到浅色主题' : '切换到深色主题';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(next === 'light'));
  }
}
function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch {}
  applyTheme(saved === 'light' ? 'light' : 'dark');
}

// ---------------------------------------------------------------------------
// View switching and shared renders
// ---------------------------------------------------------------------------
function show(v) {
  view = v;
  for (const id of ['new', 'pending', 'history', 'settings']) $(id).hidden = id !== v;
  $('tasks').hidden = !['pending', 'history'].includes(v);
  for (const b of document.querySelectorAll('[data-view]')) {
    const on = b.dataset.view === v;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  if (v === 'settings') refreshBridgeStatus();
  render();
}

function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  queueMicrotask(() => { renderPending = false; render(); });
}

function updateProfiles() {
  const select = $('profile');
  const old = select.value;
  const signature = JSON.stringify(canonical(state.profiles));
  if (select.dataset.signature !== signature) {
    select.replaceChildren();
    for (const p of state.profiles) {
      const o = el('option', `${p.alias} · ${p.evidence === 'visible_platform_stable_id' ? '页面 ID' : '个人确认'}`, select);
      o.value = p.id;
    }
    select.value = [...select.options].some((o) => o.value === old) ? old : (select.options[0]?.value ?? '');
    select.dataset.signature = signature;
  }
  const usage = new Map();
  for (const t of [...state.tasks, ...state.archives]) if (t.accountProfileId) usage.set(t.accountProfileId, (usage.get(t.accountProfileId) ?? 0) + 1);
  const listSig = JSON.stringify(canonical([state.profiles, [...usage.entries()].sort()]));
  if (profilesSignature === listSig) return;
  profilesSignature = listSig;
  const holder = $('profiles');
  holder.replaceChildren();
  state.profiles.forEach((p, index) => {
    const row = el('div', undefined, holder);
    row.className = 'profile-row';
    const main = el('div', undefined, row);
    main.className = 'profile-main';
    el('b', p.alias, main);
    el('span', `${p.nickname} · ${p.evidence === 'visible_platform_stable_id' ? '页面稳定 ID' : '本人确认，并非平台认证；同名账号可能无法区分'} · 被 ${usage.get(p.id) ?? 0} 条任务/归档引用`, main).className = 'profile-meta';
    const actions = el('div', undefined, row);
    actions.className = 'profile-actions';
    const up = button(actions, '上移', () => send({type: 'profile_move', id: p.id, direction: -1}));
    up.disabled = index === 0;
    up.setAttribute('aria-label', `上移账号 ${p.alias}`);
    const down = button(actions, '下移', () => send({type: 'profile_move', id: p.id, direction: 1}));
    down.disabled = index === state.profiles.length - 1;
    down.setAttribute('aria-label', `下移账号 ${p.alias}`);
    button(actions, '重新确认', () => connect(p.id));
    const del = button(actions, '删除', async () => {
      if (!confirm(`删除未使用的账号配置“${p.alias}”？历史任务不受影响。`)) return;
      await send({type: 'profile_delete', id: p.id});
      message('已删除未使用的账号配置。');
    });
    del.classList.add('btn-danger');
    del.disabled = (usage.get(p.id) ?? 0) > 0;
    if (del.disabled) del.title = '仍被任务或归档引用，不能删除';
  });
}

function updateOverview() {
  const pending = state.tasks.filter((t) => t.status !== 'published_recorded');
  const attention = pending.filter((t) => t.status === 'submission_unknown' || t.status === 'ready' || t.restoreConflict).length;
  const activeCount = pending.filter((t) => t.status === 'handed_off').length;
  const recent = state.archives.length + state.tasks.filter((t) => t.status === 'published_recorded').length;
  const proposals = state.proposals.length;
  const sig = JSON.stringify([attention, activeCount, recent, proposals]);
  if (sig === overviewSignature) return;
  overviewSignature = sig;
  const holder = $('overview');
  holder.replaceChildren();
  const stat = (label, value, cls = '') => {
    const s = el('span', undefined, holder);
    s.className = `stat ${cls}`.trim();
    el('b', String(value), s);
    s.append(document.createTextNode(` ${label}`));
  };
  stat('需要你处理', attention, attention ? 'is-attention' : '');
  stat('进行中', activeCount);
  stat('最近完成', recent);
  if (proposals) stat('待确认任务包', proposals, 'is-attention');
}

function renderPlatformRules() {
  const holder = $('platform-rules');
  if (holder.childElementCount) return;
  for (const [key, r] of Object.entries(PLATFORM_RULES)) {
    const item = el('div', undefined, holder);
    item.className = 'rule-item';
    el('b', `${r.label}${key === 'xhs' ? ' · 实验中' : ''}`, item);
    let limits = [];
    if (r.titleMax) limits.push(`标题 ≤${r.titleMax}`);
    if (r.weightedMax) limits.push(`保守加权 ≤${r.weightedMax}`);
    else if (r.bodyMax) limits.push(`正文 ≤${r.bodyMax}${key === 'xhs' ? ' UTF-16' : ' 字'}`);
    el('span', `${r.mode}；${limits.join('，')}；${r.media}；${r.intent}`, item);
  }
}

async function refreshBridgeStatus(forceReconnect = false) {
  const node = $('bridge-status');
  try {
    const r = await request({type: forceReconnect ? 'bridge_reconnect' : 'bridge_status'});
    bridge = r.bridge ?? null;
  } catch (e) {
    bridge = null;
    node.dataset.connected = 'false';
    node.textContent = `本地桥状态不可用：${e.message}`;
    return;
  }
  if (!bridge) {
    node.dataset.connected = 'false';
    node.textContent = '本地桥状态不可用。';
    return;
  }
  node.dataset.connected = String(!!bridge.connected);
  node.textContent = bridge.connected
    ? `本地桥已连接（${bridge.host}）· 已处理 ${bridge.requestCount} 个请求`
    : `本地桥未连接：${bridge.lastError || '宿主未安装或扩展刚重载'}。请运行 python3 scripts/install_native_host.py 后在此重新连接。`;
}

// ---------------------------------------------------------------------------
// Proposals and task package import (JSON + optional images)
// ---------------------------------------------------------------------------
function renderProposals() {
  const holder = $('proposals');
  const sig = JSON.stringify(state.proposals.map((p) => [p.id, canonical(p.package.producer), canonical(p.package.tasks.map((t) => [t.platform, t.title, t.profile ?? t.account]))]));
  if (sig === proposalsSignature) return;
  proposalsSignature = sig;
  holder.replaceChildren();
  if (!state.proposals.length) return;
  const title = el('h2', `AI 待确认任务包（${state.proposals.length}）`, holder);
  title.className = 'group-title';
  for (const prop of state.proposals) {
    const card = el('div', undefined, holder);
    card.className = 'proposal-card';
    el('h3', `来自 ${prop.package.producer?.tool ?? 'unknown'} ${prop.package.producer?.version ?? ''} · ${prop.package.tasks.length} 条`, card);
    el('p', `创建于 ${fmt(prop.createdAt)} · 点击“导入为草稿”后仍需逐篇检查并确认；不会自动写入平台。`, card).className = 'hint';
    const list = el('ul', undefined, card);
    for (const task of prop.package.tasks.slice(0, 4)) {
      el('li', `${PLATFORM_RULES[task.platform]?.label ?? task.platform} · ${task.title || '（无标题）'}${task.profile ? ` · 账号 ${task.profile}` : task.account ? ` · ${task.account}` : ''}`, list);
    }
    if (prop.package.tasks.length > 4) el('li', `…另有 ${prop.package.tasks.length - 4} 条`, list);
    const row = el('div', undefined, card);
    row.className = 'action-row';
    button(row, '导入为草稿', async () => {
      await send({type: 'proposal_accept', id: prop.id});
      message('任务包已导入为草稿；重复内容已跳过，请逐篇检查。');
    }, {primary: true});
    button(row, '丢弃', async () => {
      await send({type: 'proposal_discard', id: prop.id});
      message('已丢弃待确认任务包。');
    });
  }
}

function readFileBytes(f) {
  return f.arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

async function readImage(f) {
  if (!['image/png', 'image/jpeg'].includes(f.type) || !f.size || f.size > 5 * 1024 * 1024) throw new Error('请选择不超过 5 MiB 的 PNG/JPEG');
  const bytes = await readFileBytes(f);
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!(f.type === 'image/png' ? png : jpg)) throw new Error('图片真实 MIME 与文件签名不符');
  const bitmap = await createImageBitmap(f);
  const width = bitmap.width, height = bitmap.height;
  bitmap.close();
  if (!width || !height || width > 20000 || height > 20000 || width * height > 40000000) throw new Error('图片尺寸无效或超过 4000 万像素 / 单边 20000');
  let raw = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) raw += String.fromCharCode(...bytes.subarray(i, i + chunk));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
  const data = btoa(raw);
  return {type: f.type, data, digest, width, height, size: f.size, name: f.name, preview: `data:${f.type};base64,${data}`};
}

async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const jsonFiles = files.filter((f) => f.type === 'application/json' || /\.json$/i.test(f.name));
  const imageFiles = files.filter((f) => ['image/png', 'image/jpeg'].includes(f.type));
  if (jsonFiles.length !== 1 || jsonFiles.length + imageFiles.length !== files.length) throw new Error('请选择 1 个 JSON 文件，以及可选的 PNG/JPEG 图片文件（图片需与任务包文件名一致）');
  const jsonFile = jsonFiles[0];
  if (jsonFile.size > MAX_FILE_BYTES) throw new Error('任务包 JSON 超过 512000 字节');
  let data;
  try { data = JSON.parse(await jsonFile.text()); } catch { throw new Error('JSON 解析失败'); }
  if (Array.isArray(data)) {
    if (imageFiles.length) throw new Error('新稿 JSON 不支持图片；请使用任务包格式（social-publish-task-package v1）携带 images');
    await send({type: 'import', tasks: data});
    message('新稿导入完成');
    return;
  }
  const pkg = validateTaskPackage(data);
  const byName = new Map(imageFiles.map((f) => [f.name, f]));
  const used = new Set();
  const enriched = structuredClone(pkg);
  let imageCount = 0;
  for (const [i, task] of enriched.tasks.entries()) {
    if (!task.images?.length) continue;
    const image = task.images[0];
    const file = byName.get(image.name);
    if (!file) throw new Error(`第 ${i + 1} 条任务缺少图片文件：${image.name}`);
    used.add(image.name);
    const decoded = await readImage(file);
    imageCache.set(decoded.digest, decoded);
    task.images[0] = {name: decoded.name, digest: decoded.digest, type: decoded.type, width: decoded.width, height: decoded.height, size: decoded.size};
    imageCount++;
  }
  const extra = imageFiles.filter((f) => !used.has(f.name));
  if (extra.length) throw new Error(`选择了任务包未引用的图片：${extra.map((f) => f.name).join('、')}`);
  const before = state.tasks.length;
  await send({type: 'import_package', package: enriched});
  const imported = Math.max(0, state.tasks.length - before);
  message(`任务包已导入 ${imported} 条草稿，跳过 ${pkg.tasks.length - imported} 条重复${imageCount ? `；${imageCount} 张图片已载入本次会话` : ''}。`);
}

// ---------------------------------------------------------------------------
// Card builders
// ---------------------------------------------------------------------------
function budgetSummary(t) {
  const r = PLATFORM_RULES[t.platform];
  const parts = [];
  if (t.platform === 'x') {
    const weighted = [...t.body].reduce((s, c) => s + (c.codePointAt(0) > 127 ? 2 : 1), 0);
    parts.push(`正文保守加权 ${weighted}/280`);
  } else if (t.platform === 'weibo') {
    parts.push(`正文 ${[...t.body].length}/2000`);
  } else if (t.platform === 'xhs') {
    parts.push(`标题 ${t.title.length}/20`, `正文 ${t.body.length}/1000`);
  } else {
    parts.push(`标题 ${t.title.length}/200`, `正文 ${t.body.length}/20000`);
  }
  return `${r.label}：${parts.join(' · ')}`;
}

function stepState(t) {
  const stage = t.xhs?.attempt?.stage;
  const result = t.xhs?.attempt?.result;
  if (result === 'form_readback') return ['done', 'done', 'done'];
  if (stage === 'uploading') return ['active', '', ''];
  if (stage === 'writing_text') return ['done', 'active', ''];
  if (stage === 'readback') return ['done', 'done', 'active'];
  if (result === 'unknown' && stage === 'result_unknown') return ['done', 'done', 'warn'];
  return ['', '', ''];
}

function appendProgress(card, t) {
  if (t.platform !== 'xhs' || (!t.xhs?.attempt && t.status !== 'handed_off')) return;
  const steps = ['上传', '填文案', '读取结果'];
  const states = stepState(t);
  const row = el('div', undefined, card);
  row.className = 'progress';
  row.setAttribute('aria-label', '填入步骤');
  steps.forEach((label, i) => {
    const s = el('div', `${i + 1} ${label}`, row);
    s.className = `step${states[i] ? ` is-${states[i]}` : ''}`;
  });
}

function evidenceSummary(t) {
  const form = t.xhs?.formObservation ? '表单已回读' : '表单未核验';
  const note = t.xhs?.platformObservation?.note;
  const platform = note ? `平台：${note.status}` : (t.receipt ? '人工记录已发布' : '平台状态未知');
  return `证据：${form} · ${platform} · 全文核对待完成 · 公开可见未检查`;
}

function appendEvidence(card, t) {
  const details = el('details', undefined, card);
  details.className = 'inline-details';
  el('summary', evidenceSummary(t), details);
  const grid = el('div', undefined, details);
  grid.className = 'evidence-grid';
  const item = (title, text, observed) => {
    const box = el('div', undefined, grid);
    box.className = `evidence-item${observed ? ' is-observed' : ''}`;
    el('b', title, box);
    el('span', text, box);
  };
  const stageText = t.xhs?.formObservation ? '表单全文与单图已回读（不是发布成功）' : (t.xhs?.attempt ? `阶段：${t.xhs.attempt.stage ?? '未知'}` : '未开始');
  const note = t.xhs?.platformObservation?.note;
  item('执行', stageText, !!t.xhs?.formObservation);
  item('平台状态', note ? `${note.status} · 笔记 ID ${note.id}` : (t.receipt ? '人工记录已发布（未远端核验）' : '无管理页观察'), !!note);
  item('全文核对', '待完成（当前仅回读表单或人工核对）', false);
  item('公开可见', '未检查', false);
  if (t.receipt) {
    const p = el('p', `人工记录，未远端核验：${t.receipt.url}`, details);
    p.className = 'hint';
  }
}

function renderFilePreview(local, holder) {
  holder.replaceChildren();
  if (local.image) {
    const img = el('img', undefined, holder);
    img.src = local.image.preview;
    img.alt = '所选封面';
    el('p', `${local.image.width} × ${local.image.height}${local.image.size ? ` · ${local.image.size} 字节` : ''}`, holder);
  } else {
    el('p', '图片不永久保存；重启后请重新选择。', holder);
  }
}

function buildConflictPanel(card, t, local) {
  const panel = el('section', undefined, card);
  panel.className = 'conflict-panel';
  el('p', '备份安全冲突：保留双方账号、回执、执行与日志证据，已隔离为未知。请先核对两侧记录，再选择一键处理方式。', panel);
  const columns = el('div', undefined, panel);
  columns.className = 'conflict-columns';
  for (const [i, r] of (t.restoreConflict.records ?? []).entries()) {
    const col = el('div', undefined, columns);
    col.className = 'conflict-col';
    el('h3', `记录 ${i + 1} · ${STATUS_NAMES[r.status] ?? r.status}`, col);
    el('p', `账号：${r.account} · 版本 ${r.revision}`, col);
    el('p', r.receipt ? `人工回执：${r.receipt.url}` : '无回执', col);
    el('p', r.xhs?.attempt ? `执行记录：${r.xhs.attempt.stage ?? '未知'} / ${r.xhs.attempt.result ?? '未知'}` : '无执行记录', col);
    el('p', `日志 ${r.log?.length ?? 0} 条 · 最近：${r.log?.at(-1)?.event ?? '无'}`, col);
  }
  if (!local.conflictNode) {
    const wrap = el('div');
    wrap.className = 'conflict-resolve';
    wrap.hidden = true;
    const fieldset = el('fieldset', undefined, wrap);
    el('legend', '选择冲突处理方式', fieldset);
    const groupName = `resolve-${t.id}`;
    const options = [
      ['draft', '确认未发布，恢复草稿', '需要核查依据；将清除旧执行/回执并保留双方记录在冲突处理审计中。'],
      ['published', '记录为已发布（人工回执）', '需要合法 HTTPS 回执链接；仅生成人工记录，不代表远端核验。'],
      ['archive', '归档留证，不再发送', '只读审计记录，不再进入发送队列。'],
    ];
    const radios = {};
    const sections = {};
    const checks = {};
    for (const [value, label, desc] of options) {
      const option = el('label', undefined, fieldset);
      option.className = 'conflict-option';
      const radio = el('input', undefined, option);
      radio.type = 'radio';
      radio.name = groupName;
      radio.value = value;
      if (value === 'draft') radio.checked = true;
      radios[value] = radio;
      el('span', label, option);
      el('p', desc, option).className = 'hint';
    }
    // Draft option
    const draftBox = el('div', undefined, wrap);
    sections.draft = draftBox;
    const noteInput = el('textarea', undefined, draftBox);
    noteInput.rows = 2;
    noteInput.maxLength = 500;
    noteInput.setAttribute('aria-label', '冲突处理核查依据');
    noteInput.placeholder = '至少 10 字，例如：已在目标账号主页与草稿箱核对，未见该稿件';
    const draftCheckLabel = el('label', undefined, draftBox);
    const draftCheck = el('input', undefined, draftCheckLabel);
    draftCheck.type = 'checkbox';
    checks.draft = draftCheck;
    draftCheckLabel.append(document.createTextNode('我已在目标账号核查，确认此稿未发布'));
    // Published option
    const pubBox = el('div', undefined, wrap);
    pubBox.hidden = true;
    sections.published = pubBox;
    const pubUrl = el('input', undefined, pubBox);
    pubUrl.type = 'url';
    pubUrl.placeholder = '完整 HTTPS 作品 URL';
    pubUrl.setAttribute('aria-label', '冲突回执链接');
    const pubCheckLabel = el('label', undefined, pubBox);
    const pubCheck = el('input', undefined, pubCheckLabel);
    pubCheck.type = 'checkbox';
    checks.published = pubCheck;
    pubCheckLabel.append(document.createTextNode('我已人工核对远端账号与完整正文'));
    // Archive option
    const arcBox = el('div', undefined, wrap);
    arcBox.hidden = true;
    sections.archive = arcBox;
    el('p', '归档后作为只读审计记录保留，不再进入发送队列，也不可用作草稿。', arcBox).className = 'hint';
    const arcCheckLabel = el('label', undefined, arcBox);
    const arcCheck = el('input', undefined, arcCheckLabel);
    arcCheck.type = 'checkbox';
    checks.archive = arcCheck;
    arcCheckLabel.append(document.createTextNode('我确认仅归档留证，不再发送'));
    for (const value of Object.keys(radios)) {
      radios[value].addEventListener('change', () => {
        if (!radios[value].checked) return;
        for (const key of Object.keys(sections)) sections[key].hidden = key !== value;
      });
    }
    button(wrap, '确认处理恢复冲突', async () => {
      const choice = Object.keys(radios).find((key) => radios[key].checked) ?? 'draft';
      if (!checks[choice].checked) throw new Error('请先勾选对应的人工确认声明');
      const cmd = {type: 'resolve_conflict', id: t.id, choice, acknowledged: true, account: t.account};
      if (choice === 'draft') {
        cmd.notPublished = true;
        cmd.statement = '我已在目标账号核查，确认此稿未发布';
        cmd.note = noteInput.value;
      } else if (choice === 'published') {
        cmd.statement = '我已人工核对远端账号与完整正文';
        cmd.url = pubUrl.value;
      }
      await send(cmd);
      local.conflictNode = null;
      message(choice === 'archive' ? '恢复冲突已归档留证，不再进入发送队列。' : choice === 'published' ? '恢复冲突已记录为人工回执。' : '恢复冲突已解除并恢复为草稿。');
    }, {primary: true});
    local.conflictNode = wrap;
  }
  button(panel, '一键处理恢复冲突', async () => {
    const wrap = local.conflictNode;
    if (!wrap) return;
    wrap.hidden = !wrap.hidden;
    if (!wrap.hidden) {
      const first = wrap.querySelector('input[type="radio"]');
      if (first) first.focus();
    }
  }, {primary: true, anchor: true});
  panel.append(local.conflictNode);
}

function buildPendingCard(t) {
  const card = el('article');
  card.className = `task-card status-${t.status}`;
  const local = localOf(t.id);
  local.cardNode = card;
  const p = state.profiles.find((x) => x.id === t.accountProfileId);
  const profileSignature = JSON.stringify(p);
  if (local.profileSignature !== profileSignature) {
    local.target = null;
    local.preview = null;
    local.profileSignature = profileSignature;
  }
  if (t.media?.digest && !local.image && imageCache.has(t.media.digest)) local.image = imageCache.get(t.media.digest);

  const top = el('div', undefined, card);
  top.className = 'card-top';
  const pill = el('span', undefined, top);
  pill.className = 'badge status';
  pill.dataset.status = t.status;
  const strong = el('strong', undefined, pill);
  strong.className = 'status-text';
  const icon = el('span', STATUS_ICONS[t.status] ?? '•', strong);
  icon.setAttribute('aria-hidden', 'true');
  strong.append(document.createTextNode(STATUS_NAMES[t.status] ?? t.status));
  const platformBadge = el('span', PLATFORM_RULES[t.platform]?.label ?? t.platform, top);
  platformBadge.className = 'badge platform';
  if (t.testMode) el('span', '测试任务', top).className = 'badge';
  if (t.restoreConflict) el('span', '恢复冲突', top).className = 'badge';

  const h2 = el('h2', `${PLATFORM_RULES[t.platform]?.label ?? t.platform} · ${p?.alias ?? t.account}${t.testMode ? ' · 测试任务' : ''}`, card);
  h2.className = 'card-target';
  const h3 = el('h3', t.title || '无标题', card);
  h3.className = 'card-title';
  const pre = el('pre', t.body, card);
  pre.className = 'body-text';

  const actions = el('div', undefined, card);
  actions.className = 'action-row';
  button(actions, '复制正文', async () => {
    await navigator.clipboard.writeText(t.body);
    message('已复制正文，尚未提交。');
  });
  if (t.title) button(actions, '复制标题', () => navigator.clipboard.writeText(t.title));

  const feedback = el('p', local.feedback ?? '', card);
  feedback.className = `feedback${local.feedbackKind ? ` is-${local.feedbackKind}` : ''}`;
  feedback.setAttribute('role', 'status');
  feedback.tabIndex = -1;

  const issues = preflight(t);
  const budget = el('p', `${budgetSummary(t)}${issues.length ? ` · 超出：${issues.join('；')}` : ' · 本地预算通过，不代表平台审核通过。'}`, card);
  budget.className = `budget${issues.length ? ' is-over' : ''}`;

  const active = ['handed_off', 'submission_unknown'].includes(t.status);

  if (t.restoreConflict) {
    buildConflictPanel(card, t, local);
  } else if (['draft', 'ready'].includes(t.status)) {
    button(actions, '编辑稿件', () => {
      editing = t.id;
      for (const key of ['platform', 'account', 'title', 'body']) $(key).value = t[key];
      $('profile').value = t.accountProfileId ?? '';
      platform();
      show('new');
      $('body').focus();
    });
    if (t.platform === 'xhs') {
      if (!p) {
        el('p', '旧稿未绑定常用账号：请在设置确认账号后编辑稿件选择账号。旧字符串不会当作平台 ID。', card).className = 'card-block';
      } else {
        const targetInfo = el('p', `目标昵称：${p.nickname}。${p.evidence === 'user_attested_personal_binding' ? '个人确认，不能区分所有同名账号；无稳定 ID 时本插件保守锁定整个平台，只能串行处理。' : '已绑定页面可见稳定 ID。'}`, card);
        targetInfo.className = 'card-block';
        el('p', '选择单张小红书图片（PNG/JPEG ≤5 MiB；图片不永久保存）', card).className = 'hint';
        const file = local.fileNode ?? el('input');
        local.fileNode = file;
        file.type = 'file';
        file.accept = 'image/png,image/jpeg';
        file.setAttribute('aria-label', '小红书单图');
        card.append(file);
        const preview = local.previewNode ?? el('div');
        local.previewNode = preview;
        preview.className = 'file-preview';
        card.append(preview);
        renderFilePreview(local, preview);
        file.onchange = safe(async () => {
          local.image = null;
          local.target = null;
          if (local.confirmNode) local.confirmNode.replaceChildren();
          if (local.targetsNode) local.targetsNode.replaceChildren();
          preview.replaceChildren();
          const f = file.files[0];
          if (!f) return;
          local.image = await readImage(f);
          imageCache.set(local.image.digest, local.image);
          renderFilePreview(local, preview);
          await send({type: 'media', id: t.id, revision: t.revision, digest: local.image.digest, width: local.image.width, height: local.image.height, mime: local.image.type});
        });
        const targets = el('div', undefined, card);
        const confirm = el('div', undefined, card);
        local.targetsNode = targets;
        local.confirmNode = confirm;
        button(card, '检查并预览', async () => {
          if (!local.image) throw new Error('请先选择有效图片');
          const r = await request({type: 'xhs_tabs'});
          targets.replaceChildren();
          confirm.replaceChildren();
          const eligible = r.tabs.filter((x) => x.eligible);
          const choose = async (tab) => {
            const prepared = await request({type: 'xhs_prepare', id: t.id, revision: t.revision, tabId: tab.id, url: tab.url});
            const authorization = structuredClone(prepared.preview);
            local.preview = authorization;
            local.target = tab;
            confirm.replaceChildren();
            confirm.className = 'preview-card';
            el('h3', `将填入：小红书 / ${p.nickname}`, confirm);
            el('p', t.title, confirm);
            el('pre', t.body, confirm);
            const img = el('img', undefined, confirm);
            img.src = local.image.preview;
            img.alt = '确认图片';
            el('p', '只填入，不发布。请完整核对账号、标题、正文与图片。', confirm).className = 'hint';
            button(confirm, '确认并填入（只填入，不发布）', async () => {
              if (busy) return;
              busy = true;
              applyFeedback(t.id, '上传 → 填文案 → 全文与单图回读；请勿重复操作', 'info');
              try {
                const res = await request({type: 'xhs_guided_fill', id: t.id, revision: t.revision, tabId: tab.id, url: tab.url, reviewed: true, preview: authorization, image: {type: local.image.type, data: local.image.data}});
                applyFeedback(t.id, '已填入创作中心，尚未发布。请到平台检查并手动发布。', 'info');
                state = res.state;
              } finally {
                busy = false;
                render();
              }
            }, {primary: true});
          };
          if (eligible.length === 1) await choose(eligible[0]);
          else if (!eligible.length) throw new Error('没有唯一合格空白页，请新建普通图文页；不会覆盖旧稿');
          else {
            el('p', '多个空白页，请明确选择：', targets);
            for (const tab of eligible) button(targets, `${tab.observation.identity.nickname} · 空白图文 · ${new URL(tab.url).pathname}${new URL(tab.url).search}`, () => choose(tab));
          }
        }, {primary: true, anchor: true});
      }
    } else {
      button(card, '确认并开始人工交接', async () => {
        await request({type: 'confirm', id: t.id, platform: t.platform, account: t.account, revision: t.revision, reviewed: true});
        await send({type: 'handoff', id: t.id, platform: t.platform, account: t.account, revision: t.revision});
      }, {primary: true, anchor: true});
    }
  } else if (active) {
    const openLabel = t.platform === 'xhs' ? (t.status === 'submission_unknown' ? '查看原现场（只读核对）' : '前往创作中心发布') : '打开平台入口（人工操作）';
    button(actions, openLabel, async () => {
      if (t.platform === 'xhs') await send({type: 'xhs_open_bound', id: t.id});
      else await chrome.tabs.create({url: EDITORS[t.platform], active: true});
    }, {anchor: true});
    if (t.platform === 'xhs' && t.xhs) {
      button(actions, '我已操作，检查结果（只读一次）', async () => {
        const r = await request({type: 'xhs_tabs'});
        const candidates = r.tabs.filter((x) => x.observation?.page === 'manager');
        if (candidates.length !== 1) throw new Error('请只保留一个目标账号笔记管理页后再次只读核验；暂未确认提交结果，不可重发');
        await send({type: 'xhs_readback', id: t.id, revision: t.revision, tabId: candidates[0].id, url: candidates[0].url});
      });
    }
    if (t.status === 'handed_off') button(actions, '标记提交状态未知', () => send({type: 'unknown', id: t.id}));

    if (local.receiptNode) card.append(local.receiptNode);
    else {
      const d = el('details', undefined, card);
      d.className = 'inline-details';
      local.receiptNode = d;
      el('summary', '人工记录发布回执', d);
      el('p', '须本人在远端核对账号与完整正文；这是人工记录，不是平台验证。', d).className = 'hint';
      const url = el('input', undefined, d);
      url.type = 'url';
      url.placeholder = '完整 HTTPS 作品 URL';
      url.setAttribute('aria-label', '回执链接');
      const check = el('p', '', d);
      check.className = 'hint receipt-check';
      check.setAttribute('aria-live', 'polite');
      const updateCheck = () => {
        const r = previewReceipt(t, url.value, t.account);
        check.textContent = r.ok ? r.message : `${r.message} [${r.code}]`;
        check.dataset.state = r.ok ? 'ok' : (url.value.trim() ? 'error' : 'idle');
      };
      url.addEventListener('input', updateCheck);
      updateCheck();
      const label = el('label', undefined, d);
      const att = el('input', undefined, label);
      att.type = 'checkbox';
      label.append(document.createTextNode('我已人工核对远端账号与完整正文'));
      button(d, '保存人工回执', () => send({type: 'receipt', id: t.id, url: url.value, account: t.account, attested: att.checked}));
    }
    if (t.xhs?.attempt && t.status === 'submission_unknown' && !t.restoreConflict && !local.reconcileUploadedNode) {
      const d = el('details', undefined, card);
      d.className = 'inline-details';
      local.reconcileUploadedNode = d;
      el('summary', '现场核对后归档留证并解除账号锁', d);
      el('p', '仅在确认没有产生发布记录后使用：原任务、媒体基线、回执与日志会完整归档留证，不可再重发。', d).className = 'hint';
      const note = el('textarea', undefined, d);
      note.rows = 2;
      note.setAttribute('aria-label', '现场核对依据');
      note.placeholder = '例如：已在笔记管理页核对，无此稿，且未点击发布';
      const label = el('label', undefined, d);
      const att = el('input', undefined, label);
      att.type = 'checkbox';
      label.append(document.createTextNode('我已在目标账号笔记管理页核对：没有该稿的发布记录，且未点击发布'));
      button(d, '归档留证并解除账号锁', () => send({type: 'reconcile_uploaded', id: t.id, account: t.account, attested: att.checked, note: note.value}));
    }
    if (!t.xhs?.attempt && !t.restoreConflict) {
      if (local.reconcileNode) card.append(local.reconcileNode);
      else {
        const d = el('details', undefined, card);
        d.className = 'inline-details';
        local.reconcileNode = d;
        el('summary', '未发布对账', d);
        const note = el('textarea', undefined, d);
        note.rows = 2;
        note.setAttribute('aria-label', '具体核查依据');
        const label = el('label', undefined, d);
        const att = el('input', undefined, label);
        att.type = 'checkbox';
        label.append(document.createTextNode('我已在目标账号核查，确认此稿未发布'));
        button(d, '保存对账并返回草稿', () => send({type: 'reconcile', id: t.id, account: t.account, statement: '我已在目标账号核查，确认此稿未发布', notPublished: att.checked, note: note.value}));
      }
    }
  }

  appendProgress(card, t);
  appendEvidence(card, t);
  const diag = el('details', undefined, card);
  diag.className = 'inline-details';
  el('summary', '详细诊断', diag);
  el('p', `执行阶段 ${t.xhs?.attempt?.stage ?? '未开始'}；适配器：实验中（${ADAPTER_VERSION}）；上传后未知禁止再次上传。任务版本 ${t.revision}${t.clientTaskId ? `；来源 ID ${t.clientTaskId}` : ''}${t.source ? `；来源 ${t.source.tool} ${t.source.version}` : ''}`, diag).className = 'hint';
  if (t.tags?.length) {
    const tags = el('div', undefined, diag);
    tags.className = 'tag-row';
    for (const tag of t.tags) el('span', tag, tags).className = 'tag';
  }
  return card;
}

function historyTimestamp(t) {
  return t.archivedAt ?? t.receipt?.recordedAt ?? t.log?.at(-1)?.at ?? '';
}

function buildHistoryCard(t) {
  const card = el('article');
  card.className = `task-card history-card status-${t.status}`;
  const local = localOf(t.id);
  local.cardNode = card;
  const p = state.profiles.find((x) => x.id === t.accountProfileId);
  const top = el('div', undefined, card);
  top.className = 'card-top';
  const pill = el('span', undefined, top);
  pill.className = 'badge status';
  pill.dataset.status = t.status;
  const strong = el('strong', undefined, pill);
  strong.className = 'status-text';
  const icon = el('span', STATUS_ICONS[t.status] ?? '•', strong);
  icon.setAttribute('aria-hidden', 'true');
  strong.append(document.createTextNode(STATUS_NAMES[t.status] ?? t.status));
  const platformBadge = el('span', PLATFORM_RULES[t.platform]?.label ?? t.platform, top);
  platformBadge.className = 'badge platform';
  if (t.archivedAt) el('span', '已归档', top).className = 'badge';
  if (t.restoreConflict) el('span', '恢复冲突留证', top).className = 'badge';

  const h2 = el('h2', `${PLATFORM_RULES[t.platform]?.label ?? t.platform} · ${p?.alias ?? t.account}${t.testMode ? ' · 测试任务' : ''}`, card);
  h2.className = 'card-target';
  const h3 = el('h3', t.title || '无标题', card);
  h3.className = 'card-title';
  const meta = el('p', `${t.archivedAt ? `归档于 ${fmt(t.archivedAt)}` : `记录于 ${fmt(t.receipt?.recordedAt)}`} · 版本 ${t.revision}${t.clientTaskId ? ` · 来源 ID ${t.clientTaskId}` : ''}`, card);
  meta.className = 'history-meta';
  if (t.receipt) el('p', `人工记录，未远端核验：${t.receipt.url}`, card).className = 'history-meta';
  if (t.conflictResolution) el('p', `冲突处理：${CHOICE_NAMES[t.conflictResolution.choice] ?? t.conflictResolution.choice} · 保留 ${t.conflictResolution.records?.length ?? 0} 条原始记录${t.conflictResolution.note ? ` · 依据：${t.conflictResolution.note}` : ''}`, card).className = 'history-meta';
  if (t.reconciliation) el('p', `现场核对归档（不重发）：${t.reconciliation.note}`, card).className = 'history-meta';
  if (t.note) el('p', `备注：${t.note}`, card).className = 'history-meta';
  if (t.tags?.length) {
    const tags = el('div', undefined, card);
    tags.className = 'tag-row';
    for (const tag of t.tags) el('span', tag, tags).className = 'tag';
  }
  const feedback = el('p', local.feedback ?? '', card);
  feedback.className = `feedback${local.feedbackKind ? ` is-${local.feedbackKind}` : ''}`;
  feedback.setAttribute('role', 'status');
  feedback.tabIndex = -1;

  const actions = el('div', undefined, card);
  actions.className = 'action-row';
  button(actions, '复制正文', async () => {
    await navigator.clipboard.writeText(t.body);
    message('已复制正文，尚未提交。');
  });
  if (t.status === 'published_recorded' && !t.archivedAt) {
    button(actions, '归档', async () => {
      await send({type: 'archive', id: t.id});
      message('已归档，不删除回执。');
    });
  }
  const bodyDetails = el('details', undefined, card);
  bodyDetails.className = 'inline-details';
  el('summary', '查看正文', bodyDetails);
  const pre = el('pre', t.body, bodyDetails);
  pre.className = 'body-text';
  appendEvidence(card, t);

  if (local.annotateNode) card.append(local.annotateNode);
  else {
    const d = el('details', undefined, card);
    d.className = 'inline-details';
    local.annotateNode = d;
    el('summary', '备注与标签', d);
    const note = el('textarea', undefined, d);
    note.rows = 2;
    note.maxLength = 500;
    note.setAttribute('aria-label', '归档备注');
    note.value = t.note ?? '';
    const tags = el('input', undefined, d);
    tags.type = 'text';
    tags.setAttribute('aria-label', '标签（逗号分隔）');
    tags.value = (t.tags ?? []).join(', ');
    button(d, '保存备注与标签', async () => {
      const list = tags.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      await send({type: 'annotate', id: t.id, note: note.value, tags: list});
      message('已保存备注与标签。');
    });
    card.append(d);
  }
  if (t.restoreConflict) {
    const details = el('details', undefined, card);
    details.className = 'inline-details';
    el('summary', `冲突审计记录（${t.restoreConflict.records?.length ?? 0} 条）`, details);
    for (const [i, r] of (t.restoreConflict.records ?? []).entries()) {
      el('p', `记录 ${i + 1}：${STATUS_NAMES[r.status] ?? r.status} · 账号 ${r.account} · 版本 ${r.revision} · ${r.receipt ? '有人工回执' : '无回执'} · ${r.xhs?.attempt ? `执行 ${r.xhs.attempt.stage}/${r.xhs.attempt.result}` : '无执行记录'} · 日志 ${r.log?.length ?? 0} 条`, details).className = 'hint';
    }
  }
  return card;
}

function cardSignature(context, groupKey, t) {
  return JSON.stringify([context, groupKey, canonical(t), canonical(state.profiles.find((p) => p.id === t.accountProfileId) ?? null)]);
}

function ensureCard(t, context, groupKey, builder) {
  const key = `${context}:${t.id}`;
  const signature = cardSignature(context, groupKey, t);
  let card = cards.get(key);
  if (card && card.dataset.signature === signature) return card;
  const focused = card?.contains(document.activeElement) ? document.activeElement : null;
  const focusLabel = focused?.getAttribute('aria-label');
  const focusText = focused?.textContent;
  const next = builder(t);
  next.dataset.id = t.id;
  next.dataset.signature = signature;
  if (card?.isConnected) card.replaceWith(next);
  cards.set(key, next);
  if (focused) {
    const same = [...next.querySelectorAll('button,input,textarea,select,summary')].find((n) => (focusLabel ? n.getAttribute('aria-label') === focusLabel : n.textContent === focusText));
    (same ?? next.querySelector('[data-primary]') ?? next.querySelector('[role="status"]') ?? next).focus();
  }
  return next;
}

function placeList(container, items, context, groupKey, builder) {
  items.forEach((t, index) => {
    const card = ensureCard(t, context, groupKey, builder);
    const current = container.children[index] ?? null;
    if (card !== current) container.insertBefore(card, current);
  });
  while (container.children.length > items.length) container.lastElementChild.remove();
}

// ---------------------------------------------------------------------------
// Main render (incremental, keyed by task signature)
// ---------------------------------------------------------------------------
function render() {
  updateProfiles();
  updateOverview();
  $('capacity').textContent = `待办 ${state.tasks.length}/${MAX_TASKS} · 归档 ${state.archives.length}/${MAX_ARCHIVES} · 待确认任务包 ${state.proposals.length} · ${state.testPaused ? '测试已暂停' : '测试可开始'}`;
  renderPlatformRules();
  renderProposals();

  const isPending = view === 'pending';
  const isHistory = view === 'history';
  $('task-groups').hidden = !isPending;
  $('history-list-wrap').hidden = !isHistory;

  const desiredKeys = new Set();
  const platformFilter = $('filter').value;

  if (isPending) {
    const all = state.tasks.filter((t) => t.status !== 'published_recorded');
    const visible = all.filter((t) => !platformFilter || t.platform === platformFilter);
    const groups = {
      attention: visible.filter((t) => t.status === 'submission_unknown' || t.status === 'ready' || t.restoreConflict),
      active: visible.filter((t) => t.status === 'handed_off' && !t.restoreConflict),
      draft: visible.filter((t) => t.status === 'draft'),
    };
    for (const [key, list] of Object.entries(groups)) {
      $('count-' + key).textContent = String(list.length);
      placeList($(`group-${key}`), list, 'pending', key, buildPendingCard);
      for (const t of list) desiredKeys.add(`pending:${t.id}`);
    }
    const empty = visible.length === 0;
    $('empty-state').hidden = !empty;
    if (empty) $('empty-state').textContent = all.length ? '当前平台筛选下暂无任务。' : '暂无任务。先在设置确认账号，再新建稿件。';
  } else if (isHistory) {
    $('empty-state').hidden = true;
    const platform = $('history-platform').value;
    const status = $('history-status').value;
    const query = $('history-query').value.trim().toLowerCase();
    const from = $('history-from').value;
    const to = $('history-to').value;
    const all = [...state.tasks.filter((t) => t.status === 'published_recorded'), ...state.archives];
    const items = all.filter((t) => {
      if (platform && t.platform !== platform) return false;
      if (status && t.status !== status) return false;
      const stamp = historyTimestamp(t);
      if (from && stamp && stamp.slice(0, 10) < from) return false;
      if (to && stamp && stamp.slice(0, 10) > to) return false;
      if (query) {
        const hay = [t.title, t.body, t.account, t.note, ...(t.tags ?? [])].join('\n').toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    }).sort((a, b) => String(historyTimestamp(b)).localeCompare(String(historyTimestamp(a))));
    const shown = items.slice(0, historyLimit);
    $('history-count').textContent = `共 ${items.length} 条 · 显示 ${shown.length} 条`;
    $('history-empty').hidden = items.length > 0;
    $('history-more').hidden = shown.length >= items.length;
    placeList($('history-list'), shown, 'history', 'history', buildHistoryCard);
    for (const t of shown) desiredKeys.add(`history:${t.id}`);
  }

  for (const [key, node] of cards) {
    if (!desiredKeys.has(key)) {
      node.remove();
      cards.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------
// Account onboarding (XHS)
// ---------------------------------------------------------------------------
async function connect(profileId) {
  if (!(await chrome.permissions.contains({origins: [XHS_ORIGIN]}))) {
    const granted = await chrome.permissions.request({origins: [XHS_ORIGIN]});
    if (!granted) {
      message('尚未允许访问创作中心；可继续人工复制。不会循环请求。');
      return;
    }
  }
  const r = await request({type: 'xhs_tabs'});
  const area = $('onboarding');
  area.replaceChildren();
  const choose = (tab) => {
    onboardTarget = tab;
    area.replaceChildren();
    const box = el('div', undefined, area);
    box.className = 'card-block';
    el('p', `当前页面：${tab.observation.identity.nickname}。请确认这是要使用的账号。个人确认不是平台认证，同名账号可能无法区分。`, box);
    const alias = el('input', undefined, box);
    alias.placeholder = '中文别名（可选）';
    alias.setAttribute('aria-label', '账号别名');
    const wrap = el('label', undefined, box);
    const att = el('input', undefined, wrap);
    att.type = 'checkbox';
    wrap.append(document.createTextNode('我确认当前页面是我要使用的账号'));
    const advanced = el('details', undefined, box);
    advanced.className = 'inline-details';
    el('summary', '高级：严格平台 ID', advanced);
    const strictLabel = el('label', undefined, advanced);
    const strict = el('input', undefined, strictLabel);
    strict.type = 'checkbox';
    strictLabel.append(document.createTextNode('要求页面可见稳定 ID，没有则停止，不自动降级'));
    button(box, '保存账号确认', async () => {
      await send({type: 'profile_connect', tabId: tab.id, url: tab.url, identity: tab.observation.identity, attested: att.checked, alias: alias.value || tab.observation.identity.nickname, strict: strict.checked, profileId});
      area.replaceChildren();
      message('账号已保存；每篇仍须检查并确认内容。');
    }, {primary: true});
  };
  const eligible = r.tabs.filter((t) => t.eligible);
  if (eligible.length === 1) choose(eligible[0]);
  else if (!eligible.length) el('p', '请打开并登录创作中心，进入空白普通图文页，再连接。', area).className = 'card-block';
  else for (const tab of eligible) button(area, `${tab.observation.identity.nickname} · 空白图文 · ${new URL(tab.url).pathname}${new URL(tab.url).search}`, () => choose(tab));
}

function platform() {
  const key = $('platform').value;
  const xhs = key === 'xhs';
  const rule = PLATFORM_RULES[key];
  $('profile-label').hidden = !xhs;
  $('account-label').hidden = xhs;
  const title = $('title').value, body = $('body').value;
  const parts = [];
  if (key === 'xhs') parts.push(`标题 ${title.length}/20`, `正文 ${body.length}/1000 UTF-16`);
  else if (key === 'x') parts.push(`正文保守加权 ${[...body].reduce((s, c) => s + (c.codePointAt(0) > 127 ? 2 : 1), 0)}/280`);
  else if (key === 'weibo') parts.push(`正文 ${[...body].length}/2000`);
  else parts.push(`标题 ${title.length}/200`, `正文 ${body.length}/20000`);
  const over = (key === 'xhs' && (title.length > 20 || body.length > 1000)) || (key === 'x' && [...body].reduce((s, c) => s + (c.codePointAt(0) > 127 ? 2 : 1), 0) > 280) || (key === 'weibo' && [...body].length > 2000) || (['wechat', 'substack'].includes(key) && !title.trim());
  $('budget').textContent = `${rule.label}：${parts.join(' · ')}${over ? ' · 超出或缺少必填项' : ''}`;
  $('budget').className = `budget${over ? ' is-over' : ''}`;
  const holder = $('rule-card');
  holder.replaceChildren();
  el('b', `${rule.label} · ${rule.mode}`, holder);
  holder.append(document.createTextNode(` 必填：${rule.titleRequired ? '标题、正文' : '正文'}；图片：${rule.media}；意图：${rule.intent}。`));
}

// ---------------------------------------------------------------------------
// Adapter health (read-only), error table, restore preview
// ---------------------------------------------------------------------------
let pendingRestore = null;

function renderErrorCodes() {
  const holder = $('error-code-table');
  if (!holder || holder.childElementCount) return;
  for (const [code, description] of Object.entries(ERROR_CODES)) {
    const row = el('div', undefined, holder);
    row.className = 'code-row';
    el('code', code, row);
    el('span', description, row);
  }
}

function renderHealth(health) {
  const holder = $('health-result');
  holder.replaceChildren();
  const ok = health.permission && !(health.warnings ?? []).some((w) => w.code !== 'INFO' && w.code !== 'UNSUPPORTED_PAGE');
  const head = el('div', undefined, holder);
  head.className = 'health-head';
  el('b', health.permission ? (ok ? '只读检查完成：未发现阻断问题' : '只读检查完成：发现需处理项') : '尚未授权创作中心', head);
  el('span', `适配器 ${health.adapterVersion} · ${fmt(health.checkedAt)} · 零写入`, head).className = 'health-meta';
  if (!health.permission) {
    for (const w of health.warnings ?? []) el('p', `${w.message} [${w.code}]`, holder).className = 'health-warning';
    return;
  }
  if (!health.tabs?.length) {
    for (const w of health.warnings ?? []) el('p', `${w.message} [${w.code}]`, holder).className = 'health-warning';
    return;
  }
  for (const tab of health.tabs) {
    const card = el('div', undefined, holder);
    card.className = 'health-tab';
    const top = el('div', undefined, card);
    top.className = 'health-tab-top';
    const pageName = tab.page === 'editor' ? '图文编辑页' : tab.page === 'manager' ? '笔记管理页' : tab.page === 'error' ? '页面检查失败' : '不支持的页面';
    el('span', pageName, top).className = 'badge platform';
    if (tab.identity?.nickname) el('span', `${tab.identity.nickname}${tab.identity.stableId ? ' · 稳定 ID 可见' : ' · 仅昵称'}`, top).className = 'health-account';
    el('span', tab.bindingRequired ? '需本人确认绑定' : '页面稳定 ID 可用于严格绑定', top).className = 'badge';
    const hits = tab.selectorHits ?? {};
    const grid = el('div', undefined, card);
    grid.className = 'health-grid';
    for (const [label, value] of [['标题框', hits.title], ['正文框', hits.body], ['图片预览', hits.image], ['上传控件', hits.file], ['笔记卡片', hits.managerCards]]) {
      if (value === undefined) continue;
      const cell = el('span', undefined, grid);
      cell.className = `health-cell${value === 1 ? ' is-ok' : ''}`;
      el('b', String(value), cell);
      cell.append(` ${label}`);
    }
    if (tab.page === 'editor') el('p', tab.editorEmpty ? ((tab.selectorHits?.title ?? 0) === 0 ? '空页已就绪：标题与正文编辑区将在首次上传图片后加载，可进入预览与确认流程' : '编辑器为空白，可进入预览与确认流程') : '编辑器已有内容，禁止覆盖旧稿', card).className = `health-line${tab.editorEmpty ? '' : ' is-bad'}`;
    if (tab.error) el('p', `${tab.error} [${tab.code ?? 'PAGE_CHANGED'}]`, card).className = 'health-line is-bad';
    for (const w of tab.warnings ?? []) el('p', `${w.message} [${w.code}]`, card).className = `health-line${w.code === 'INFO' ? '' : ' is-bad'}`;
    el('p', tab.url, card).className = 'health-url';
  }
  for (const w of health.warnings ?? []) {
    if (w.code === 'UNSUPPORTED_PAGE' && health.tabs.length) continue;
    el('p', `${w.message} [${w.code}]`, holder).className = 'health-warning';
  }
  if (health.platformDomChangePossible) el('p', '检测到选择器或账号区异常，可能是平台改版；不会自动修复或绕过，请人工核对。', holder).className = 'health-warning';
}

function clearRestorePreview() {
  pendingRestore = null;
  $('restore-preview').replaceChildren();
}

function renderRestorePreview(preview, name) {
  const holder = $('restore-preview');
  holder.replaceChildren();
  const box = el('div', undefined, holder);
  box.className = 'restore-card';
  const hasCapacityWarning = (preview.warnings ?? []).some((w) => /CAPACITY/.test(w.code));
  if (hasCapacityWarning) box.classList.add('has-danger');
  el('h3', `恢复预检 · ${name}`, box);
  el('p', `备份版本 v${preview.backupVersion}。当前未改动任何数据，确认后才会执行恢复。`, box).className = 'hint';
  const grid = el('div', undefined, box);
  grid.className = 'restore-grid';
  for (const [label, value, cls] of [
    ['新增任务', preview.counts.newTasks, ''],
    ['新增归档', preview.counts.newArchives, ''],
    ['未变化', preview.counts.unchanged, ''],
    ['冲突隔离', preview.counts.conflicts, preview.counts.conflicts ? ' is-attention' : ''],
    ['保留本地草稿', preview.counts.keptLocalDrafts, ''],
    ['新增账号', preview.counts.newProfiles, ''],
  ]) {
    const cell = el('span', undefined, grid);
    cell.className = `restore-cell${cls}`;
    el('b', String(value), cell);
    cell.append(` ${label}`);
  }
  for (const w of preview.warnings ?? []) el('p', `${w.message} [${w.code}]`, box).className = `health-warning${/CAPACITY/.test(w.code) ? ' is-danger' : ''}`;
  if (preview.conflicts.length) {
    const details = el('details', undefined, box);
    details.className = 'inline-details';
    el('summary', `查看 ${preview.conflicts.length} 条冲突明细（仅元数据）`, details);
    for (const c of preview.conflicts) el('p', `${PLATFORM_RULES[c.platform]?.label ?? c.platform} · 本地 ${STATUS_NAMES[c.existingStatus] ?? c.existingStatus}${c.existingArchived ? '（归档）' : ''} / 备份 ${STATUS_NAMES[c.incomingStatus] ?? c.incomingStatus}${c.incomingArchived ? '（归档）' : ''}`, details).className = 'hint';
  }
  const row = el('div', undefined, box);
  row.className = 'action-row';
  button(row, '确认恢复', async () => {
    if (!pendingRestore) return;
    const backup = pendingRestore.backup;
    await send({type: 'restore', backup});
    clearRestorePreview();
    message('恢复完成；冲突任务已隔离为未知并保留双方证据，可并排审计后一键处理。');
  }, {primary: true});
  button(row, '取消', () => clearRestorePreview());
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
$('task-form').addEventListener('submit', (event) => {
  event.preventDefault();
  safe(async () => {
    const xhs = $('platform').value === 'xhs';
    const profileId = $('profile').value;
    if (xhs && !profileId) throw new Error('请先在设置连接账号');
    const task = {
      platform: $('platform').value,
      account: xhs ? profileId : $('account').value,
      title: $('title').value,
      body: $('body').value,
      ...(xhs ? {accountProfileId: profileId} : {}),
      testMode: $('test-mode').checked,
    };
    await send(editing ? {type: 'edit', id: editing, task} : {type: 'import', tasks: [task]});
    editing = null;
    $('task-form').reset();
    platform();
    show('pending');
    message('已保存，重复内容不会新增。');
  })();
});

for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => show(b.dataset.view));
$('platform').addEventListener('change', platform);
for (const id of ['title', 'body']) $(id).addEventListener('input', platform);
$('cancel').addEventListener('click', () => { editing = null; $('task-form').reset(); platform(); show('pending'); });
$('filter').addEventListener('change', render);
for (const id of ['history-platform', 'history-status']) $(id).addEventListener('change', () => { historyLimit = 30; render(); });
for (const id of ['history-query', 'history-from', 'history-to']) $(id).addEventListener('input', () => { historyLimit = 30; render(); });
$('history-more').addEventListener('click', () => { historyLimit += 30; render(); });
$('connect').addEventListener('click', safe(() => connect()));
$('open-creator').addEventListener('click', () => chrome.tabs.create({url: EDITORS.xhs, active: true}));
$('refresh').addEventListener('click', safe(async () => { await send({type: 'list'}); await refreshBridgeStatus(); }));
$('bridge-reconnect').addEventListener('click', safe(async () => {
  await refreshBridgeStatus(true);
  message('已尝试重新连接本地桥。');
}));
$('test-resume').addEventListener('click', safe(async () => {
  if (confirm('我已查看测试结果并人工处理测试帖。解除全局暂停不会解除未知任务的账号锁，是否继续？')) await send({type: 'test_resume', reviewed: true});
}));

$('export').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  download(exportBackup(state), `social-publish-backup-v${state.version}.json`);
}));
$('export-result-redacted').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  download(exportResultPackage(state, {redacted: true}), 'social-publish-result-redacted.json');
  message('已导出脱敏结果包。');
}));
$('export-result-full').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  if (!confirm('完整结果包包含标题、正文、账号与链接，确定导出？')) return;
  download(exportResultPackage(state, {redacted: false}), 'social-publish-result-full.json');
  message('已导出完整结果包，请自行保管。');
}));
$('diagnostic').addEventListener('click', () => download(diagnostic(state), 'social-publish-redacted-diagnostic.json'));
$('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch {}
});
$('health-check').addEventListener('click', safe(async () => {
  const b = $('health-check');
  if (b.disabled) return;
  b.disabled = true;
  try {
    const r = await request({type: 'xhs_health'});
    renderHealth(r.health);
  } finally { b.disabled = false; }
}));
$('export-archive-json').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  const data = exportArchiveSummary(state);
  download(data, 'social-publish-archive-summary.json');
  message(`已导出 ${data.count} 条归档摘要（不含正文）。`);
}));
$('export-archive-csv').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  const csv = archiveSummaryCsv(state);
  downloadText(csv, 'social-publish-archive-summary.csv', 'text/csv;charset=utf-8');
  message(`已导出归档摘要 CSV（${Math.max(0, csv.split('\r\n').length - 2)} 条，不含正文）。`);
}));
$('export-conflict-audit').addEventListener('click', safe(async () => {
  await request({type: 'list'});
  const data = exportConflictAudit(state);
  if (!confirm(`冲突审计包包含 ${data.count} 条记录及双方原始私稿、回执链接与日志，确定导出？`)) return;
  download(data, 'social-publish-conflict-audit.json');
  message(`已导出 ${data.count} 条冲突审计记录。`);
}));

for (const id of ['import', 'package-import']) $(id).addEventListener('change', safe(async () => {
  try { await importFiles($(id).files); }
  finally { $(id).value = ''; }
}));

$('restore').addEventListener('change', safe(async () => {
  const f = $('restore').files[0];
  try {
    if (!f) return;
    if (f.size > 5000000) throw new Error('备份文件过大');
    let data;
    try { data = JSON.parse(await f.text()); } catch { throw new Error('备份 JSON 解析失败'); }
    const preview = previewRestore(state, data);
    pendingRestore = {backup: data, name: f.name};
    renderRestorePreview(preview, f.name);
  } catch (error) {
    pendingRestore = null;
    $('restore-preview').replaceChildren();
    throw error;
  } finally {
    $('restore').value = '';
  }
}));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.queue) {
    state = changes.queue.newValue ?? EMPTY();
    scheduleRender();
  }
});

// Initial paint.
initTheme();
renderErrorCodes();
platform();
show('pending');
safe(async () => { await request({type: 'list'}); render(); })();
refreshBridgeStatus();