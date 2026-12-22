import {createStore, MAX_FILE_BYTES, APP_VERSION, ADAPTER_VERSION, ERROR_CODES, errorCodeFor, previewSnapshot, assertWriteAllowed, equal, validateTaskPackage, agentSummary, canonical, PLATFORM_RULES} from './core.js';
import {xhsDOM} from './xhs-dom.js';
import {createAgentFill, AGENT_FILL_ACTIONS} from './agent-fill.js';
import {HISTORY_ACTIONS, HISTORY_TEST_RECORDS, retirementSnapshot, validateRetirementAuthorization} from './history-retirement.js';
import {XHS_ORIGIN, trustedSender, validateTarget, validateBinding} from './xhs-contract.js';
import {NATIVE_HOST, NATIVE_PROTOCOL, configureBridge, connectBridge, reconnectBridge, bridgeStatus} from './native-bridge.js';

const dispatch = createStore(chrome.storage.local);

// Session storage survives worker suspension, but not a browser restart.
async function session() {
  const saved = await chrome.storage.session.get('identitySession');
  if (saved.identitySession) return saved.identitySession;
  const id = crypto.randomUUID();
  await chrome.storage.session.set({identitySession: id});
  return id;
}

chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
let tail = Promise.resolve();

async function dom(tabId, url, command) {
  validateTarget(tabId, url);
  if (!(await chrome.permissions.contains({origins: [XHS_ORIGIN]}))) throw new Error('请先点击授权创作中心');
  const tab = await chrome.tabs.get(tabId);
  if (tab.url !== url || (tab.pendingUrl && tab.pendingUrl !== url)) throw new Error('tab URL 已变化');
  const results = await chrome.scripting.executeScript({target: {tabId, frameIds: [0]}, world: 'ISOLATED', func: xhsDOM, args: [{...command, url}]});
  if (results.length !== 1 || !results[0].result) throw new Error('DOM 回读无确定结果');
  if (results[0].result.ok !== true) {
    const e = new Error(results[0].result.error || 'DOM 操作失败');
    e.sideEffectsPossible = results[0].result.sideEffectsPossible;
    throw e;
  }
  const after = await chrome.tabs.get(tabId);
  if (after.url !== url) throw new Error('操作期间页面跳转，结果未知');
  return results[0].result.value;
}

async function handle(m) {
async function handleHealth() {
  const base = {checkedAt: new Date().toISOString(), adapterVersion: ADAPTER_VERSION, origin: XHS_ORIGIN.replace('/*', ''), readOnly: true};
  if (!(await chrome.permissions.contains({origins: [XHS_ORIGIN]}))) {
    return {state: await dispatch({type: 'list'}), health: {...base, permission: false, tabs: [], warnings: [{code: 'PERMISSION_REQUIRED', message: ERROR_CODES.PERMISSION_REQUIRED}]}};
  }
  const tabs = await chrome.tabs.query({url: XHS_ORIGIN});
  const rows = [], warningMap = new Map();
  const addWarning = (code, suffix = '') => { if (!warningMap.has(code)) warningMap.set(code, `${ERROR_CODES[code] ?? code}${suffix}`); };
  for (const tab of tabs.filter((x) => !x.pendingUrl)) {
    try {
      const h = await dom(tab.id, tab.url, {action: 'health'});
      const warnings = [];
      const warn = (code, detail) => { warnings.push({code, message: detail || ERROR_CODES[code] || code}); addWarning(code); };
      if (h.riskPrompt) warn('RISK_PROMPT', `页面出现风险/验证提示（${h.riskSelectors.map((x) => x.selector).join('、')}）`);
      else if (h.loginPrompt) warn('LOGIN_REQUIRED');
      if (h.page === 'unsupported') warn('UNSUPPORTED_PAGE');
      if (h.page === 'editor') {
        if (h.unknownParams.length) warn('UNSUPPORTED_PAGE', `页面包含未知参数：${h.unknownParams.join('、')}；拒绝写入`);
        const lazyBlank = h.editorEmpty === true && h.selectorHits.file === 1 && h.selectorHits.title === 0 && h.selectorHits.body === 0;
        const missing = [lazyBlank || h.selectorHits.title === 1 ? null : '标题输入框', lazyBlank || h.selectorHits.body === 1 ? null : '正文编辑器', h.selectorHits.file >= 1 ? null : '单图上传控件'].filter(Boolean);
        if (missing.length) warn('PAGE_CHANGED', `未唯一命中：${missing.join('、')}；可能是平台改版，不会自动修复`);
        if (h.editorContent) warn('PAGE_NOT_EMPTY');
        if (!h.identity) warn('PAGE_CHANGED', '未能从可见账号区读取昵称；请确认登录状态');
      }
      if (h.page === 'manager' && h.selectorHits.managerCards === 0) {
        warnings.push({code: 'INFO', message: '未发现笔记卡片（可能当前账号无笔记，或平台改版）；请在管理页查看作品列表'});
      }
      rows.push({id: tab.id, url: h.url, page: h.page, supported: h.supported, identity: h.identity, bindingRequired: h.bindingRequired, editorEmpty: h.editorEmpty, editorContent: h.editorContent, riskPrompt: h.riskPrompt, loginPrompt: h.loginPrompt, unknownParams: h.unknownParams, selectorHits: h.selectorHits, adapterVersion: h.adapterVersion, warnings});
    } catch (error) {
      const code = errorCodeFor(error.message);
      addWarning(code);
      rows.push({id: tab.id, url: tab.url, page: 'error', supported: false, error: error.message, code, warnings: [{code, message: error.message}]});
    }
  }
  if (!rows.length) addWarning('UNSUPPORTED_PAGE', '未找到已打开的创作中心标签页；请手动打开空白普通图文页或笔记管理页');
  return {state: await dispatch({type: 'list'}), health: {...base, permission: true, bindingMode: 'strict_stable_id_or_personal_manual_by_profile', tabs: rows, warnings: [...warningMap.entries()].map(([code, message]) => ({code, message})), platformDomChangePossible: warningMap.has('PAGE_CHANGED')}};
}

  if (m.type === 'xhs_health') return handleHealth();
  if (m.type === 'bridge_status') return {state: await dispatch({type: 'list'}), bridge: bridgeStatus()};
  if (m.type === 'bridge_reconnect') return {state: await dispatch({type: 'list'}), bridge: reconnectBridge()};
  if (m.type === 'profile_connect') {
    const observation = await dom(m.tabId, m.url, {action: 'inspect'});
    if (observation.page !== 'editor' || observation.nonempty) throw new Error('请选择空白普通图文页');
    if (JSON.stringify(m.identity) !== JSON.stringify(observation.identity)) throw new Error('目标账号已变化，请重新确认');
    return {state: await dispatch({...m, type: 'profile_save', sessionId: await session()})};
  }
  if (m.type === 'xhs_prepare') {
    const state = await dispatch({type: 'list'}), t = state.tasks.find((t) => t.id === m.id), p = state.profiles.find((p) => p.id === t?.accountProfileId);
    if (!t || !p || t.revision !== m.revision || p.sessionId !== (await session())) throw new Error('登录上下文无法确认，请在设置重新确认此账号');
    const observed = await dom(m.tabId, m.url, {action: 'inspect'});
    if (observed.page !== 'editor' || observed.nonempty || observed.identity.nickname !== p.nickname || observed.identity.stableId !== p.stableId) throw new Error('目标已变化或存在旧稿，请重新确认账号或新建空白页');
    return {state, observation: observed, preview: previewSnapshot(state, t, m.tabId, m.url)};
  }
  if (m.type === 'xhs_guided_fill') {
    if (m.reviewed !== true) throw new Error('请确认当前账号、稿件和图片');
    const prepared = await handle({...m, type: 'xhs_prepare'});
    if (!m.preview || !equal(m.preview, prepared.preview)) throw new Error('账号配置或预览已变化，请重新检查并预览');
    let state = await dispatch({type: 'list'}), t = state.tasks.find((t) => t.id === m.id), p = state.profiles.find((p) => p.id === t.accountProfileId);
    const b = {preview: m.preview, id: t.id, revision: t.revision, account: t.account, tabId: m.tabId, url: m.url, identity: {nickname: p.nickname, stableId: p.stableId}, bindingMode: p.evidence === 'visible_platform_stable_id' ? 'strict_stable_id' : 'personal_manual', identityEvidence: p.evidence, personalAttested: true, localAccountId: p.id};
    await dispatch({type: 'confirm', id: t.id, revision: t.revision, account: t.account, platform: 'xhs', reviewed: true, preview: m.preview, agentAuthorizationId: m.agentAuthorizationId});
    await handle({...b, type: 'xhs_bind_request'});
    return handle({...b, type: 'xhs_fill', image: m.image});
  }
  if (m.type === 'xhs_open_bound') {
    const state = await dispatch({type: 'list'}), t = state.tasks.find((t) => t.id === m.id);
    if (!t?.xhs?.attempt) throw new Error('没有可确认的原填入现场，请只读核对，不要重新填入');
    let tab;
    try { tab = await chrome.tabs.get(t.xhs.tabId); } catch { throw new Error('原填入标签页已关闭，无法恢复现场；请去管理页只读核对，不会新建或重填'); }
    if (tab.url !== t.xhs.url || tab.pendingUrl) throw new Error('原标签页 URL 已变化，无法确认原现场；请只读核对，不会新建或重填');
    await chrome.tabs.update(tab.id, {active: true});
    await chrome.windows.update(tab.windowId, {focused: true});
    return {state};
  }
  if (m.type === 'xhs_tabs') {
    const tabs = await chrome.tabs.query({url: XHS_ORIGIN});
    const candidates = [];
    for (const t of tabs.filter((t) => !t.pendingUrl)) {
      try {
        const o = await dom(t.id, t.url, {action: 'inspect'});
        candidates.push({id: t.id, url: t.url, observation: o, eligible: o.page === 'editor' && !o.nonempty});
      } catch {
        candidates.push({id: t.id, url: t.url, eligible: false});
      }
    }
    return {state: await dispatch({type: 'list'}), tabs: candidates};
  }
  if (m.type === 'xhs_inspect') return {state: await dispatch({type: 'list'}), observation: await dom(m.tabId, m.url, {action: 'inspect'})};
  if (['xhs_bind_request', 'xhs_fill', 'xhs_readback'].includes(m.type)) {
    const state = await dispatch({type: 'list'}), t = state.tasks.find((t) => t.id === m.id);
    if (!t || t.revision !== m.revision) throw new Error('任务或版本不符');
    if (m.type === 'xhs_bind_request') {
      const observed = await dom(m.tabId, m.url, {action: 'inspect'});
      validateBinding(t, m);
      if (observed.page !== 'editor' || observed.nonempty || JSON.stringify(observed.identity) !== JSON.stringify(m.identity)) throw new Error('账号不符或编辑器非空');
      return {state: await dispatch({...m, type: 'xhs_bind'})};
    }
    if (!t.xhs) throw new Error('请先绑定精确页面与身份');
    if (m.type === 'xhs_readback') {
      validateTarget(m.tabId, m.url);
      if (new URL(m.url).pathname === '/publish/publish' && (m.tabId !== t.xhs.tabId || m.url !== t.xhs.url)) throw new Error('编辑器回读必须使用绑定 tab/URL');
      const observation = await dom(m.tabId, m.url, {action: 'readback', identity: t.xhs.identity, bindingMode: t.xhs.bindingMode, identityEvidence: t.xhs.identityEvidence, personalAttested: t.xhs.personalAttested, title: t.title});
      return {state: await dispatch({type: 'xhs_observation', id: t.id, revision: t.revision, observation}), observation};
    }
    assertWriteAllowed(state, t);
    const b = {preview: m.preview, id: t.id, revision: m.revision, account: m.account, tabId: m.tabId, url: m.url, identity: m.identity, bindingMode: m.bindingMode, identityEvidence: m.identityEvidence, personalAttested: m.personalAttested, localAccountId: m.localAccountId};
    validateBinding(t, b);
    if (t.accountProfileId) {
      const p = state.profiles.find((p) => p.id === t.accountProfileId);
      if (!p || p.sessionId !== (await session()) || p.nickname !== b.identity.nickname || p.stableId !== b.identity.stableId) throw new Error('常用账号上下文失效，请重新确认');
    }
    const before = await dom(b.tabId, b.url, {action: 'inspect'});
    if (before.page !== 'editor' || before.nonempty || JSON.stringify(before.identity) !== JSON.stringify(b.identity)) throw new Error('页面变化或已有内容，尚未写入，请重新检查');
    if (!m.image || !['image/png', 'image/jpeg'].includes(m.image.type) || typeof m.image.data !== 'string' || m.image.data.length > 7000000) throw new Error('图片格式/大小无效');
    const bytes = Uint8Array.from(atob(m.image.data), (c) => c.charCodeAt(0));
    const imageDigest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
    if (t.media && t.media.digest !== imageDigest) throw new Error('图片已变化，请重新检查并确认当前图片');
    // Persist attempt BEFORE any page side effect. Worker interruption cannot permit retry.
    await dispatch({...b, type: 'xhs_begin', imageDigest});
    let uploaded = false;
    try {
      const payload = {action: 'fill', identity: b.identity, bindingMode: b.bindingMode, identityEvidence: b.identityEvidence, personalAttested: b.personalAttested, title: t.title, body: t.body, image: m.image};
      const uploadResult = await dom(b.tabId, b.url, {...payload, phase: 'upload'});
      uploaded = true;
      if (!uploadResult || uploadResult.stage !== 'uploaded_not_submitted' || !uploadResult.baseline || typeof uploadResult.baseline !== 'object') throw new Error('上传结果缺少媒体基线，结果未知；请查看现场并只读核对，不要重复上传');
      // Persist the upload baseline before any text write; text phase must match this exact baseline.
      await dispatch({type: 'xhs_stage', id: t.id, revision: t.revision, stage: 'writing_text', baseline: uploadResult.baseline});
      const observation = await dom(b.tabId, b.url, {...payload, phase: 'text', baseline: uploadResult.baseline});
      await dispatch({type: 'xhs_stage', id: t.id, revision: t.revision, stage: 'readback'});
      return {state: await dispatch({type: 'xhs_result', id: t.id, revision: t.revision, success: true, observation}), observation};
    } catch (error) {
      await dispatch({type: 'xhs_result', id: t.id, revision: t.revision, success: false, definitelyNotWritten: !uploaded && error.sideEffectsPossible === false});
      throw error;
    }
  }
  const allowed = ['list', 'import', 'import_package', 'proposal_accept', 'proposal_discard', 'edit', 'annotate', 'confirm', 'handoff', 'unknown', 'reconcile', 'reconcile_uploaded', 'resolve_conflict', 'receipt', 'restore', 'archive', 'test_resume', 'media', 'profile_move', 'profile_delete'];
  if (!allowed.includes(m.type)) throw new Error('不支持的外部命令');
  return {state: await dispatch(m)};
}

// ---------------------------------------------------------------------------
// Restricted agent actions over the local native bridge.
// Generic state mutation stays forbidden. Explicit delegated XHS single-draft
// actions use a media-bound one-shot controller; preview/readback are private.
// ---------------------------------------------------------------------------

const AGENT_ACTIONS = [...HISTORY_ACTIONS, 'ping', 'capabilities', 'task.package.propose', 'task.package.list', 'result.summary', ...AGENT_FILL_ACTIONS];
const agentFill = createAgentFill({dispatch, handle, session});
const AGENT_PROTOCOL = 'spa-agent/1';
const FORBIDDEN_ACTIONS = ['task.import', 'task.confirm', 'task.handoff', 'task.fill', 'task.receipt', 'task.reconcile', 'task.restore', 'task.archive', 'conflict.resolve', 'settings.change'];
const agentHits = [];
const proposeHits = [];
let lastAgentError = null;
let retirementPermit = null;

function rateLimited(hits, limit, windowMs) {
  const now = Date.now();
  while (hits.length && now - hits[0] > windowMs) hits.shift();
  if (hits.length >= limit) return true;
  hits.push(now);
  return false;
}

const agentFail = (base, code, what, next) => ({...base, ok: false, code, problem: {what, possibleWrite: false, next}});

async function handleAgentRequest(message) {
  const base = {protocol: AGENT_PROTOCOL, requestId: typeof message?.requestId === 'string' ? message.requestId.slice(0, 128) : ''};
  if (rateLimited(agentHits, 60, 60000)) return agentFail(base, 'RATE_LIMITED', '原生桥请求过于频繁', '等待一分钟后再试');
  if (message?.protocol !== base.protocol) return agentFail(base, 'UNSUPPORTED_PROTOCOL', '调用协议版本不受支持', '升级插件与 CLI 到 0.6.0');
  const action = message?.action;
  const params = message?.params ?? {};
  if (typeof action !== 'string' || !AGENT_ACTIONS.includes(action)) {
    lastAgentError = {action: String(action).slice(0, 40), code: 'FORBIDDEN_ACTION'};
    return agentFail(base, 'FORBIDDEN_ACTION', '该动作不在受限调用白名单内', '只允许准备/查看任务包与只读结果摘要；其他动作请由用户在侧栏操作');
  }
  if (!params || typeof params !== 'object' || Array.isArray(params)) return agentFail(base, 'INVALID_REQUEST', '参数必须是对象', '查看 docs/protocol/agent-protocol-v1.md');
  try {
    if (action === 'xhs.history.prepare') {
      if (Object.keys(params).some(k => k !== 'authorization')) throw Error('清理参数无效');
      const authorization = validateRetirementAuthorization(params.authorization);
      const snapshot = retirementSnapshot(await dispatch({type:'list'}));
      retirementPermit = {id:crypto.randomUUID(),snapshot,authorization,at:Date.now()};
      return {...base,ok:true,code:'OK',planId:retirementPermit.id,backupPayload:{format:'social-publish-backup',version:1,state:snapshot.state},records:[...snapshot.state.tasks,...snapshot.state.archives].filter(t => Object.hasOwn(HISTORY_TEST_RECORDS,t.id)).map(t => ({id:t.id,revision:t.revision,title:t.title}))};
    }
    if (action === 'xhs.history.retire') {
      if (Object.keys(params).some(k => !['planId','_hostBackup'].includes(k)) || !retirementPermit || params.planId !== retirementPermit.id || Date.now()-retirementPermit.at>300000) throw Error('清理计划失效；重新生成并备份');
      const permit = retirementPermit; retirementPermit = null;
      const state = await dispatch({type:'history_retire',snapshot:permit.snapshot,authorization:permit.authorization,backup:params._hostBackup});
      return {...base,ok:true,code:'OK',retiredCount:state.retirements.length,remoteStatus:'remote_status_unknown'};
    }
    if (AGENT_FILL_ACTIONS.includes(action)) return {...base, ok: true, code: 'OK', ...await agentFill(action, params)};
    if (action === 'ping') return {...base, ok: true, code: 'OK', extensionVersion: APP_VERSION, host: NATIVE_HOST};
    if (action === 'capabilities') {
      return {...base, ok: true, code: 'OK', extensionVersion: APP_VERSION, host: NATIVE_HOST, actions: AGENT_ACTIONS.filter((a) => a !== 'ping'), forbidden: FORBIDDEN_ACTIONS, capabilities: {autoSubmit: false, platformApi: false, network: false}, adapterVersion: ADAPTER_VERSION, errorCodes: Object.keys(ERROR_CODES), userApprovalRequired: ['task.import'], platforms: PLATFORM_RULES};
    }
    if (action === 'task.package.list') {
      const state = await dispatch({type: 'list'});
      return {...base, ok: true, code: 'OK', proposals: state.proposals.map((p) => ({id: p.id, createdAt: p.createdAt, producer: p.package.producer, taskCount: p.package.tasks.length, platforms: [...new Set(p.package.tasks.map((t) => t.platform))]}))};
    }
    if (action === 'result.summary') {
      const state = await dispatch({type: 'list'});
      return {...base, ok: true, code: 'OK', summary: agentSummary(state)};
    }
    // task.package.propose
    if (rateLimited(proposeHits, 10, 60000)) return agentFail(base, 'RATE_LIMITED', '任务包提案过于频繁', '等待一分钟后再试');
    if (Object.keys(params).some((k) => k !== 'package')) return agentFail(base, 'INVALID_REQUEST', '仅接受 package 参数', '参考示例任务包');
    if (JSON.stringify(params.package ?? null).length > MAX_FILE_BYTES) return agentFail(base, 'PACKAGE_TOO_LARGE', '任务包超过 512000 字节', '拆分任务包后重试');
    let pkg;
    try { pkg = validateTaskPackage(params.package); }
    catch (error) { return agentFail(base, 'INVALID_PACKAGE', error.message, '修正任务包字段后重试，或由用户手动创建'); }
    if (pkg.tasks.some((t) => t.images.length)) return agentFail(base, 'IMAGES_REQUIRE_PANEL_IMPORT', '含图片的任务包不能通过原生桥直接提案', '请由用户在侧栏导入任务包并同时选择对应图片文件');
    const proposalId = crypto.randomUUID();
    const state = await dispatch({type: 'proposal_add', id: proposalId, package: params.package});
    const key = JSON.stringify(canonical(pkg.tasks));
    const saved = state.proposals.find((p) => JSON.stringify(canonical(p.package.tasks)) === key);
    return {...base, ok: true, code: 'OK', proposalId: saved?.id ?? proposalId, duplicate: !!saved && saved.id !== proposalId, taskCount: pkg.tasks.length, requiresUserApproval: true, next: '请在插件侧栏“待发布”中核对任务包并点击“导入为草稿”'};
  } catch (error) {
    lastAgentError = {action, code: 'INTERNAL', message: String(error?.message ?? error).slice(0, 200)};
    const failure = agentFail(base, 'INTERNAL', error?.message ?? '内部错误', '停止；在侧栏检查现场与执行记录，未知不得重试');
    if (['xhs.draft.fill','xhs.history.retire'].includes(action)) failure.problem.possibleWrite = true;
    return failure;
  }
}

configureBridge((message) => {
  const run = tail.then(() => handleAgentRequest(message));
  tail = run.catch(() => {});
  return run;
});
connectBridge();
chrome.runtime.onStartup?.addListener(() => connectBridge(true));
chrome.runtime.onInstalled?.addListener(() => connectBridge(true));

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!trustedSender(sender, chrome.runtime)) return false;
  if (!m || typeof m !== 'object') { reply({ok: false, error: '请求无效'}); return false; }
  const limit = ['xhs_fill', 'xhs_guided_fill'].includes(m.type) ? 7100000 : m.type === 'restore' ? 5000000 : m.type === 'import_package' ? 600000 : MAX_FILE_BYTES;
  if (JSON.stringify(m).length > limit) { reply({ok: false, error: '请求过大或无效'}); return false; }
  connectBridge();
  const run = tail.then(() => handle(m));
  tail = run.catch(() => {});
  run.then((result) => reply({ok: true, ...result}), async (error) => {
    let possible = true;
    try { const s = await dispatch({type: 'list'}); possible = !!s.tasks.find((t) => t.id === m.id)?.xhs?.attempt; } catch {}
    const code = possible ? 'RESULT_UNKNOWN' : errorCodeFor(error.message);
    reply({ok: false, error: error.message, problem: {code, stage: possible ? '现场对账' : '写入前检查', what: error.message, possibleWrite: possible, next: ERROR_CODES[code] ?? (possible ? '查看创作中心现场并只读核验；不要重复上传' : '处理提示后重新检查，或使用人工复制')}});
  });
  return true;
});