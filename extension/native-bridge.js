// Native messaging client. Connects only to the fixed local host name and keeps
// the service worker alive while the port is open. No network, no host commands.
import {APP_VERSION} from './core.js';

export const NATIVE_HOST = 'com.kael.social_publish_assistant';
export const NATIVE_PROTOCOL = 'spa-native/1';

const BACKOFF_MIN = 3000;
const BACKOFF_MAX = 60000;

let port = null;
let connected = false;
let lastError = null;
let lastAttemptAt = 0;
let lastMessageAt = 0;
let requestCount = 0;
let attempts = 0;
let retryTimer = null;
let handler = null;

export function configureBridge(agentHandler) {
  handler = agentHandler;
}

export function bridgeStatus() {
  return {host: NATIVE_HOST, connected, lastError, lastAttemptAt, lastMessageAt, requestCount};
}

function clearPort() {
  if (!port) return;
  try { port.disconnect(); } catch {}
  port = null;
  connected = false;
}

function scheduleReconnect() {
  if (retryTimer || !handler) return;
  const delay = Math.min(BACKOFF_MAX, BACKOFF_MIN * 2 ** attempts);
  attempts = Math.min(attempts + 1, 5);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connectBridge();
  }, delay);
}

export function connectBridge(force = false) {
  if (!handler) return bridgeStatus();
  if (port) return bridgeStatus();
  const now = Date.now();
  if (!force && now - lastAttemptAt < 1500) return bridgeStatus();
  lastAttemptAt = now;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (error) {
    port = null;
    connected = false;
    lastError = error?.message ?? '原生桥连接失败';
    scheduleReconnect();
    return bridgeStatus();
  }
  connected = true;
  lastError = null;
  port.onMessage.addListener((message) => {
    lastMessageAt = Date.now();
    if (!message || typeof message !== 'object') return;
    if (message.type === 'hello') {
      try { port?.postMessage({type: 'hello_ack', protocol: NATIVE_PROTOCOL, version: APP_VERSION}); } catch {}
      return;
    }
    if (message.type !== 'agent_request' || typeof message.requestId !== 'string' || typeof message.action !== 'string') return;
    requestCount++;
    Promise.resolve()
      .then(() => handler(message))
      .catch((error) => ({ok: false, code: 'INTERNAL', problem: {what: error?.message ?? '内部错误', possibleWrite: ['xhs.draft.fill', 'xhs.draft.import', 'xhs.history.retire'].includes(message.action), next: '只读核对现场；未知不得重试'}}))
      .then((response) => {
        try { port?.postMessage({type: 'agent_response', requestId: message.requestId, response}); } catch {}
      });
  });
  port.onDisconnect.addListener(() => {
    lastError = chrome.runtime.lastError?.message ?? '原生桥已断开';
    port = null;
    connected = false;
    scheduleReconnect();
  });
  try {
    port.postMessage({type: 'hello', protocol: NATIVE_PROTOCOL, version: APP_VERSION});
  } catch {}
  return bridgeStatus();
}

export function reconnectBridge() {
  attempts = 0;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  clearPort();
  lastAttemptAt = 0;
  return connectBridge(true);
}

export function stopBridge() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  clearPort();
}