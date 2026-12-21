"""Real MV3 v0.5 UI regression: receipt live precheck, restore preview+cancel/confirm,
profile reorder/delete guard, archive JSON/CSV export, conflict audit export, health check
without host permission, theme toggle/persistence, 320px layout. All HTTPS blocked."""
import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run():
    with tempfile.TemporaryDirectory(prefix='spa-v05-', dir=os.environ['TMPDIR']) as profile, \
         tempfile.TemporaryDirectory(prefix='spa-v05-out-', dir=os.environ['TMPDIR']) as outdir:
        out = Path(outdir)
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                profile, executable_path=os.environ['CHROME_BIN'], headless=True,
                args=[f'--disable-extensions-except={ROOT / "extension"}', f'--load-extension={ROOT / "extension"}'],
            )
            try:
                requests = []
                ctx.route('https://**/*', lambda r: (requests.append(r.request.url), r.abort()))
                worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
                ext_id = worker.url.split('/')[2]
                page = ctx.new_page()
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('dialog', lambda d: d.accept())
                page.goto(f'chrome-extension://{ext_id}/sidepanel.html')
                page.wait_for_selector('#tasks .empty')

                def call(m):
                    r = page.evaluate('(m)=>chrome.runtime.sendMessage(m)', m)
                    assert r['ok'], r
                    return r

                def state():
                    return call({'type': 'list'})['state']

                def wait(expr, timeout=15):
                    import time
                    until = time.time() + timeout
                    while time.time() < until:
                        if page.evaluate(expr):
                            return
                        time.sleep(0.05)
                    raise TimeoutError(expr)

                # Seed realistic state through the real core reducer: 2 profiles, archived task, conflict task, handed_off task, xhs draft.
                seed = page.evaluate("""async () => {
                  const core = await import('./core.js');
                  let n = 0; const env = {id: () => `seed-${++n}`, now: () => new Date().toISOString()};
                  let s = core.emptyState();
                  s = core.reduce(s, {type: 'profile_save', identity: {nickname: '合成账号', stableId: 'stable_abc'}, alias: '主号', attested: true, sessionId: 'session-1'}, env);
                  s = core.reduce(s, {type: 'profile_save', identity: {nickname: '备用账号', stableId: 'stable_def'}, alias: '副号', attested: true, sessionId: 'session-1'}, env);
                  const pkg = {format: 'social-publish-task-package', version: 1, producer: {tool: 'smoke', version: '1'}, tasks: [
                    {platform: 'xhs', profile: '主号', title: '小红书草稿', body: '草稿正文'},
                    {platform: 'x', account: 'demo_account', title: '历史已归档任务', body: '归档正文不应导出', tags: ['归档']},
                    {platform: 'x', account: 'demo_account', title: '冲突原始任务', body: '冲突原始私稿'},
                    {platform: 'x', account: 'receipt_user', title: '待回执任务', body: '待回执正文'},
                  ]};
                  s = core.reduce(s, {type: 'import_package', package: pkg}, env);
                  const find = (title) => s.tasks.find((t) => t.title === title);
                  const confirmHandoff = (t) => {
                    const c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
                    s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
                    s = core.reduce(s, {type: 'handoff', ...c}, env);
                  };
                  let t = find('历史已归档任务'); confirmHandoff(t);
                  s = core.reduce(s, {type: 'receipt', id: t.id, account: 'demo_account', url: 'https://x.com/demo_account/status/8001', attested: true}, env);
                  s = core.reduce(s, {type: 'archive', id: t.id}, env);
                  s = core.reduce(s, {type: 'annotate', id: t.id, note: '复盘备注"引号"', tags: ['=SUM(1,1)', '归档']}, env);
                  t = find('冲突原始任务'); confirmHandoff(t);
                  s = core.reduce(s, {type: 'receipt', id: t.id, account: 'demo_account', url: 'https://x.com/demo_account/status/8002', attested: true}, env);
                  const backup = structuredClone(core.exportBackup(s));
                  const remote = backup.state.tasks.find((x) => x.id === t.id);
                  remote.status = 'published_recorded';
                  remote.receipt.url = 'https://x.com/demo_account/status/8003';
                  remote.log.push({at: new Date().toISOString(), event: 'incoming-receipt'});
                  s = core.reduce(s, {type: 'restore', backup}, env);
                  t = find('待回执任务'); confirmHandoff(t);
                  const conflict = s.tasks.find((x) => x.title === '冲突原始任务');
                  if (!conflict?.restoreConflict || conflict.restoreConflict.records.length !== 2) throw new Error('seed conflict failed');
                  await chrome.storage.local.set({queue: s});
                  return s;
                }""")
                pid_used = next(p['id'] for p in seed['profiles'] if p['alias'] == '主号')
                assert any(t.get('accountProfileId') == pid_used for t in seed['tasks'])
                assert any(t.get('restoreConflict') for t in seed['tasks'])
                page.reload()
                page.wait_for_selector('#tasks article.task-card')

                # 1. Receipt live precheck: updates as user types, never changes task status.
                card = page.locator('#group-attention article, #group-active article').filter(has=page.get_by_role('heading', name='待回执任务', exact=True))
                card.wait_for()
                card.locator('details.inline-details', has_text='人工记录发布回执').locator('summary').click()
                inp = card.locator('input[aria-label="回执链接"]')
                chk = card.locator('.receipt-check')
                inp.fill('https://x.com/other/status/1')
                wait("() => document.querySelector('.receipt-check[data-state=error]') !== null")
                assert 'RECEIPT_INVALID' in chk.text_content()
                inp.fill('https://x.com/receipt_user/status/12345')
                wait("() => [...document.querySelectorAll('.receipt-check')].some(e=>e.dataset.state==='ok')")
                assert '仅为只读预检' in chk.text_content()
                task_after = next(t for t in state()['tasks'] if t['title'] == '待回执任务')
                assert task_after['status'] == 'handed_off' and not task_after['receipt'], task_after

                # 2. Settings: profile reorder + guarded delete; health without permission; error-code table.
                page.get_by_role('button', name='设置', exact=True).click()
                page.locator('#profiles .profile-row').first.wait_for()
                rows = page.locator('#profiles .profile-row')
                assert rows.count() == 2
                assert '主号' in rows.nth(0).text_content() and '副号' in rows.nth(1).text_content()
                assert rows.nth(0).locator('button', has_text='删除').is_disabled()
                assert '引用' in (rows.nth(0).locator('button', has_text='删除').get_attribute('title') or '')
                assert not rows.nth(1).locator('button', has_text='删除').is_disabled()
                page.get_by_role('button', name='上移账号 副号', exact=True).click()
                wait("() => document.querySelector('#profiles .profile-row b').textContent === '副号'")
                rows.nth(0).locator('button', has_text='删除').click()
                wait("() => document.querySelectorAll('#profiles .profile-row').length === 1")
                assert '主号' in rows.nth(0).text_content()

                page.locator('details', has_text='错误码统一表').locator('summary').click()
                assert page.locator('.code-row').count() == 12
                assert 'MEDIA_BASELINE_CHANGED' in page.locator('.code-row').first.locator('code').all_text_contents() or page.locator('.code-row').filter(has_text='MEDIA_BASELINE_CHANGED').count() == 1

                page.locator('#health-check').click()
                page.locator('#health-result .health-warning', has_text='PERMISSION_REQUIRED').wait_for()
                assert '缺少创作中心访问权限' in page.locator('#health-result').text_content()
                assert call({'type': 'xhs_health'})['health']['permission'] is False

                # 3. Restore preview: cancel leaves state untouched; confirm applies only after click.
                page.evaluate("""async () => {
                  const core = await import('./core.js');
                  let n = 0; const env = {id: () => `bak-${++n}`, now: () => new Date().toISOString()};
                  let s = core.reduce(core.emptyState(), {type: 'import', tasks: [{platform: 'x', account: 'demo_account', title: '从备份恢复的草稿', body: '备份草稿正文'}]}, env);
                  return core.exportBackup(s);
                }""")
                backup = page.evaluate("""async () => {
                  const core = await import('./core.js');
                  let n = 0; const env = {id: () => `bak-${++n}`, now: () => new Date().toISOString()};
                  const s = core.reduce(core.emptyState(), {type: 'import', tasks: [{platform: 'x', account: 'demo_account', title: '从备份恢复的草稿', body: '备份草稿正文'}]}, env);
                  return core.exportBackup(s);
                }""")
                backup_path = out / 'backup.json'
                backup_path.write_text(json.dumps(backup, ensure_ascii=False), encoding='utf-8')
                before_count = len(state()['tasks'])
                page.locator('#restore').set_input_files(str(backup_path))
                page.locator('#restore-preview .restore-card').wait_for()
                text = page.locator('#restore-preview').text_content()
                assert '恢复预检' in text and '新增任务' in text and '当前未改动任何数据' in text
                assert next(c for c in page.locator('#restore-preview .restore-cell').all_text_contents() if '新增任务' in c).strip().startswith('1')
                assert len(state()['tasks']) == before_count
                assert not any(t['title'] == '从备份恢复的草稿' for t in state()['tasks'])
                page.locator('#restore-preview').get_by_role('button', name='取消', exact=True).click()
                wait("() => document.querySelector('#restore-preview').children.length === 0")
                assert len(state()['tasks']) == before_count
                page.locator('#restore').set_input_files(str(backup_path))
                page.locator('#restore-preview .restore-card').wait_for()
                page.locator('#restore-preview').get_by_role('button', name='确认恢复', exact=True).click()
                wait(f"() => document.querySelector('#message').textContent.includes('恢复完成')")
                assert len(state()['tasks']) == before_count + 1
                assert any(t['title'] == '从备份恢复的草稿' for t in state()['tasks'])
                assert page.locator('#restore-preview').text_content().strip() == ''

                # 4. Archive JSON/CSV downloads: no body, formula neutralized, BOM present.
                page.get_by_role('button', name='发布记录', exact=True).click()
                page.wait_for_selector('#history-list article.task-card')
                with page.expect_download() as di:
                    page.locator('#export-archive-json').click()
                dl = di.value
                json_path = out / 'archive-summary.json'
                dl.save_as(json_path)
                summary = json.loads(json_path.read_text(encoding='utf-8'))
                assert summary['format'] == 'social-publish-archive-summary' and summary['count'] == 1
                assert summary['rows'][0]['title'] == '历史已归档任务'
                assert '归档正文不应导出' not in json.dumps(summary, ensure_ascii=False)
                assert '归档摘要（不含正文）' in page.locator('#message').text_content()

                with page.expect_download() as di:
                    page.locator('#export-archive-csv').click()
                dl = di.value
                csv_path = out / 'archive-summary.csv'
                dl.save_as(csv_path)
                raw = csv_path.read_bytes()
                assert raw.startswith(b'\xef\xbb\xbf')
                csv_text = raw.decode('utf-8')
                assert '"\'=SUM(1,1)、归档"' in csv_text and '复盘备注""引号""' in csv_text, csv_text
                assert '归档正文不应导出' not in csv_text
                assert '归档摘要 CSV（1 条，不含正文）' in page.locator('#message').text_content()

                # 5. Conflict audit export from settings results card.
                page.get_by_role('button', name='设置', exact=True).click()
                with page.expect_download() as di:
                    page.locator('#export-conflict-audit').click()
                dl = di.value
                audit_path = out / 'conflict-audit.json'
                dl.save_as(audit_path)
                audit = json.loads(audit_path.read_text(encoding='utf-8'))
                assert audit['format'] == 'social-publish-conflict-audit' and audit['count'] == 1
                assert len(audit['items'][0]['restoreConflict']['records']) == 2
                assert '冲突原始私稿' in json.dumps(audit, ensure_ascii=False)
                assert '已导出 1 条冲突审计记录' in page.locator('#message').text_content()

                # 6. Theme toggle persists in localStorage; default is dark.
                assert page.evaluate("() => document.documentElement.dataset.theme") == 'dark'
                page.locator('#theme-toggle').click()
                assert page.evaluate("() => document.documentElement.dataset.theme") == 'light'
                assert page.evaluate("() => localStorage.getItem('spa-theme')") == 'light'
                page.reload()
                page.wait_for_selector('#tasks article.task-card')
                assert page.evaluate("() => document.documentElement.dataset.theme") == 'light'
                page.locator('#theme-toggle').click()
                assert page.evaluate("() => document.documentElement.dataset.theme") == 'dark'

                # 7. 320px layout across all four views, no horizontal overflow.
                page.set_viewport_size({'width': 320, 'height': 800})
                for label in ['待发布', '新建稿件', '发布记录', '设置']:
                    page.get_by_role('button', name=label, exact=True).click()
                    page.wait_for_timeout(120)
                    overflow = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth")
                    assert overflow <= 1, (label, overflow)

                assert not requests, requests
                assert not errors, errors
                print(json.dumps({'result': 'PASS', 'browser': 'Chrome for Testing 148 (headless)', 'checks': [
                    'receipt live precheck without state change',
                    'restore preview cancel/confirm with zero writes before confirm',
                    'profile reorder + referenced delete guard + unused delete',
                    'health check without permission shows PERMISSION_REQUIRED',
                    'error code table 12 rows',
                    'archive summary JSON/CSV without body + CSV BOM + formula injection guard',
                    'conflict audit export preserves both records',
                    'dark default + theme toggle persisted',
                    '320px layout all four views', 'zero HTTPS requests', 'zero page errors',
                ]}, ensure_ascii=False))
            finally:
                ctx.close()


if __name__ == '__main__':
    run()
