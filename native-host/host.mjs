#!/usr/bin/env node
// Local native messaging host for the Social Publish Assistant extension.
// It is launched by Chrome (stdio, 4-byte length framed JSON) and exposes a
// user-only Unix socket so local CLI / AI agents can propose task packages and
// read redacted summaries. It never prints to stdout except native frames.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const HOST_NAME = 'com.kael.social_publish_assistant';
const HOST_VERSION = '0.6.0';
const PROTOCOL = 'spa-agent/1';
const ALLOWED_ACTIONS = new Set(['ping', 'capabilities', 'task.package.propose', 'task.package.list', 'result.summary', 'xhs.media.put', 'xhs.draft.import', 'xhs.draft.preview', 'xhs.draft.fill', 'xhs.history.prepare', 'xhs.history.retire']);
const MAX_SOCKET_LINE = 900_000; // must fit Chrome's 1 MB host->browser native message limit
const REQUEST_TIMEOUT_MS = 20_000;
const AUDIT_MAX_BYTES = 256 * 1024;

function runtimeDir() {
  const override = process.env.SPA_BRIDGE_DIR?.trim();
  if (override) return override;
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'social-publish-assistant', 'bridge');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'social-publish-assistant', 'bridge');
  return path.join(process.env.XDG_RUNTIME_DIR || path.join(home, '.local', 'state'), 'social-publish-assistant', 'bridge');
}

const DIR = runtimeDir();
const SOCKET_PATH = path.join(DIR, 'bridge.sock');
const TOKEN_PATH = path.join(DIR, 'bridge.token');
const AUDIT_PATH = path.join(DIR, 'audit.log');

function audit(entry) {
  try {
    if (fs.existsSync(AUDIT_PATH) && fs.statSync(AUDIT_PATH).size > AUDIT_MAX_BYTES) fs.renameSync(AUDIT_PATH, `${AUDIT_PATH}.1`);
    fs.appendFileSync(AUDIT_PATH, `${JSON.stringify({at: new Date().toISOString(), ...entry})}\n`, {mode: 0o600});
  } catch {}
}

// ---------------------------------------------------------------------------
// Native messaging framing (stdin/stdout)
// ---------------------------------------------------------------------------
let extensionReady = false;
let stdinClosed = false;
const retirementBackups = new Map();
const pending = new Map(); // requestId -> {socket, timer, action, startedAt}

function sendNative(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  try {
    process.stdout.write(Buffer.concat([header, body]));
  } catch {}
}

let inputBuffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  while (inputBuffer.length >= 4) {
    const length = inputBuffer.readUInt32LE(0);
    if (length > 8 * 1024 * 1024) { process.exit(1); }
    if (inputBuffer.length < 4 + length) break;
    const payload = inputBuffer.subarray(4, 4 + length).toString('utf8');
    inputBuffer = inputBuffer.subarray(4 + length);
    handleExtensionMessage(payload);
  }
});
process.stdin.on('end', () => { stdinClosed = true; shutdown(); });
process.stdin.on('error', () => { stdinClosed = true; shutdown(); });

function handleExtensionMessage(raw) {
  let message;
  try { message = JSON.parse(raw); } catch { return; }
  if (!message || typeof message !== 'object') return;
  if (message.type === 'hello' || message.type === 'hello_ack') {
    extensionReady = true;
    sendNative({type: 'hello_ack', protocol: 'spa-native/1', version: HOST_VERSION});
    return;
  }
  if (message.type !== 'agent_response' || typeof message.requestId !== 'string') return;
  const entry = pending.get(message.requestId);
  if (!entry) return;
  pending.delete(message.requestId);
  clearTimeout(entry.timer);
  const response = message.response && typeof message.response === 'object' ? message.response : {ok: false, code: 'INVALID_RESPONSE', problem: {what: '扩展返回无效响应', possibleWrite: false, next: '重试或在侧栏操作'}};
  if (entry.action === 'xhs.history.prepare' && response.ok === true) {
    try {
      const id = crypto.randomUUID();
      const directory = path.join(DIR, 'history-backups');
      fs.mkdirSync(directory, {recursive:true,mode:0o700});
      if (fs.lstatSync(directory).isSymbolicLink()) throw Error('backup directory symlink');
      fs.chmodSync(directory,0o700);
      const file = path.join(directory,id+'.json');
      const bytes = Buffer.from(JSON.stringify(response.backupPayload));
      const fd = fs.openSync(file,'wx',0o600);
      try {fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
      if (!fs.readFileSync(file).equals(bytes) || (fs.statSync(file).mode & 0o777)!==0o600) throw Error('backup verification failed');
      const backup = {id,digest:crypto.createHash('sha256').update(bytes).digest('hex'),verified:true};
      retirementBackups.clear();
      retirementBackups.set(response.planId,{backup,at:Date.now(),file});
      delete response.backupPayload;
      response.backup = backup;
    } catch { respond(entry.socket,failCode(message.requestId,'BACKUP_FAILED','完整私有备份写入或回读失败；未清理','停止并检查本地磁盘')); return; }
  }
  respond(entry.socket, response);
  audit({action: entry.action, ok: response.ok === true, code: String(response.code ?? ''), durationMs: Date.now() - entry.startedAt});
}

function respond(socket, response) {
  try {
    if (!socket.destroyed) socket.write(`${JSON.stringify(response)}\n`);
  } catch {}
}

// ---------------------------------------------------------------------------
// User-only Unix socket for local CLI / agents
// ---------------------------------------------------------------------------
function constantTimeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8'), bb = Buffer.from(String(b), 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function failCode(id, code, what, next) {
  return {protocol: PROTOCOL, requestId: id ?? '', ok: false, code, problem: {what, possibleWrite: false, next}};
}

function handleSocketLine(socket, line) {
  if (!line.trim()) return;
  if (Buffer.byteLength(line, 'utf8') > MAX_SOCKET_LINE) {
    respond(socket, failCode('', 'REQUEST_TOO_LARGE', '请求超过 900000 字节', '拆分为更小的任务包'));
    return;
  }
  let message;
  try { message = JSON.parse(line); } catch { respond(socket, failCode('', 'INVALID_JSON', '请求不是合法 JSON', '检查 CLI 输出')); return; }
  if (!message || typeof message !== 'object' || Array.isArray(message)) { respond(socket, failCode('', 'INVALID_REQUEST', '请求必须是对象', '查看协议文档')); return; }
  const requestId = typeof message.requestId === 'string' ? message.requestId.slice(0, 128) : '';
  let token = '';
  try { token = fs.readFileSync(TOKEN_PATH, 'utf8').trim(); } catch {}
  if (!token || !constantTimeEqual(message.token ?? '', token)) {
    respond(socket, failCode(requestId, 'UNAUTHORIZED', '本地桥令牌无效', '重新运行 scripts/install_native_host.py 并重载扩展'));
    audit({action: 'auth', ok: false, code: 'UNAUTHORIZED'});
    return;
  }
  if (message.protocol !== PROTOCOL) { respond(socket, failCode(requestId, 'UNSUPPORTED_PROTOCOL', '调用协议版本不受支持', '升级插件与 CLI 到 0.6.0')); return; }
  if (!ALLOWED_ACTIONS.has(message.action)) { respond(socket, failCode(requestId, 'FORBIDDEN_ACTION', '该动作不在受限调用白名单内', '其他动作请由用户在侧栏操作')); audit({action: String(message.action).slice(0, 40), ok: false, code: 'FORBIDDEN_ACTION'}); return; }
  if (message.params !== undefined && (!message.params || typeof message.params !== 'object' || Array.isArray(message.params))) { respond(socket, failCode(requestId, 'INVALID_REQUEST', 'params 必须是对象', '查看协议文档')); return; }
  if (!requestId) { respond(socket, failCode('', 'INVALID_REQUEST', '缺少 requestId', '查看协议文档')); return; }
  if (pending.has(requestId)) { respond(socket, failCode(requestId, 'BUSY', 'requestId 已在执行', '不要重复执行')); return; }
  if (pending.size >= 20) { respond(socket, failCode(requestId, 'BUSY', '本地桥待处理请求过多', '稍后重试')); return; }
  if (!extensionReady) { respond(socket, failCode(requestId, 'EXTENSION_UNAVAILABLE', '扩展尚未就绪', '打开插件侧栏或重新加载扩展后重试')); return; }
  if (message.params && Object.keys(message.params).some(k=>k.startsWith('_host'))) {respond(socket,failCode(requestId,'FORBIDDEN_ACTION','禁止提供宿主内部字段','使用正式清理计划'));return;}
  if (message.action === 'xhs.history.retire') {
    const plan = retirementBackups.get(message.params?.planId);
    if (!plan || Date.now()-plan.at>300000 || Object.keys(message.params).some(k=>k!=='planId')) {respond(socket,failCode(requestId,'INVALID_PLAN','没有新鲜已验证的清理备份','先 prepare'));return;}
    try {
      const bytes=fs.readFileSync(plan.file);
      if (crypto.createHash('sha256').update(bytes).digest('hex')!==plan.backup.digest || (fs.statSync(plan.file).mode & 0o777)!==0o600) throw Error('backup changed');
    } catch {respond(socket,failCode(requestId,'BACKUP_FAILED','备份变化或丢失；不清理','重新 prepare'));return;}
    retirementBackups.delete(message.params.planId);
    message.params={...message.params,_hostBackup:plan.backup};
  }
  const timer = setTimeout(() => {
    if (!pending.has(requestId)) return;
    pending.delete(requestId);
    const failure = failCode(requestId, 'EXTENSION_TIMEOUT', '扩展在 20 秒内没有响应', '只读核对现场，不要重试写入');
    failure.problem.possibleWrite = ['xhs.draft.fill','xhs.draft.import','xhs.history.retire'].includes(message.action);
    respond(socket, failure);
    audit({action: message.action, ok: false, code: 'EXTENSION_TIMEOUT', durationMs: REQUEST_TIMEOUT_MS});
  }, REQUEST_TIMEOUT_MS);
  pending.set(requestId, {socket, timer, action: message.action, startedAt: Date.now()});
  sendNative({type: 'agent_request', protocol: message.protocol, requestId, action: message.action, params: message.params ?? {}});
}

let server = null;
let ownsSocket = false;

function probeExistingSocket() {
  return new Promise((resolve) => {
    if (!fs.existsSync(SOCKET_PATH)) { resolve(false); return; }
    const client = net.createConnection(SOCKET_PATH);
    const done = (active) => { client.destroy(); resolve(active); };
    client.once('connect', () => done(true));
    client.once('error', () => done(false));
    client.setTimeout(400, () => done(false));
  });
}

async function startServer() {
  fs.mkdirSync(DIR, {recursive: true, mode: 0o700});
  fs.chmodSync(DIR, 0o700);
  if (!fs.existsSync(TOKEN_PATH)) fs.writeFileSync(TOKEN_PATH, crypto.randomBytes(32).toString('hex'), {mode: 0o600});
  fs.chmodSync(TOKEN_PATH, 0o600);
  if (await probeExistingSocket()) {
    // Another host instance already owns the CLI socket; keep serving our own extension over stdio only.
    audit({action: 'host_started_secondary', ok: true, code: 'SOCKET_IN_USE', version: HOST_VERSION});
    return;
  }
  try { fs.unlinkSync(SOCKET_PATH); } catch {}
  server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    setImmediate(() => { try { fs.chmodSync(SOCKET_PATH, 0o600); } catch {} });
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > MAX_SOCKET_LINE * 2) { socket.destroy(); return; }
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index < 0) break;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        try { handleSocketLine(socket, line); } catch {}
      }
    });
    socket.on('error', () => {});
  });
  server.on('error', () => {
    // Another host instance may own the socket; this process can still serve its own extension.
    server = null;
  });
  server.listen(SOCKET_PATH, () => {
    ownsSocket = true;
    try { fs.chmodSync(SOCKET_PATH, 0o600); } catch {}
    audit({action: 'host_started', ok: true, code: 'OK', version: HOST_VERSION});
  });
}

function shutdown() {
  if (server) { try { server.close(); } catch {} }
  if (ownsSocket) { try { fs.unlinkSync(SOCKET_PATH); } catch {} }
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    const failure = failCode(id, 'EXTENSION_UNAVAILABLE', '原生宿主已退出', '只读核对现场，不要重试写入');
    failure.problem.possibleWrite = ['xhs.draft.fill', 'xhs.draft.import', 'xhs.history.retire'].includes(entry.action);
    respond(entry.socket, failure);
  }
  pending.clear();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('uncaughtException', (error) => { audit({action: 'host_error', ok: false, code: 'UNCAUGHT', message: String(error?.message ?? error).slice(0, 200)}); });

startServer();
sendNative({type: 'hello', protocol: 'spa-native/1', version: HOST_VERSION, host: HOST_NAME});
setTimeout(() => { if (!extensionReady && !stdinClosed) sendNative({type: 'hello', protocol: 'spa-native/1', version: HOST_VERSION, host: HOST_NAME}); }, 1500);