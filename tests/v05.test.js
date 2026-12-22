import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  emptyState, reduce, exportBackup, previewRestore, previewReceipt, validateReceipt,
  exportArchiveSummary, archiveSummaryCsv, exportConflictAudit, diagnostic,
  exportResultPackage, agentSummary, errorCodeFor, ERROR_CODES, ADAPTER_VERSION,
} from '../extension/core.js';

let seq = 0;
const env = {id: () => `v05-${++seq}`, now: () => '2026-12-21T00:00:00Z'};
const profile = (alias, nickname, stableId) => ({type: 'profile_save', identity: {nickname, stableId}, alias, attested: true, sessionId: 's'});

function makePublished(s, title, body) {
  s = reduce(s, {type: 'import', tasks: [{platform: 'x', account: 'demo_account', title, body}]}, env);
  const t = s.tasks.at(-1);
  const cc = {id: t.id, platform: 'x', account: 'demo_account', revision: t.revision};
  s = reduce(s, {type: 'confirm', ...cc, reviewed: true}, env);
  s = reduce(s, {type: 'handoff', ...cc}, env);
  s = reduce(s, {type: 'receipt', id: t.id, account: 'demo_account', url: `https://x.com/demo_account/status/${9000 + seq}`, attested: true}, env);
  return {s, id: t.id};
}

function makeConflict() {
  const {s, id} = makePublished(emptyState(), '冲突标题', '冲突私密正文');
  const incoming = JSON.parse(JSON.stringify(exportBackup(s)));
  const remote = incoming.state.tasks.find((x) => x.id === id);
  remote.status = 'published_recorded';
  remote.receipt = {url: 'https://x.com/demo_account/status/777', account: 'demo_account', recordedAt: '2026-12-21T00:00:00Z', verification: 'user_recorded_not_remotely_verified'};
  remote.log.push({at: '2026-12-21T00:00:00Z', event: 'incoming-receipt'});
  const local = JSON.parse(JSON.stringify(exportBackup(s).state));
  const localTask = local.tasks.find((x) => x.id === id);
  localTask.status = 'handed_off';
  delete localTask.receipt;
  return {local, incoming};
}

test('previewReceipt is read-only and matches validateReceipt rules', () => {
  const t = {platform: 'x', account: 'demo_account'};
  assert.equal(previewReceipt(t, '', t.account).ok, false);
  assert.equal(previewReceipt(t, 'https://x.com/demo_account/status/123', t.account).ok, true);
  assert.equal(previewReceipt(t, 'https://x.com/other/status/123', t.account).ok, false);
  assert.equal(previewReceipt(t, 'https://x.com/demo_account/status/123', 'other').ok, false);
  assert.equal(previewReceipt(t, 'http://x.com/demo_account/status/123', t.account).code, 'RECEIPT_INVALID');
  assert.equal(validateReceipt(t, 'https://x.com/demo_account/status/123', t.account), 'https://x.com/demo_account/status/123');
});

test('restore preview summarizes without mutating; backup with tasks and archives counts correctly', () => {
  let {s, id} = makePublished(emptyState(), '归档任务', '正文 A');
  s = reduce(s, {type: 'archive', id}, env);
  s = reduce(s, {type: 'import', tasks: [{platform: 'x', account: 'demo_account', title: '待办任务', body: '正文 B'}]}, env);
  const backup = exportBackup(s);
  const target = emptyState();
  const before = JSON.stringify(target);
  const p = previewRestore(target, backup);
  assert.equal(p.counts.newTasks, 1);
  assert.equal(p.counts.newArchives, 1);
  assert.equal(p.counts.conflicts, 0);
  assert.equal(JSON.stringify(target), before);
  assert.equal(p.warnings.length, 0);
  const restored = reduce(target, {type: 'restore', backup}, env);
  assert.equal(restored.tasks.length, 1);
  assert.equal(restored.archives.length, 1);
});

test('restore preview detects conflicts and kept local drafts and flags capacity', () => {
  const {local, incoming} = makeConflict();
  const id = local.tasks[0].id;
  const p = previewRestore(local, incoming);
  assert.equal(p.counts.conflicts, 1);
  assert.equal(p.conflicts[0].id, id);
  assert.ok(p.warnings.some((w) => w.code === 'RESTORE_CONFLICT'));
  assert.equal(local.tasks[0].status, 'handed_off');

  let s = reduce(emptyState(), {type: 'import', tasks: [{platform: 'x', account: 'demo_account', title: '草稿', body: '本地版本'}]}, env);
  const taskId = s.tasks[0].id;
  const backup = exportBackup(s);
  backup.state.tasks[0].body = '备份版本';
  const q = previewRestore(s, backup);
  assert.equal(q.counts.keptLocalDrafts, 1);
  assert.equal(q.counts.conflicts, 0);
  assert.equal(s.tasks[0].body, '本地版本');
  assert.ok(taskId);
});

test('profile reorder and delete only unused profiles; deleting referenced profile rejected', () => {
  let s = reduce(emptyState(), profile('主号', '账号一', 'aaa111'), env);
  s = reduce(s, profile('副号', '账号二', 'bbb222'), env);
  assert.deepEqual(s.profiles.map((p) => p.alias), ['主号', '副号']);
  const second = s.profiles[1].id, first = s.profiles[0].id;
  s = reduce(s, {type: 'profile_move', id: second, direction: -1}, env);
  assert.deepEqual(s.profiles.map((p) => p.alias), ['副号', '主号']);
  s = reduce(s, {type: 'profile_move', id: second, direction: 1}, env);
  assert.deepEqual(s.profiles.map((p) => p.alias), ['主号', '副号']);
  s = reduce(s, {type: 'profile_move', id: second, direction: -1}, env);
  assert.deepEqual(s.profiles.map((p) => p.alias), ['副号', '主号']);
  s = reduce(s, {type: 'profile_delete', id: second}, env);
  assert.deepEqual(s.profiles.map((p) => p.alias), ['主号']);
  s = reduce(s, {type: 'import', tasks: [{platform: 'xhs', account: first, accountProfileId: first, title: '标题', body: '正文'}]}, env);
  assert.throws(() => reduce(s, {type: 'profile_delete', id: first}, env), /引用/);
});

test('archive summary JSON/CSV omits body, handles tags and neutralizes formulas', () => {
  let {s, id} = makePublished(emptyState(), '=SUM(1,1)', '秘密正文不应导出');
  s = reduce(s, {type: 'archive', id}, env);
  s = reduce(s, {type: 'annotate', id, note: '备注含"引号"', tags: ['复盘', '春季']}, env);
  const json = exportArchiveSummary(s);
  assert.equal(json.format, 'social-publish-archive-summary');
  assert.equal(json.version, 1);
  assert.equal(json.count, 1);
  assert.equal(json.rows[0].title, '=SUM(1,1)');
  assert.equal(json.rows[0].archived, true);
  assert.equal(JSON.stringify(json).includes('秘密正文不应导出'), false);
  const csv = archiveSummaryCsv(s);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"'=SUM\(1,1\)"/);
  assert.match(csv, /备注含""引号""/);
  assert.match(csv, /复盘、春季/);
  assert.equal(csv.includes('秘密正文不应导出'), false);
});

test('conflict audit export preserves both sides before and after one-click archive', () => {
  const {local, incoming} = makeConflict();
  const merged = reduce(local, {type: 'restore', backup: incoming}, env);
  const t = merged.tasks[0];
  const first = exportConflictAudit(merged);
  assert.equal(first.format, 'social-publish-conflict-audit');
  assert.equal(first.count, 1);
  assert.equal(first.items[0].restoreConflict.records.length, 2);
  assert.ok(first.items[0].log.length >= 1);
  const archived = reduce(merged, {type: 'resolve_conflict', id: t.id, choice: 'archive', acknowledged: true, account: t.account}, env);
  const second = exportConflictAudit(archived);
  assert.equal(second.count, 1);
  assert.equal(second.items[0].archived, true);
  assert.equal(second.items[0].conflictResolution.choice, 'archive');
  assert.equal(second.items[0].conflictResolution.records.length, 2);
  assert.equal(exportConflictAudit(emptyState()).count, 0);
});

test('diagnostics expose adapter version and fixed error codes without secrets', () => {
  const {s} = makePublished(emptyState(), '检查标题', '检查正文');
  const d = diagnostic(s);
  assert.equal(d.adapterVersion, ADAPTER_VERSION);
  assert.ok(d.errorCodes.includes('MEDIA_BASELINE_CHANGED'));
  assert.ok(d.errorCodes.includes('UNKNOWN_KEEP_LOCK'));
  assert.equal(Object.keys(ERROR_CODES).length, d.errorCodes.length);
  assert.equal(exportResultPackage(s).adapterVersion, ADAPTER_VERSION);
  assert.equal(agentSummary(s).adapterVersion, ADAPTER_VERSION);
  assert.equal(errorCodeFor('平台要求本人登录、验证或处理风险提示'), 'RISK_PROMPT');
  assert.equal(errorCodeFor('编辑器非空或已有图片，禁止覆盖'), 'PAGE_NOT_EMPTY');
  assert.equal(errorCodeFor('上传文件已变化，禁止继续写入'), 'MEDIA_BASELINE_CHANGED');
  assert.equal(errorCodeFor('页面结构不唯一或不可见：x'), 'UNSUPPORTED_PAGE');
  assert.equal(JSON.stringify(d).includes('检查正文'), false);
});

test('MCP stdio server lists only read/propose tools and validates packages locally', () => {
  const pkg = {format: 'social-publish-task-package', version: 1, producer: {tool: 'test', version: '1'}, tasks: [{platform: 'x', account: 'demo_account', title: '标题', body: '正文'}]};
  const imagePkg = {format: 'social-publish-task-package', version: 1, producer: {tool: 'test', version: '1'}, tasks: [{platform: 'x', account: 'demo_account', title: '图', body: '文', images: [{name: 'a.png'}]}]};
  const lines = [
    {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18'}},
    {jsonrpc: '2.0', method: 'notifications/initialized'},
    {jsonrpc: '2.0', id: 2, method: 'tools/list'},
    {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'spa_validate_package', arguments: {package: pkg}}},
    {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'spa_validate_package', arguments: {package: {bad: true}}}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'spa_propose_package', arguments: {package: imagePkg}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'task.import', arguments: {}}},
  ];
  const run = spawnSync(process.execPath, ['tools/spa-mcp.mjs'], {input: lines.map((x) => JSON.stringify(x)).join('\n') + '\n', encoding: 'utf8', cwd: process.cwd()});
  assert.equal(run.status, 0, run.stderr);
  const out = run.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(out.length, 6); // notification produces no response
  const byId = Object.fromEntries(out.map((r) => [r.id, r]));
  assert.equal(byId[1].result.serverInfo.version, '0.6.0');
  const names = byId[2].result.tools.map((t) => t.name);
  assert.deepEqual(names, ['spa_capabilities', 'spa_list_proposals', 'spa_read_summary', 'spa_validate_package', 'spa_propose_package']);
  for (const forbidden of ['task.import', 'task.confirm', 'task.handoff', 'conflict.resolve', 'publish']) assert.equal(names.some((n) => n.includes(forbidden)), false);
  assert.equal(JSON.parse(byId[3].result.content[0].text).ok, true);
  assert.equal(JSON.parse(byId[4].result.content[0].text).code, 'INVALID_PACKAGE');
  assert.equal(byId[4].result.isError, true);
  assert.equal(JSON.parse(byId[5].result.content[0].text).code, 'IMAGES_REQUIRE_PANEL_IMPORT');
  assert.equal(byId[6].error.code, -32602);
});
