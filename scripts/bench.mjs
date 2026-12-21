// 轻量性能基准：纯内存，无网络、无真实任务；用于回归对比量级。
import {performance} from 'node:perf_hooks';
import {
  emptyState, reduce, validateTaskPackage, agentSummary, exportResultPackage,
  canonical, restoreBackup,
} from '../extension/core.js';

let seq = 0;
const env = {id: () => `b-${++seq}`, now: () => '2026-12-21T00:00:00Z'};
function bench(name, fn, rounds = 5) {
  const times = [];
  let out;
  for (let i = 0; i < rounds; i++) {
    const t = performance.now();
    out = fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const med = times[Math.floor(times.length / 2)];
  console.log(`${name}: median ${med.toFixed(2)} ms (min ${times[0].toFixed(2)}, max ${times[times.length - 1].toFixed(2)})`);
  return {med, out};
}

const state = reduce(emptyState(), {type: 'profile_save', identity: {nickname: '基准账号', stableId: 'bench_1'}, alias: '主号', attested: true, sessionId: 's'}, env);
const tasks = Array.from({length: 100}, (_, i) => ({platform: 'x', account: `acc_${i % 5}`, title: `标题 ${i}`, body: '正文'.repeat(40)}));

const imp = bench('100-task package validate + import', () => {
  const v = validateTaskPackage({format: 'social-publish-task-package', version: 1, packageId: 'bench', producer: {tool: 'bench', version: '1.0'}, tasks});
  return reduce(state, {type: 'import', tasks: v.tasks}, env);
});
console.log(`  imported tasks: ${imp.out.tasks.length}`);

const ser = JSON.stringify(imp.out);
bench('state serialize (100 tasks)', () => JSON.stringify(imp.out));

const summary = bench('agentSummary (100 tasks)', () => agentSummary(imp.out));
console.log(`  summary rows: ${summary.out.tasks.length}`);

const canon = bench('canonical signature (100 tasks)', () => imp.out.tasks.map(canonical));
console.log(`  signatures: ${canon.out.length}`);

// 归档 500 条：只测导出/恢复路径（归档由 reduce 生成，构造等形状态）
const archTasks = Array.from({length: 500}, (_, i) => ({...structuredClone(imp.out.tasks[i % imp.out.tasks.length]), id: `a-${i}`, title: `归档标题 ${i}`, body: `归档正文 ${i}`, clientTaskId: `arch-${i}`, archivedAt: '2026-12-21T00:00:00Z'}));
const backup = {format: 'social-publish-backup', version: 1, state: {...state, archives: archTasks}};
const restored = bench('restoreBackup (500 archives)', () => restoreBackup(emptyState(), JSON.parse(JSON.stringify(backup))));
console.log(`  restored archives: ${restored.out.archives.length}`);

const red = bench('exportResultPackage redacted (500 archives)', () => exportResultPackage(JSON.parse(JSON.stringify(backup.state)), {redact: true}));
console.log(`  redacted bytes: ${JSON.stringify(red.out).length}`);
