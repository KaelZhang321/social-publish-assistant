"""End-to-end native bridge smoke: production unpacked extension + installed host + CLI.

Requires the host manifest to be installed for the production unpacked extension ID
(`python3 scripts/install_native_host.py`). All HTTPS is blocked; synthetic data only.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = Path.home() / 'Library' / 'Application Support' / 'social-publish-assistant' / 'bridge'
TEST_RUNTIME = None
NODE = os.environ.get('SPA_NODE') or str(Path.home() / '.nvm' / 'versions' / 'node' / 'v24.22.3' / 'bin' / 'node')


def cli(*args, expect_ok=True):
    env = {**os.environ, 'SPA_BRIDGE_DIR': str(TEST_RUNTIME)} if TEST_RUNTIME else None
    p = subprocess.run([NODE, str(ROOT / 'tools' / 'spa-task.mjs'), *args], capture_output=True, text=True, timeout=40, env=env)
    try:
        payload = json.loads(p.stdout)
    except Exception:
        raise AssertionError(f'CLI output not JSON: {p.stdout!r} {p.stderr!r}')
    if expect_ok:
        assert p.returncode == 0 and payload.get('ok', True) is not False, (p.returncode, payload, p.stderr)
    return payload, p.returncode


def raw_socket(request, token):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(5)
    s.connect(str(RUNTIME / 'bridge.sock'))
    if token is not None:
        request = {**request, 'token': token}
    s.sendall((json.dumps(request) + '\n').encode())
    data = b''
    while b'\n' not in data:
        chunk = s.recv(65536)
        if not chunk:
            break
        data += chunk
    s.close()
    return json.loads(data.split(b'\n')[0].decode())


def run():
    global RUNTIME, TEST_RUNTIME
    with tempfile.TemporaryDirectory(prefix='spa-native-', dir=os.environ['TMPDIR']) as profile, \
         tempfile.TemporaryDirectory(prefix='spa-native-out-', dir=os.environ['TMPDIR']) as outdir:
        out = Path(outdir)
        # Isolate the test bridge socket from any concurrently running daily Chrome host.
        RUNTIME = TEST_RUNTIME = out / 'bridge-runtime'
        RUNTIME.mkdir()
        wrapper = out / 'run-host-test.sh'
        wrapper.write_text(f"#!/bin/sh\nexport SPA_BRIDGE_DIR='{RUNTIME}'\nexec /bin/sh '{Path.home() / 'Library' / 'Application Support' / 'social-publish-assistant' / 'bridge' / 'run-host.sh'}'\n")
        wrapper.chmod(0o755)
        # Chrome resolves user-level native hosts relative to --user-data-dir on macOS.
        host_manifest = Path.home() / 'Library' / 'Application Support' / 'Google' / 'Chrome for Testing' / 'NativeMessagingHosts' / 'com.kael.social_publish_assistant.json'
        if not host_manifest.exists():
            host_manifest = Path.home() / 'Library' / 'Application Support' / 'Google' / 'Chrome' / 'NativeMessagingHosts' / 'com.kael.social_publish_assistant.json'
        target_dir = Path(profile) / 'NativeMessagingHosts'
        target_dir.mkdir(exist_ok=True)
        manifest = json.loads(host_manifest.read_text(encoding='utf-8'))
        manifest['path'] = str(wrapper)
        (target_dir / 'com.kael.social_publish_assistant.json').write_text(json.dumps(manifest), encoding='utf-8')
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                profile,
                executable_path=os.environ['CHROME_BIN'],
                headless=True,
                args=[f'--disable-extensions-except={ROOT / "extension"}', f'--load-extension={ROOT / "extension"}'],
            )
            try:
                requests = []
                ctx.route('https://**/*', lambda r: (requests.append(r.request.url), r.abort()))
                worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
                page = ctx.new_page()
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.goto(f'chrome-extension://{worker.url.split("/")[2]}/sidepanel.html')
                page.locator('#bridge-status[data-connected="true"]').wait_for(state='attached', timeout=15000)
                deadline = time.time() + 5
                while time.time() < deadline and not (RUNTIME / 'bridge.token').exists():
                    time.sleep(0.1)
                token = (RUNTIME / 'bridge.token').read_text().strip()

                ping, _ = cli('ping')
                assert ping['ok'] and ping['extensionVersion'] == '0.6.0' and ping['host'] == 'com.kael.social_publish_assistant', (ping, errors)
                caps, _ = cli('capabilities')
                assert caps['ok'] and 'task.package.propose' in caps['actions'] and 'task.import' in caps['forbidden']
                assert caps['capabilities'] == {'autoSubmit': False, 'platformApi': False, 'network': False}

                # Restricted CLI surface: forbidden action and wrong token are rejected by the host.
                forbidden = raw_socket({'protocol': 'spa-agent/1', 'requestId': 'r-forbidden', 'action': 'task.confirm', 'params': {}}, token)
                assert forbidden['ok'] is False and forbidden['code'] == 'FORBIDDEN_ACTION'
                bad_token = raw_socket({'protocol': 'spa-agent/1', 'requestId': 'r-bad', 'action': 'ping', 'params': {}}, 'x' * 64)
                assert bad_token['ok'] is False and bad_token['code'] == 'UNAUTHORIZED'
                bad_proto = raw_socket({'protocol': 'spa-agent/0', 'requestId': 'r-proto', 'action': 'ping', 'params': {}}, token)
                assert bad_proto['ok'] is False and bad_proto['code'] == 'UNSUPPORTED_PROTOCOL'

                drafts = out / 'drafts.json'
                drafts.write_text(json.dumps({'packageId': 'native-smoke-01', 'tasks': [
                    {'platform': 'x', 'account': 'demo_account', 'title': '秘密标题', 'body': '秘密正文'},
                    {'platform': 'x', 'account': 'demo_account2', 'title': '第二标题', 'body': '第二正文'},
                ]}, ensure_ascii=False), encoding='utf-8')
                package_path = out / 'package.json'
                built, _ = cli('build', str(drafts), '--out', str(package_path), '--tool', 'opencode')
                assert built['ok'] and built['taskCount'] == 2 and built['imageTasks'] == 0
                validated, _ = cli('validate', str(package_path))
                assert validated['ok'] and validated['taskCount'] == 2

                proposed, _ = cli('propose', str(package_path))
                assert proposed['ok'] and proposed['requiresUserApproval'] is True and proposed['duplicate'] is False
                duplicate, _ = cli('propose', str(package_path))
                assert duplicate['ok'] and duplicate['duplicate'] is True and duplicate['proposalId'] == proposed['proposalId']
                listing, _ = cli('proposals')
                assert listing['ok'] and len(listing['proposals']) == 1 and listing['proposals'][0]['taskCount'] == 2
                clean = json.dumps(listing, ensure_ascii=False)
                for secret in ['秘密标题', '秘密正文', '第二标题', '第二正文', 'demo_account', 'demo_account2']:
                    assert secret not in clean

                # Summary is redacted even with existing tasks containing private text.
                page.evaluate("(m) => chrome.runtime.sendMessage(m)", {'type': 'import', 'tasks': [{'platform': 'weibo', 'account': '123', 'title': '秘密微博', 'body': '秘密微博正文'}]})
                summary, _ = cli('summary')
                summary_json = json.dumps(summary, ensure_ascii=False)
                assert summary['ok'] and summary['summary']['counts']['tasks'] >= 1
                for secret in ['秘密微博', '秘密微博正文', '秘密标题', '秘密正文', 'demo_account']:
                    assert secret not in summary_json

                # Image package: CLI validate/build allows metadata, propose refuses and requires panel import.
                img_drafts = out / 'img-drafts.json'
                img_drafts.write_text(json.dumps({'tasks': [{'platform': 'x', 'account': 'demo_account', 'body': '带图任务', 'images': [
                    {'name': 'cover.png', 'digest': 'b' * 64, 'type': 'image/png', 'width': 1080, 'height': 1440, 'size': 1234}
                ]}]}, ensure_ascii=False), encoding='utf-8')
                img_pkg = out / 'img-package.json'
                cli('build', str(img_drafts), '--out', str(img_pkg), '--tool', 'opencode')
                img_propose, code = cli('propose', str(img_pkg), expect_ok=False)
                assert code == 1 and img_propose['code'] == 'IMAGES_REQUIRE_PANEL_IMPORT'

                # The side panel displays the pending proposal; only an explicit click imports it.
                page.get_by_role('button', name='待发布', exact=True).click()
                page.get_by_text('AI 待确认任务包（1）', exact=True).wait_for()
                assert page.evaluate("document.querySelectorAll('#group-draft article').length") == 1  # only the weibo task
                page.get_by_role('button', name='导入为草稿', exact=True).click()
                page.locator('#message', has_text='任务包已导入为草稿').wait_for()
                assert page.evaluate("document.querySelectorAll('#group-draft article').length") == 3
                after, _ = cli('proposals')
                assert after['ok'] and after['proposals'] == []
                summary2, _ = cli('summary')
                assert summary2['summary']['counts']['tasks'] == 3
                status_text = page.locator('#bridge-status').text_content()
                assert '本地桥已连接' in status_text

                # MCP stdio wrapper forwards only read/propose tools through the same restricted bridge.
                mcp_pkg = {'format': 'social-publish-task-package', 'version': 1, 'producer': {'tool': 'mcp-smoke', 'version': '1'}, 'tasks': [
                    {'platform': 'x', 'account': 'mcp_user', 'title': 'MCP 秘密标题', 'body': 'MCP 秘密正文'},
                ]}
                lines = [
                    {'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {'protocolVersion': '2025-06-18'}},
                    {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
                    {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call', 'params': {'name': 'spa_capabilities', 'arguments': {}}},
                    {'jsonrpc': '2.0', 'id': 3, 'method': 'tools/call', 'params': {'name': 'spa_read_summary', 'arguments': {}}},
                    {'jsonrpc': '2.0', 'id': 4, 'method': 'tools/call', 'params': {'name': 'spa_propose_package', 'arguments': {'package': mcp_pkg}}},
                    {'jsonrpc': '2.0', 'id': 5, 'method': 'tools/call', 'params': {'name': 'spa_list_proposals', 'arguments': {}}},
                ]
                mcp = subprocess.run([NODE, str(ROOT / 'tools' / 'spa-mcp.mjs')], input='\n'.join(json.dumps(x) for x in lines) + '\n',
                                     capture_output=True, text=True, timeout=40, env={**os.environ, 'SPA_BRIDGE_DIR': str(RUNTIME)})
                assert mcp.returncode == 0, mcp.stderr
                out_lines = [json.loads(x) for x in mcp.stdout.strip().split('\n')]
                by_id = {x['id']: x for x in out_lines}
                caps_mcp = json.loads(by_id[2]['result']['content'][0]['text'])
                assert caps_mcp['ok'] and caps_mcp['extensionVersion'] == '0.6.0' and caps_mcp['adapterVersion'] == 'xhs-dom-2'
                assert 'task.package.propose' in caps_mcp['actions'] and 'task.import' in caps_mcp['forbidden']
                summary_mcp = json.loads(by_id[3]['result']['content'][0]['text'])
                assert summary_mcp['ok'] and summary_mcp['summary']['counts']['tasks'] == 3
                proposed_mcp = json.loads(by_id[4]['result']['content'][0]['text'])
                assert proposed_mcp['ok'] and proposed_mcp['requiresUserApproval'] is True
                listing_mcp = json.loads(by_id[5]['result']['content'][0]['text'])
                assert listing_mcp['ok'] and len(listing_mcp['proposals']) == 1
                assert 'MCP 秘密标题' not in mcp.stdout and 'MCP 秘密正文' not in mcp.stdout and 'mcp_user' not in mcp.stdout

                assert not requests and not errors, (requests, errors)
                print(json.dumps({'result': 'PASS', 'checks': [
                    'native host connects from production unpacked extension',
                    'CLI ping/capabilities', 'host rejects bad token / bad protocol / forbidden action',
                    'build+validate+propose+dedupe+list', 'proposal/summary redact private text',
                    'image package propose refused with panel-import guidance',
                    'user click imports proposal into drafts', 'MCP stdio read/propose through restricted bridge', 'bridge status visible', 'zero HTTPS requests', 'zero page errors',
                ]}, ensure_ascii=False))
            finally:
                ctx.close()
    # Host should release its socket after Chrome closes the native port.
    deadline = time.time() + 5
    while time.time() < deadline and (RUNTIME / 'bridge.sock').exists():
        time.sleep(0.1)


if __name__ == '__main__':
    run()