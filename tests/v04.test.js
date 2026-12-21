import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, reduce, createStore, migrateState, exportBackup, restoreBackup,
  validateTaskPackage, agentSummary, exportResultPackage, diagnostic, canonical,
  MAX_TASKS, MAX_ARCHIVES,
} from '../extension/core.js';

let seq = 0;
const env = {id: () => `v04-${++seq}`, now: () => '2026-12-21T00:00:00Z'};
const url = 'https://creator.xiaohongshu.com/publish/publish';
const image = {name: 'cover.png', digest: 'b'.repeat(64), type: 'image/png', width: 1080, height: 1440, size: 1234};

function withProfile(alias = '主号', stableId = 'same_123', nickname = '合成账号') {
  return reduce(emptyState(), {type: 'profile_save', identity: {nickname, stableId}, alias, attested: true, sessionId: 'session'}, env);
}

function pkg(tasks, extra = {}) {
  return {format: 'social-publish-task-package', version: 1, packageId: 'pkg-01', producer: {tool: 'opencode', version: '1.2.0'}, tasks, ...extra};
}

function xTask(overrides = {}) {
  return {platform: 'x', account: 'demo_account', title: '合成标题', body: '合成正文', ...overrides};
}

test('schema v4: v3 state migrates with proposals; v3 backup restores; atomic migration saves v3 backup', async () => {
  assert.equal(emptyState().version, 4);
  assert.deepEqual(emptyState().proposals, []);
  const s4 = reduce(withProfile(), {type: 'import', tasks: [xTask()]}, env);
  const v3 = {...structuredClone(s4), version: 3};
  delete v3.proposals;
  const migrated = migrateState(v3);
  assert.equal(migrated.version, 4);
  assert.deepEqual(migrated.proposals, []);
  const backup = {format: 'social-publish-backup', version: 1, state: v3};
  const restored = restoreBackup(emptyState(), backup);
  assert.equal(restored.version, 4);
  assert.equal(restored.tasks[0].title, '合成标题');

  const original = {version: 3, tasks: [], profiles: [], archives: [], testPaused: false};
  let data = {queue: original};
  const storage = {get: async () => structuredClone(data), set: async (v) => { data = {...data, ...structuredClone(v)}; }};
  const store = createStore(storage, env);
  const list = await store({type: 'list'});
  assert.equal(list.version, 4);
  assert.deepEqual(data.migrationBackupV3, original);
  assert.equal(data.queue.version, 4);
});

test('task package validation rejects control fields, unknown keys, prototype pollution and bad limits', () => {
  const valid = validateTaskPackage(pkg([xTask({clientTaskId: 'c-1', tags: ['a', 'b']})]));
  assert.equal(valid.format, 'social-publish-task-package');
  assert.equal(valid.tasks[0].clientTaskId, 'c-1');
  assert.deepEqual(valid.tasks[0].tags, ['a', 'b']);
  assert.equal(validateTaskPackage(pkg([{platform: 'xhs', profile: '主号', title: '标题', body: '正文'}])).tasks[0].profile, '主号');

  const rawProto = JSON.parse('{"format":"social-publish-task-package","version":1,"tasks":[{"platform":"x","account":"demo","body":"hi","__proto__":{"polluted":true}}]}');
  assert.throws(() => validateTaskPackage(rawProto), /不支持字段/);
  assert.equal({}.polluted, undefined);

  const bad = [
    null, [], {},
    pkg([xTask({status: 'published_recorded'})]),
    pkg([xTask({id: 'injected'})]),
    pkg([xTask({testMode: true})]),
    pkg([xTask({receipt: null})]),
    pkg([xTask({unknown: 1})]),
    {...pkg([xTask()]), status: 'ready'},
    {...pkg([xTask()]), version: 2},
    {...pkg([xTask()]), format: 'other'},
    {...pkg([xTask()]), packageId: 'bad id'},
    {...pkg([xTask()]), producer: {tool: 'a', extra: 1}},
    pkg([]),
    pkg(Array.from({length: MAX_TASKS + 1}, () => xTask({body: Math.random().toString()}))),
    pkg([xTask({account: 'bad/path'})]),
    pkg([xTask({profile: '主号'})]),
    pkg([{platform: 'xhs', title: 'a', body: 'b'}]),
    pkg([{platform: 'xhs', profile: '主号', accountProfileId: 'x', title: 'a', body: 'b'}]),
    pkg([xTask({tags: ['a']})].map((t) => ({...t, tags: Array(11).fill('a')}))),
    pkg([xTask({images: [image, image]})]),
    pkg([xTask({images: [{name: 'a.png', extra: 1}]})]),
    pkg([xTask({images: [{name: ''}]})]),
    pkg([xTask({images: [image].map((i) => ({...i, digest: 'XYZ'}))})]),
    pkg([xTask({images: [image].map((i) => ({...i, type: 'image/gif'}))})]),
    pkg([xTask({images: [image].map((i) => ({...i, width: 20000, height: 20000}))})]),
    pkg([xTask({images: [image].map((i) => ({...i, size: 5 * 1024 * 1024 + 1}))})]),
  ];
  for (const item of bad) assert.throws(() => validateTaskPackage(item));
});

test('import_package resolves unique XHS profile by alias/nickname/stableId/id, skips duplicates, stores metadata and media atomically', () => {
  let s = withProfile();
  const profile = s.profiles[0];
  for (const ref of ['主号', '合成账号', 'SAME_123', profile.id]) {
    const out = reduce(s, {type: 'import_package', package: pkg([{platform: 'xhs', profile: ref, clientTaskId: `c-${ref}`, title: '标题', body: `正文${ref}`, tags: ['标签'], images: [{name: image.name, digest: image.digest, type: image.type, width: image.width, height: image.height, size: image.size}]}])}, env);
    const t = out.tasks.at(-1);
    assert.equal(t.account, profile.id);
    assert.equal(t.accountProfileId, profile.id);
    assert.equal(t.platformAccountId, 'same_123');
    assert.deepEqual(t.tags, ['标签']);
    assert.deepEqual(t.media, {digest: image.digest, type: image.type, width: image.width, height: image.height, size: image.size, name: image.name});
    assert.equal(t.source.tool, 'opencode');
    assert.equal(t.source.version, '1.2.0');
    assert.equal(t.source.packageId, 'pkg-01');
  }
  // Duplicates by canonical content signature are skipped; xhs profile is the only binding field change.
  const before = s.tasks.length;
  const dupPkg = pkg([{platform: 'xhs', profile: '主号', title: '标题', body: '正文主号'}]);
  s = reduce(s, {type: 'import_package', package: dupPkg}, env);
  assert.equal(s.tasks.length, before + 1);
  const again = reduce(s, {type: 'import_package', package: dupPkg}, env);
  assert.equal(again.tasks.length, s.tasks.length);
});

test('import_package is atomic on unknown/ambiguous account and missing image metadata', () => {
  const s = withProfile();
  const base = s.tasks.length;
  for (const ref of ['不存在', '']) {
    assert.throws(() => reduce(s, {type: 'import_package', package: pkg([{platform: 'xhs', profile: ref, title: 'a', body: 'b'}])}, env));
  }
  const two = reduce(s, {type: 'profile_save', identity: {nickname: '合成账号', stableId: 'other_123'}, alias: '重名', attested: true, sessionId: 'session'}, env);
  const amb = reduce(two, {type: 'profile_save', identity: {nickname: '合成账号B', stableId: 'other_456'}, alias: '重名', attested: true, sessionId: 'session'}, env);
  assert.throws(() => reduce(amb, {type: 'import_package', package: pkg([{platform: 'xhs', profile: '重名', title: 'a', body: 'b'}])}, env), /多个/);
  const missingMeta = pkg([{platform: 'xhs', profile: '主号', title: 'a', body: 'b', images: [{name: 'cover.png'}]}]);
  assert.throws(() => reduce(s, {type: 'import_package', package: missingMeta}, env), /图片缺少摘要/);
  // One invalid task rejects the whole package.
  const mixed = pkg([xTask(), {platform: 'xhs', profile: '不存在', title: 't', body: 'b'}]);
  assert.throws(() => reduce(s, {type: 'import_package', package: mixed}, env));
  assert.equal(s.tasks.length, base);
});

test('task package bridge proposals: idempotent, capped, text-only, and accepted atomically', () => {
  let s = withProfile();
  const id = 'proposal-0001';
  s = reduce(s, {type: 'proposal_add', id, package: pkg([{platform: 'xhs', profile: '主号', title: '提案标题', body: '提案正文'}])}, env);
  assert.equal(s.proposals.length, 1);
  const same = reduce(s, {type: 'proposal_add', id: 'proposal-0002', package: pkg([{platform: 'xhs', profile: '主号', title: '提案标题', body: '提案正文'}])}, env);
  assert.equal(same.proposals.length, 1);
  assert.equal(same.proposals[0].id, id);
  assert.throws(() => reduce(s, {type: 'proposal_add', id: 'proposal-0003', package: pkg([{platform: 'xhs', profile: '主号', title: '图', body: 'b', images: [image]}])}, env), /侧栏/);
  for (let i = 2; i <= 5; i++) s = reduce(s, {type: 'proposal_add', id: `proposal-000${i}`, package: pkg([xTask({body: `正文${i}`})])}, env);
  assert.equal(s.proposals.length, 5);
  assert.throws(() => reduce(s, {type: 'proposal_add', id: 'proposal-0006', package: pkg([xTask({body: '第六条'})])}, env), /上限/);

  const accepted = reduce(s, {type: 'proposal_accept', id}, env);
  assert.equal(accepted.proposals.length, 4);
  assert.equal(accepted.tasks.length, 1);
  assert.equal(accepted.tasks[0].accountProfileId, accepted.profiles[0].id);

  // Failed import keeps the proposal intact (atomic).
  const bad = reduce(withProfile(), {type: 'proposal_add', id: 'proposal-bad1', package: pkg([{platform: 'xhs', profile: '主号', title: 't', body: 'b'}])}, env);
  const badCopy = structuredClone(bad);
  badCopy.profiles = [];
  assert.throws(() => reduce(badCopy, {type: 'proposal_accept', id: 'proposal-bad1'}, env), /未找到/);
  assert.equal(badCopy.proposals.length, 1);
  assert.equal(bad.proposals.length, 1);

  const discarded = reduce(s, {type: 'proposal_discard', id: 'proposal-0002'}, env);
  assert.equal(discarded.proposals.length, 4);
  assert.throws(() => reduce(discarded, {type: 'proposal_discard', id: 'proposal-missing'}, env));
});

function conflictState(localStatus, incomingStatus, opts = {}) {
  let local = reduce(emptyState(), {type: 'import', tasks: [xTask({body: '冲突正文'})]}, env);
  local.tasks[0].id = 'same-id';
  local.tasks[0].status = localStatus;
  local.tasks[0].log = [{at: '2026-01-01', event: 'local'}];
  if (opts.localReceipt) local.tasks[0].receipt = {url: 'https://x.com/demo_account/status/111', account: 'demo_account', recordedAt: '2026-01-01', verification: 'user_recorded_not_remotely_verified'};
  let incoming = structuredClone(local);
  incoming.tasks[0].status = incomingStatus;
  incoming.tasks[0].log = [{at: '2026-01-02', event: 'incoming'}];
  if (incomingStatus === 'published_recorded') incoming.tasks[0].receipt = {url: 'https://x.com/demo_account/status/222', account: 'demo_account', recordedAt: '2026-01-02', verification: 'user_recorded_not_remotely_verified'};
  else delete incoming.tasks[0].receipt;
  return restoreBackup(local, exportBackup(incoming));
}

test('resolve_conflict: one-step draft requires explicit attestation and preserves both records in audit', () => {
  const s = conflictState('handed_off', 'published_recorded', {localReceipt: true});
  const t = s.tasks[0];
  assert.ok(t.restoreConflict);
  const cmd = {type: 'resolve_conflict', id: t.id, choice: 'draft', acknowledged: true, account: 'demo_account', notPublished: true, statement: '我已在目标账号核查，确认此稿未发布', note: '已在目标账号主页与草稿箱核对未见该稿'};
  for (const bad of [{acknowledged: false}, {account: 'other'}, {notPublished: false}, {statement: '不确定'}, {note: '太短'}, {choice: 'magic'}]) {
    assert.throws(() => reduce(s, {...cmd, ...bad}, env));
    assert.ok(s.tasks[0].restoreConflict);
  }
  const out = reduce(s, cmd, env);
  const next = out.tasks[0];
  assert.equal(next.status, 'draft');
  assert.equal(next.revision, t.revision + 1);
  assert.equal(next.restoreConflict, undefined);
  assert.equal(next.receipt, undefined);
  assert.equal(next.confirmation, null);
  assert.equal(next.conflictResolution.choice, 'draft');
  assert.equal(next.conflictResolution.note, cmd.note);
  assert.equal(next.conflictResolution.records.length, 2);
  assert.ok(next.log.at(-1).event.startsWith('restore_conflict_resolved_draft'));
  assert.equal(migrateState(out).tasks[0].status, 'draft');
});

test('resolve_conflict: published requires strict receipt URL; archive moves to audit-only archives', () => {
  const s = conflictState('handed_off', 'published_recorded');
  const t = s.tasks[0];
  const base = {type: 'resolve_conflict', id: t.id, acknowledged: true, account: 'demo_account'};
  assert.throws(() => reduce(s, {...base, choice: 'published', statement: '错误声明', url: 'https://x.com/demo_account/status/333'}, env));
  assert.throws(() => reduce(s, {...base, choice: 'published', statement: '我已人工核对远端账号与完整正文', url: 'https://evil.example/demo_account/status/333'}, env));
  const published = reduce(s, {...base, choice: 'published', statement: '我已人工核对远端账号与完整正文', url: 'https://x.com/demo_account/status/333'}, env);
  assert.equal(published.tasks[0].status, 'published_recorded');
  assert.equal(published.tasks[0].receipt.verification, 'user_recorded_not_remotely_verified');
  assert.equal(published.tasks[0].restoreConflict, undefined);
  assert.equal(published.tasks[0].conflictResolution.records.length, 2);

  const archived = reduce(s, {...base, choice: 'archive'}, env);
  assert.equal(archived.tasks.length, 0);
  assert.equal(archived.archives.length, 1);
  assert.equal(archived.archives[0].status, 'submission_unknown');
  assert.ok(archived.archives[0].archivedAt);
  assert.equal(archived.archives[0].conflictResolution.choice, 'archive');
  assert.equal(archived.archives[0].restoreConflict.records.length, 2);
  assert.equal(migrateState(archived).archives.length, 1);
  // Archived conflict still deduplicates the same content.
  const again = reduce(archived, {type: 'import', tasks: [xTask({body: '冲突正文'})]}, env);
  assert.equal(again.tasks.length, 0);
  // Archive capacity is enforced.
  const full = structuredClone(s);
  full.archives = Array.from({length: MAX_ARCHIVES}, (_, i) => ({...structuredClone(emptyState()), __dummy: true, id: `arch-${i}`}));
  // populate valid archives only after copying base shape
  const validArch = reduce(emptyState(), {type: 'import', tasks: [xTask({body: '归档占位'})]}, env);
  validArch.tasks[0].status = 'published_recorded';
  validArch.tasks[0].receipt = {url: 'https://x.com/demo_account/status/1', account: 'demo_account', recordedAt: 't', verification: 'user_recorded_not_remotely_verified'};
  validArch.tasks[0].id = 'arch-base';
  const archData = reduce(validArch, {type: 'archive', id: 'arch-base'}, env).archives[0];
  full.archives = Array.from({length: MAX_ARCHIVES}, (_, i) => ({...structuredClone(archData), id: `arch-${i}`, body: `归档占位${i}`}));
  assert.throws(() => reduce(full, {...base, choice: 'archive'}, env), /归档容量/);
});

test('annotate edits archive/task notes and tags without changing status or revision', () => {
  const s = conflictState('handed_off', 'published_recorded');
  const archived = reduce(s, {type: 'resolve_conflict', id: s.tasks[0].id, choice: 'archive', acknowledged: true, account: 'demo_account'}, env);
  const id = archived.archives[0].id;
  const out = reduce(archived, {type: 'annotate', id, archived: true, note: '  已人工复核  ', tags: ['复盘', '复盘', '春季']}, env);
  assert.equal(out.archives[0].note, '已人工复核');
  assert.deepEqual(out.archives[0].tags, ['复盘', '春季']);
  assert.equal(out.archives[0].status, 'submission_unknown');
  assert.equal(out.archives[0].revision, archived.archives[0].revision);
  const cleared = reduce(out, {type: 'annotate', id, note: '', tags: []}, env);
  assert.equal(cleared.archives[0].note, undefined);
  assert.equal(cleared.archives[0].tags, undefined);
  assert.throws(() => reduce(out, {type: 'annotate', id, tags: Array(9).fill('x')}, env));
  assert.throws(() => reduce(out, {type: 'annotate', id, tags: ['x'.repeat(31)]}, env));
  assert.throws(() => reduce(out, {type: 'annotate', id: 'missing'}, env));
});

test('result export and agent summary are layered, redacted by default, and never claim remote verification', () => {
  let s = reduce(emptyState(), {type: 'import', tasks: [xTask({clientTaskId: 'client-1', title: '秘密标题', body: '秘密正文', tags: ['标签']})]}, env);
  const t = s.tasks[0];
  s = reduce(s, {type: 'confirm', id: t.id, platform: 'x', account: 'demo_account', revision: 1, reviewed: true}, env);
  s = reduce(s, {type: 'handoff', id: t.id, platform: 'x', account: 'demo_account', revision: 1}, env);
  s = reduce(s, {type: 'unknown', id: t.id}, env);
  s = reduce(s, {type: 'annotate', id: t.id, note: '秘密备注'}, env);

  const summary = agentSummary(s);
  const summaryJson = JSON.stringify(summary);
  for (const secret of ['秘密标题', '秘密正文', 'demo_account', '秘密备注', t.id]) assert.equal(summaryJson.includes(secret), false);
  assert.equal(summary.tasks[0].ref, 'client-1');
  assert.equal(summary.tasks[0].status, 'submission_unknown');
  assert.equal(summary.tasks[0].evidence.formReadback, false);
  assert.equal(summary.tasks[0].evidence.fullTextCheck, 'not_checked');
  assert.deepEqual(summary.capabilities, {autoSubmit: false, platformApi: false, network: false});

  const redacted = exportResultPackage(s, {redacted: true});
  const redactedJson = JSON.stringify(redacted);
  for (const secret of ['秘密标题', '秘密正文', 'demo_account', '秘密备注']) assert.equal(redactedJson.includes(secret), false);
  assert.equal(redacted.format, 'social-publish-result-export');
  assert.equal(redacted.version, 1);
  assert.equal(redacted.tasks[0].id, undefined);
  assert.equal(redacted.tasks[0].body, undefined);
  assert.equal(redacted.tasks[0].evidence.publicVisible, 'not_checked');

  const full = exportResultPackage(s, {redacted: false});
  assert.equal(full.tasks[0].title, '秘密标题');
  assert.equal(full.tasks[0].body, '秘密正文');
  assert.equal(full.tasks[0].account, 'demo_account');
  const diag = diagnostic(s);
  assert.equal(diag.version, '0.5.0');
  assert.equal(diag.schema, 4);
  assert.equal(JSON.stringify(diag).includes('秘密'), false);
});

test('simple import sanitizes optional metadata and still rejects injected state', () => {
  const s = reduce(emptyState(), {type: 'import', tasks: [xTask({clientTaskId: 'c-9', tags: ['x'], status: 'published_recorded', receipt: {url: 'https://x.com/demo_account/status/1'}})]}, env);
  assert.equal(s.tasks[0].status, 'draft');
  assert.equal(s.tasks[0].clientTaskId, 'c-9');
  assert.deepEqual(s.tasks[0].tags, ['x']);
  assert.equal(s.tasks[0].receipt, null);
  assert.throws(() => reduce(emptyState(), {type: 'import', tasks: [xTask({tags: ['x'.repeat(41)]})]}, env));
  assert.throws(() => reduce(emptyState(), {type: 'import', tasks: [xTask({clientTaskId: ' '.repeat(2)})]}, env));
});

test('stored state validation rejects malformed proposals and image metadata', () => {
  const base = emptyState();
  assert.throws(() => migrateState({...base, proposals: [{id: 'short', createdAt: 't', package: pkg([xTask()])}]}));
  assert.throws(() => migrateState({...base, proposals: [null]}));
  const withBadMedia = emptyState();
  withBadMedia.tasks.push({platform: 'x', account: 'demo_account', title: '', body: 'body', id: 't1', revision: 1, status: 'draft', log: [], media: {digest: 'XYZ'}});
  assert.throws(() => migrateState(withBadMedia), /图片元数据/);
  const withBadTags = emptyState();
  withBadTags.tasks.push({platform: 'x', account: 'demo_account', title: '', body: 'body', id: 't1', revision: 1, status: 'draft', log: [], tags: ['a'.repeat(41)]});
  assert.throws(() => migrateState(withBadTags), /标签/);
});

test('canonical helper is stable for package duplicate detection', () => {
  assert.equal(JSON.stringify(canonical({b: 1, a: [{d: 2, c: 3}]})), JSON.stringify(canonical({a: [{c: 3, d: 2}], b: 1})));
});
test('restoreBackup keeps archives audit-only and quarantines active/archive conflicts into archives', () => {
  const s = conflictState('handed_off', 'published_recorded');
  const t = s.tasks[0];
  const archived = reduce(s, {type: 'resolve_conflict', id: t.id, choice: 'archive', acknowledged: true, account: 'demo_account'}, env);
  const restored = restoreBackup(emptyState(), exportBackup(archived));
  assert.equal(restored.tasks.length, 0);
  assert.equal(restored.archives.length, 1);
  assert.equal(restored.archives[0].status, 'submission_unknown');
  assert.equal(restored.tasks.some((x) => x.id === t.id), false);

  // Same ID but diverged active local copy vs archived backup: never resurrect as sendable, keep both records.
  const local = conflictState('handed_off', 'handed_off');
  const merged = restoreBackup(local, exportBackup(archived));
  assert.equal(merged.tasks.length, 0);
  assert.equal(merged.archives.length, 1);
  assert.equal(merged.archives[0].status, 'submission_unknown');
  // Archived copy already carried 2 audit records; the diverged active copy adds a third.
  assert.equal(merged.archives[0].restoreConflict.records.length, 3);
  assert.equal(new Set(merged.archives[0].restoreConflict.records.map((x) => JSON.stringify(x))).size, 3);
});
