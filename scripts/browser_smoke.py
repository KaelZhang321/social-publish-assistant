"""Optional real MV3 smoke test. Uses installed Playwright, isolated scratch profile.
No platform navigation, credentials, remote publishing or daily Chrome access.
"""
import json
import os
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
# Respect an existing caller-selected temporary directory; otherwise use tempfile.
_tmpdir = os.environ.get('TMPDIR')
SCRATCH = _tmpdir if _tmpdir and Path(_tmpdir).is_dir() else None

def run():
    with tempfile.TemporaryDirectory(prefix='social-assistant-browser-', dir=SCRATCH) as profile:
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                profile, executable_path=os.environ.get('CHROME_BIN', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
                headless=True, args=[f'--disable-extensions-except={ROOT / "extension"}', f'--load-extension={ROOT / "extension"}', '--no-first-run'],
                permissions=['clipboard-read', 'clipboard-write'])
            try:
                worker = context.service_workers[0] if context.service_workers else context.wait_for_event('serviceworker', timeout=15000)
                extension_id = worker.url.split('/')[2]
                page = context.new_page()
                page.goto(f'chrome-extension://{extension_id}/sidepanel.html')
                page.wait_for_selector('#tasks p')
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                # Deny platform/network access throughout this test.
                requests = []
                def guard(route):
                    requests.append(route.request.url)
                    route.abort()
                context.route('https://**/*', guard)
                page.locator('#account').fill('demo_account')
                page.locator('#body').fill('Synthetic browser task. Not for publication.')
                page.locator('#save').click()
                page.wait_for_selector('article')
                assert page.locator('article').count() == 1
                page.get_by_role('button', name='复制正文', exact=True).click()
                page.wait_for_function("() => document.querySelector('#message').textContent.includes('已复制正文')")
                assert page.evaluate('navigator.clipboard.readText()') == 'Synthetic browser task. Not for publication.'
                page.locator('article input[type=checkbox]').check()
                page.get_by_role('button', name='确认此版本', exact=True).click()
                page.get_by_role('button', name='开始人工交接', exact=True).wait_for()
                page.get_by_role('button', name='编辑', exact=True).click()
                page.locator('#body').fill('Revised synthetic browser task. Not for publication.')
                page.locator('#save').click()
                page.wait_for_function("() => document.querySelector('article h2').textContent.includes('v2')")
                assert page.get_by_role('button', name='开始人工交接', exact=True).count() == 0
                page.locator('article input[type=checkbox]').check()
                page.get_by_role('button', name='确认此版本', exact=True).click()
                page.get_by_role('button', name='开始人工交接', exact=True).click()
                page.get_by_role('button', name='标记提交状态未知', exact=True).click()
                page.wait_for_function("() => document.querySelector('article strong').textContent === '提交状态未知'")
                page.reload()
                page.wait_for_function("() => document.querySelector('article strong')?.textContent === '提交状态未知'")
                assert page.get_by_role('button', name='开始人工交接', exact=True).count() == 0
                page.get_by_text('对账解锁（确认未发布）', exact=True).click()
                page.get_by_placeholder('重复输入账号', exact=True).fill('demo_account')
                page.get_by_placeholder('我已在目标账号核查，确认此稿未发布', exact=True).fill('我已在目标账号核查，确认此稿未发布')
                page.get_by_placeholder('具体核查位置和依据，至少 10 字，勿填写密码').fill('合成测试核查依据：没有访问平台也没有发布该稿件')
                page.get_by_label('确认未发布；若仍不确定，不得解锁重发').check()
                page.get_by_role('button', name='记录对账并退回草稿', exact=True).click()
                page.get_by_role('button', name='确认此版本', exact=True).wait_for()
                page.locator('article > label input[type=checkbox]').check()
                page.get_by_role('button', name='确认此版本', exact=True).click()
                page.get_by_role('button', name='开始人工交接', exact=True).click()
                page.get_by_text('人工记录发布回执', exact=True).click()
                page.get_by_placeholder('完整 HTTPS 作品 URL').fill('https://x.com/demo_account/status/123456789')
                page.get_by_placeholder('重复输入账号 demo_account', exact=True).fill('demo_account')
                page.get_by_label('我已在远端人工核对发布账号与完整正文；这是人工记录，不是远端验证').check()
                page.get_by_role('button', name='保存人工回执', exact=True).click()
                page.wait_for_function("() => document.querySelector('article strong').textContent === '用户记录已发布（未远端核验）'")
                # This is deliberately a synthetic unverified receipt, not a claim of publication.
                # JSON import path: duplicate canonical content is skipped.
                payload = [{'platform': 'x', 'account': 'demo_account', 'body': 'Revised synthetic browser task. Not for publication.'}, {'platform': 'weibo', 'account': '123456789', 'body': '<img src=x onerror=alert(1)> Synthetic import'}]
                page.locator('#import').set_input_files({'name': 'synthetic.json', 'mimeType': 'application/json', 'buffer': json.dumps(payload).encode()})
                page.wait_for_function("() => document.querySelectorAll('article').length === 2")
                assert page.locator('article img').count() == 0
                # Separate sidepanel page reads exact persisted state, then concurrently imports same task.
                second = context.new_page()
                second.goto(page.url)
                second.wait_for_function("() => document.querySelectorAll('article').length === 2")
                command = {'type': 'import', 'tasks': [{'platform': 'x', 'account': 'another_demo', 'body': 'Concurrent synthetic import'}]}
                page.evaluate('(command) => Promise.all(Array.from({length:10}, () => chrome.runtime.sendMessage(command)))', command)
                second.wait_for_function("() => document.querySelectorAll('article').length === 3")
                assert page.locator('article').count() == 3
                assert not errors, errors
                assert not requests, requests
                print(json.dumps({'result': 'PASS', 'browser': context.browser.version, 'extension_id': extension_id, 'checks': ['real MV3 worker loaded', 'manual task creation', 'clipboard round-trip', 'revision invalidates confirmation', 'manual handoff', 'unknown blocks re-handoff', 'reload persistence', 'explicit nonpublication reconciliation', 'synthetic user-recorded unverified receipt', 'JSON import deduplication', 'HTML renders as text', 'multi-page persistence and concurrent worker dedupe', 'no platform requests', 'no page errors']}, ensure_ascii=False, indent=2))
            finally:
                context.close()

if __name__ == '__main__':
    run()
