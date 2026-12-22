#!/usr/bin/env node
// Zero-dependency MCP stdio server for the local publishing assistant bridge.
// Exposes only read/propose capabilities; all state-changing actions remain in the side panel.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {APP_VERSION, validateTaskPackage, preflight} from '../extension/core.js';

const PROTOCOL = 'spa-agent/1';
const SERVER_NAME = 'social-publish-assistant-mcp';
const MAX_LINE_BYTES = 900000;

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

const failResult = (code, what, next) => ({ok: false, code, problem: {what, possibleWrite: false, next}});

function bridgeRequest(action, params = {}, timeoutMs = 25000) {
  return new Promise((resolve) => {
    let token;
    try { token = fs.readFileSync(TOKEN_PATH, 'utf8').trim(); } catch {
      resolve(failResult('EXTENSION_UNAVAILABLE', '找不到本地桥令牌：请先运行 scripts/install_native_host.py，并加载 0.6.0 扩展', '运行安装脚本并重载扩展后重试'));
      return;
    }
    if (!token) { resolve(failResult('EXTENSION_UNAVAILABLE', '本地桥令牌为空', '重新运行安装脚本')); return; }
    const requestId = crypto.randomUUID();
    const socket = net.createConnection(SOCKET_PATH);
    let buffer = '';
    let settled = false;
    const finish = (result) => { if (settled) return; settled = true; socket.destroy(); resolve(result); };
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs, () => finish(failResult('EXTENSION_TIMEOUT', '本地桥响应超时', '确认扩展侧栏已打开并重载扩展')));
    socket.on('error', () => finish(failResult('EXTENSION_UNAVAILABLE', '本地桥未运行或未安装', '运行 scripts/install_native_host.py，加载 0.6.0 扩展并打开一次侧栏')));
    socket.on('connect', () => {
      socket.write(`${JSON.stringify({token, protocol: PROTOCOL, requestId, action, params})}\n`);
    });
    socket.on('data', (chunk) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index < 0) return;
      try { finish(JSON.parse(buffer.slice(0, index))); }
      catch { finish(failResult('INVALID_RESPONSE', '本地桥返回无效 JSON', '重启扩展后重试')); }
    });
    socket.on('close', () => { if (!settled) finish(failResult('EXTENSION_UNAVAILABLE', '本地桥连接已关闭', '打开扩展侧栏后重试')); });
  });
}

const TOOLS = [
  {
    name: 'spa_capabilities',
    description: '检查本地发布助手桥是否就绪，读取只读/提案动作白名单、能力声明与平台规则。',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
  },
  {
    name: 'spa_list_proposals',
    description: '列出待用户确认的 AI 任务包提案（仅元数据，不含正文）。',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
  },
  {
    name: 'spa_read_summary',
    description: '读取永远脱敏的任务队列摘要（状态、证据标志、错误码），不含标题/正文/账号/URL。',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
  },
  {
    name: 'spa_validate_package',
    description: '在本地校验任务包 v1（严格白名单、平台规则、字段上限与 preflight）；不写入队列。',
    inputSchema: {
      type: 'object',
      properties: {package: {type: 'object', description: 'social-publish-task-package v1 对象'}},
      required: ['package'],
      additionalProperties: false,
    },
  },
  {
    name: 'spa_propose_package',
    description: '把纯文案任务包提交为“待确认任务包”（最多 5 个，按任务去重）。不会导入草稿或触发发布；含图片任务包会拒绝。',
    inputSchema: {
      type: 'object',
      properties: {package: {type: 'object', description: 'social-publish-task-package v1 对象（不含图片）'}},
      required: ['package'],
      additionalProperties: false,
    },
  },
];

function validatePackageResult(raw) {
  try {
    const pkg = validateTaskPackage(raw);
    const platforms = {};
    const issues = [];
    for (const [i, t] of pkg.tasks.entries()) {
      platforms[t.platform] = (platforms[t.platform] ?? 0) + 1;
      for (const issue of preflight({...t, account: t.account ?? 'placeholder'})) issues.push({index: i + 1, issue});
    }
    return {ok: true, code: 'OK', format: pkg.format, version: pkg.version, producer: pkg.producer, taskCount: pkg.tasks.length, platforms, imageTasks: pkg.tasks.filter((t) => t.images.length).length, issues};
  } catch (error) {
    return failResult('INVALID_PACKAGE', error.message, '按任务包 v1 规格修正后重试');
  }
}

async function callTool(name, args) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (name === 'spa_capabilities') return bridgeRequest('capabilities', {});
  if (name === 'spa_list_proposals') return bridgeRequest('task.package.list', {});
  if (name === 'spa_read_summary') return bridgeRequest('result.summary', {});
  if (name === 'spa_validate_package') {
    if (!Object.hasOwn(a, 'package')) return failResult('INVALID_REQUEST', '缺少 package 参数', '传入 social-publish-task-package v1 对象');
    return validatePackageResult(a.package);
  }
  if (name === 'spa_propose_package') {
    if (!Object.hasOwn(a, 'package')) return failResult('INVALID_REQUEST', '缺少 package 参数', '传入 social-publish-task-package v1 对象');
    if (JSON.stringify(a.package ?? null).length > 512000) return failResult('PACKAGE_TOO_LARGE', '任务包超过 512000 字节', '拆分任务包后重试');
    const checked = validatePackageResult(a.package);
    if (!checked.ok) return checked;
    if (checked.imageTasks > 0) return failResult('IMAGES_REQUIRE_PANEL_IMPORT', '含图片的任务包不能通过 MCP 或本地桥提案', '请由用户在侧栏“导入任务包”并同时选择 JSON 与图片文件');
    return bridgeRequest('task.package.propose', {package: a.package});
  }
  return null;
}

function toolContent(result) {
  return {content: [{type: 'text', text: JSON.stringify(result)}], structuredContent: result, isError: result?.ok === false};
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return {jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Invalid Request'}};
  }
  const isNotification = !Object.hasOwn(msg, 'id');
  const id = msg.id ?? null;
  const reply = (result) => isNotification ? null : {jsonrpc: '2.0', id, result};
  const error = (code, message) => isNotification ? null : {jsonrpc: '2.0', id, error: {code, message}};
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(-32600, 'Invalid Request');
  if (msg.method === 'notifications/initialized') return null;
  if (msg.method === 'initialize') {
    return reply({
      protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-06-18',
      capabilities: {tools: {}},
      serverInfo: {name: SERVER_NAME, version: APP_VERSION},
      instructions: '本服务只读/提案：可校验并提交待确认任务包、读取脱敏摘要。导入草稿、确认、填入、回执、恢复与冲突处理必须由用户在 Chrome 侧栏点击。',
    });
  }
  if (msg.method === 'ping') return reply({});
  if (msg.method === 'tools/list') return reply({tools: TOOLS});
  if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    if (typeof name !== 'string' || !TOOLS.some((t) => t.name === name)) return error(-32602, `Unknown tool: ${String(name)}`);
    const result = await callTool(name, msg.params?.arguments ?? {});
    return reply(toolContent(result ?? failResult('UNSUPPORTED_ACTION', '不支持的只读/提案动作', '仅使用列出的工具')));
  }
  return error(-32601, `Method not found: ${msg.method}`);
}

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (;;) {
    const index = buffer.indexOf('\n');
    if (index < 0) break;
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
      write({jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Request too large'}});
      continue;
    }
    let msg;
    try { msg = JSON.parse(line); }
    catch { write({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}); continue; }
    Promise.resolve(handleMessage(msg))
      .then((response) => { if (response) write(response); })
      .catch((error) => {
        if (msg && Object.hasOwn(msg, 'id')) write({jsonrpc: '2.0', id: msg.id ?? null, error: {code: -32603, message: String(error?.message ?? error)}});
      });
  }
});
