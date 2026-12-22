#!/usr/bin/env node
// Local CLI for AI tools (Orca / OpenCode / scripts). It only talks to the
// native host Unix socket; it never touches the browser, cookies or the network.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {validateTaskPackage, preflight, APP_VERSION} from '../extension/core.js';

const PROTOCOL = 'spa-agent/1';
const MAX_PACKAGE_BYTES = 512000;
const FILL_ACTIONS = ['xhs.media.put','xhs.draft.import','xhs.draft.preview','xhs.draft.fill','xhs.history.prepare','xhs.history.retire'];

function runtimeDir() {
  const override = process.env.SPA_BRIDGE_DIR?.trim();
  if (override) return override;
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'social-publish-assistant', 'bridge');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'social-publish-assistant', 'bridge');
  return path.join(process.env.XDG_RUNTIME_DIR || path.join(home, '.local', 'state'), 'social-publish-assistant', 'bridge');
}

const SOCKET_PATH = path.join(runtimeDir(), 'bridge.sock');
const TOKEN_PATH = path.join(runtimeDir(), 'bridge.token');

function print(value, code = 0) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  process.exit(code);
}

function cliError(code, what, next) {
  print({ok: false, code, problem: {what, possibleWrite: false, next}}, 1);
}

function readJsonFile(file, maxBytes) {
  let stat;
  try { stat = fs.statSync(file); } catch { cliError('FILE_NOT_FOUND', `文件不存在：${file}`, '检查路径'); }
  if (stat.size > maxBytes) cliError('FILE_TOO_LARGE', `文件超过 ${maxBytes} 字节`, '拆分或精简文件');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { cliError('INVALID_JSON', `JSON 解析失败：${error.message}`, '修正 JSON 语法'); }
}

function validatePackageFile(file) {
  const raw = readJsonFile(file, MAX_PACKAGE_BYTES);
  let pkg;
  try { pkg = validateTaskPackage(raw); } catch (error) { cliError('INVALID_PACKAGE', error.message, '按 docs/protocol/agent-protocol-v1.md 修正任务包'); }
  const platforms = {};
  const issues = [];
  for (const [i, t] of pkg.tasks.entries()) {
    platforms[t.platform] = (platforms[t.platform] ?? 0) + 1;
    for (const issue of preflight({...t, account: t.account ?? 'placeholder'})) issues.push({index: i + 1, issue});
  }
  return {pkg, summary: {ok: true, format: pkg.format, version: pkg.version, producer: pkg.producer, taskCount: pkg.tasks.length, platforms, imageTasks: pkg.tasks.filter((t) => t.images.length).length, issues}};
}

function callBridge(action, params = {}, timeoutMs = 25000) {
  return new Promise((resolve) => {
    let token;
    try { token = fs.readFileSync(TOKEN_PATH, 'utf8').trim(); } catch { cliError('EXTENSION_UNAVAILABLE', '找不到本地桥令牌：请先运行 scripts/install_native_host.py，并加载 0.6.0 扩展', '运行安装脚本后重试'); }
    if (!token) cliError('EXTENSION_UNAVAILABLE', '本地桥令牌为空', '重新运行安装脚本');
    const requestId = crypto.randomUUID();
    const socket = net.createConnection(SOCKET_PATH);
    let buffer = '';
    let settled = false;
    let sent = false;
    const possibleWrite = () => sent && ['xhs.draft.fill','xhs.draft.import','xhs.history.retire'].includes(action);
    const finish = (result, code = 0) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      print(result, code);
    };
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs, () => finish({protocol: PROTOCOL, requestId, ok: false, code: 'EXTENSION_TIMEOUT', problem: {what: '本地桥响应超时', possibleWrite: possibleWrite(), next: '只读核对现场，不要重试写入'}}, 1));
    socket.on('error', () => finish({protocol: PROTOCOL, requestId, ok: false, code: 'EXTENSION_UNAVAILABLE', problem: {what: '本地桥连接错误', possibleWrite: possibleWrite(), next: '若请求已发出则只读核对现场，不要重试写入'}}, 1));
    socket.on('connect', () => {
      sent = true;
      socket.write(`${JSON.stringify({token, protocol: PROTOCOL, requestId, action, params})}\n`);
    });
    socket.on('data', (chunk) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index < 0) return;
      let response;
      try { response = JSON.parse(buffer.slice(0, index)); } catch { finish({protocol: PROTOCOL, requestId, ok: false, code: 'INVALID_RESPONSE', problem: {what: '本地桥返回无效 JSON', possibleWrite: possibleWrite(), next: '只读核对现场，不要重试写入'}}, 1); return; }
      finish(response, response.ok === true ? 0 : 1);
    });
    socket.on('close', () => { if (!settled) finish({protocol: PROTOCOL, requestId, ok: false, code: 'EXTENSION_UNAVAILABLE', problem: {what: '本地桥连接已关闭', possibleWrite: possibleWrite(), next: '只读核对现场，不要重试写入'}}, 1); });
  });
}

function usage() {
  print({
    name: 'spa-task',
    version: APP_VERSION,
    usage: [
      'spa-task.mjs ping',
      'spa-task.mjs capabilities',
      'spa-task.mjs summary',
      'spa-task.mjs proposals',
      'spa-task.mjs validate <package.json>',
      'spa-task.mjs build <input.json> --out <package.json> [--tool opencode] [--version 1.0.0]',
      'spa-task.mjs propose <package.json>',
      'spa-task.mjs request <restricted-request.json>',
    ],
    rule: '受限单篇小红书填入需明确委托、既有本人账号声明、媒体绑定与完整预览；不发布、不删除，未知不得重试。',
  });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || command === '--help' || command === 'help') usage();
  if (command === 'request') {
    if (!args[1]) cliError('USAGE', '缺少请求文件', 'request <restricted-request.json>');
    const request = readJsonFile(args[1], 800000);
    if (!request || Object.keys(request).some(k => !['action','params'].includes(k)) || !FILL_ACTIONS.includes(request.action)) cliError('FORBIDDEN_ACTION', '仅支持已列出的 xhs 受限填入/历史退役动作', '查看受限填入协议');
    await callBridge(request.action, request.params);
    return;
  }
  if (command === 'ping' || command === 'capabilities' || command === 'summary' || command === 'proposals') {
    const action = command === 'proposals' ? 'task.package.list' : command === 'summary' ? 'result.summary' : command;
    await callBridge(action, {});
    return;
  }
  if (command === 'validate') {
    if (!args[1]) cliError('USAGE', '缺少任务包路径', 'spa-task.mjs validate <package.json>');
    print(validatePackageFile(args[1]).summary);
    return;
  }
  if (command === 'build') {
    if (!args[1]) cliError('USAGE', '缺少输入草稿文件', 'spa-task.mjs build <input.json> --out <package.json>');
    const outIndex = args.indexOf('--out');
    const out = outIndex > 0 ? args[outIndex + 1] : null;
    if (!out) cliError('USAGE', '缺少 --out <package.json>', '指定输出任务包路径');
    const toolIndex = args.indexOf('--tool'), versionIndex = args.indexOf('--version');
    const input = readJsonFile(args[1], MAX_PACKAGE_BYTES);
    const tasks = Array.isArray(input) ? input : input?.tasks;
    const raw = {
      format: 'social-publish-task-package',
      version: 1,
      ...(input?.packageId ? {packageId: input.packageId} : {}),
      producer: {tool: toolIndex > 0 ? args[toolIndex + 1] : 'manual', version: versionIndex > 0 ? args[versionIndex + 1] : '1.0.0'},
      tasks,
    };
    let pkg;
    try { pkg = validateTaskPackage(raw); } catch (error) { cliError('INVALID_PACKAGE', error.message, '修正输入草稿后重试'); }
    fs.writeFileSync(out, `${JSON.stringify(pkg, null, 2)}\n`);
    print({ok: true, out, taskCount: pkg.tasks.length, imageTasks: pkg.tasks.filter((t) => t.images.length).length, next: pkg.tasks.some((t) => t.images.length) ? '含图片的任务包请由用户在插件侧栏导入，并同时选择对应图片文件' : '可运行 spa-task.mjs propose 提交待确认提案，或由用户在侧栏导入'});
    return;
  }
  if (command === 'propose') {
    if (!args[1]) cliError('USAGE', '缺少任务包路径', 'spa-task.mjs propose <package.json>');
    const {pkg} = validatePackageFile(args[1]);
    if (pkg.tasks.some((t) => t.images.length)) cliError('IMAGES_REQUIRE_PANEL_IMPORT', '含图片的任务包不能通过桥接提案', '请把任务包 JSON 与图片文件交给用户在插件侧栏导入');
    await callBridge('task.package.propose', {package: pkg});
    return;
  }
  cliError('UNKNOWN_COMMAND', `未知命令：${command}`, '运行 spa-task.mjs --help');
}

main().catch((error) => cliError('INTERNAL', String(error?.message ?? error), '稍后重试或查看协议文档'));
