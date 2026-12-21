"""Real MV3 v0.4 UI regression: package+image import, proposals, one-click conflict UI,
history filters/pagination/annotations, layered exports, incremental render identity.
All HTTPS blocked; synthetic data only."""
import base64
import hashlib
import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')


def run():
    with tempfile.TemporaryDirectory(prefix='spa-v04-', dir=os.environ['TMPDIR']) as profile, \
         tempfile.TemporaryDirectory(prefix='spa-v04-out-', dir=os.environ['TMPDIR']) as outdir:
        out = Path(outdir)
        png = out / 'cover.png'
        png.write_bytes(PNG)
        digest = hashlib.sha256(PNG).hexdigest()

        def write(name, obj):
            path = out / name
            path.write_text(json.dumps(obj, ensure_ascii=False), encoding='utf-8')
            return str(path)

        package = {
            'format': 'social-publish-task-package', 'version': 1, 'packageId': 'smoke-pkg-01',
            'producer': {'tool': 'opencode', 'version': '1.2.3'},
            'tasks': [
                {'platform': 'xhs', 'profile': '主号', 'clientTaskId': 'xhs-1', 'title': '带图小红书', 'body': '小红书合成正文', 'tags': ['图片', '测试'], 'images': [{'name': 'cover.png'}]},
                {'platform': 'x', 'account': 'demo_account', 'clientTaskId': 'x-1', 'title': 'X 文本任务', 'body': 'X 合成正文', 'tags': ['文本']},
            ],
        }
        package_path = write('package.json', package)
        bad_package = write('bad-package.json', {
            'format': 'social-publish-task-package', 'version': 1, 'producer': {'tool': 'evil', 'version': '1'},
            'tasks': [{'platform': 'x', 'account': 'demo_account', 'body': '注入', 'status': 'published_recorded'}],
        })

        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                profile, executable_path=os.environ['CHROME_BIN'], headless=True,
                args=[f'--disable-extensions-except={ROOT / "extension"}', f'--load-extension={ROOT / "extension"}'],
                permissions=['clipboard-read', 'clipboard-write'],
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

                # Seed a personal-attested profile through the real core reducer (UI connect needs a live XHS tab).
                seeded = page.evaluate("""async () => {
                  const {emptyState, reduce} = await import('./core.js');
                  let n = 0; const env = {id: () => `seed-${++n}`, now: () => new Date().toISOString()};
                  const s = reduce(emptyState(), {type: 'profile_save', identity: {nickname: '合成账号', stableId: 'stable_abc'}, alias: '主号', attested: true, sessionId: 'session-1'}, env);
                  await chrome.storage.local.set({queue: s});
                  return s;
                }""")
                profile_id = seeded['profiles'][0]['id']
                page.wait_for_selector('#profile option', state='attached')

                # 1. Package import with image + metadata; image is cached for preview without persistence.
                page.locator('#package-import').set_input_files([package_path, str(png)])
                page.locator('#message', has_text='任务包已导入 2 条草稿').wait_for()
                state = call({'type': 'list'})['state']
                assert len(state['tasks']) == 2
                xhs_task = next(t for t in state['tasks'] if t['platform'] == 'xhs')
                assert xhs_task['account'] == profile_id and xhs_task['accountProfileId'] == profile_id and xhs_task['platformAccountId'] == 'stable_abc'
                assert xhs_task['media'] == {'digest': digest, 'type': 'image/png', 'width': 1, 'height': 1, 'size': len(PNG), 'name': 'cover.png'}
                assert xhs_task['source'] == {'tool': 'opencode', 'version': '1.2.3', 'packageId': 'smoke-pkg-01'}
                xhs_card = page.locator('#group-draft article').filter(has=page.get_by_role('heading', name='带图小红书', exact=True))
                xhs_card.wait_for()
                xhs_card.locator('img[alt="所选封面"]').wait_for()
                assert xhs_card.locator('img[alt="所选封面"]').evaluate('(e)=>e.complete && e.naturalWidth===1')
                assert xhs_card.locator('input[aria-label="小红书单图"]').count() == 1

                # 2. Incremental render: unchanged task card node is preserved by refresh; unrelated import only adds one card.
                page.locator('#group-draft article').first.wait_for()
                handle = xhs_card.element_handle()
                call({'type': 'import', 'tasks': [{'platform': 'weibo', 'account': '123', 'title': '增量任务', 'body': '增量正文'}]})
                page.locator('#group-draft article').nth(2).wait_for()
                assert handle.evaluate('(e)=>e.isConnected')
                page.get_by_role('button', name='刷新队列', exact=True).click()
                page.wait_for_timeout(150)
                assert handle.evaluate('(e)=>e.isConnected')

                # 3. Invalid package fails atomically with field/state-injection rejection.
                page.locator('#package-import').set_input_files(bad_package)
                page.locator('#message', has_text='发生什么').wait_for()
                assert len(call({'type': 'list'})['state']['tasks']) == 3

                # 4. Proposal appears only as pending; clicking imports it; no automatic state mutation.
                page.evaluate("""async () => {
                  const {reduce} = await import('./core.js');
                  const s = (await chrome.runtime.sendMessage({type: 'list'})).state;
                  const pkg = {format: 'social-publish-task-package', version: 1, packageId: 'proposal-ui-pkg', producer: {tool: 'orca', version: '0.9'}, tasks: [
                    {platform: 'x', account: 'demo_account', title: '提案任务', body: '提案正文'},
                    {platform: 'xhs', profile: '主号', title: '提案小红书', body: '提案小红书正文'}
                  ]};
                  const next = reduce(s, {type: 'proposal_add', id: 'proposal-ui-0001', package: pkg}, {id: () => 'x', now: () => new Date().toISOString()});
                  await chrome.storage.local.set({queue: next});
                }""")
                page.get_by_text('AI 待确认任务包（1）', exact=True).wait_for()
                assert len(call({'type': 'list'})['state']['tasks']) == 3
                page.get_by_role('button', name='导入为草稿', exact=True).click()
                page.locator('#message', has_text='任务包已导入为草稿').wait_for()
                state = call({'type': 'list'})['state']
                assert len(state['tasks']) == 5 and state['proposals'] == []
                assert next(t for t in state['tasks'] if t['title'] == '提案小红书')['source']['tool'] == 'orca'

                # 5. One-click conflict resolution UI: guards, draft flow, archive flow.
                def make_conflict(title, body, receipt_url):
                    t = call({'type': 'import', 'tasks': [{'platform': 'x', 'account': 'demo_account', 'title': title, 'body': body}]})['state']['tasks'][-1]
                    cc = {'id': t['id'], 'revision': t['revision'], 'platform': 'x', 'account': 'demo_account'}
                    call({'type': 'confirm', **cc, 'reviewed': True})
                    call({'type': 'handoff', **cc})
                    r = page.evaluate("""async ([id, receiptUrl]) => {
                      const {exportBackup} = await import('./core.js');
                      const s = (await chrome.runtime.sendMessage({type: 'list'})).state;
                      const backup = exportBackup(s);
                      const remote = backup.state.tasks.find((x) => x.id === id);
                      remote.status = 'published_recorded';
                      remote.receipt = {url: receiptUrl, account: 'demo_account', recordedAt: new Date().toISOString(), verification: 'user_recorded_not_remotely_verified'};
                      remote.log.push({at: new Date().toISOString(), event: 'incoming-receipt'});
                      const res = await chrome.runtime.sendMessage({type: 'restore', backup});
                      return res;
                    }""", [t['id'], receipt_url])
                    assert r['ok'], r
                    merged = next(x for x in r['state']['tasks'] if x['id'] == t['id'])
                    assert merged['restoreConflict'] and merged['status'] == 'submission_unknown'
                    return t['id']

                conflict_id = make_conflict('冲突草稿任务', '冲突正文', 'https://x.com/demo_account/status/999')
                card = page.locator('#group-attention article').filter(has_text='冲突草稿任务')
                card.wait_for()
                assert '恢复冲突' in card.inner_text()
                card.get_by_role('button', name='一键处理恢复冲突', exact=True).click()
                card.locator('.conflict-resolve').wait_for()
                assert page.evaluate("document.activeElement.value") == 'draft'
                card.get_by_role('button', name='确认处理恢复冲突', exact=True).click()
                card.locator('[role="status"]', has_text='请先勾选对应的人工确认声明').wait_for()
                assert next(x for x in call({'type': 'list'})['state']['tasks'] if x['id'] == conflict_id)['restoreConflict']
                card.get_by_label('我已在目标账号核查，确认此稿未发布', exact=True).check()
                card.get_by_label('冲突处理核查依据', exact=True).fill('已在目标账号主页与草稿箱核对未见该稿')
                card.get_by_role('button', name='确认处理恢复冲突', exact=True).click()
                page.locator('#message', has_text='恢复冲突已解除并恢复为草稿').wait_for()
                resolved = next(x for x in call({'type': 'list'})['state']['tasks'] if x['id'] == conflict_id)
                assert resolved['status'] == 'draft' and 'restoreConflict' not in resolved
                assert resolved['conflictResolution']['choice'] == 'draft' and len(resolved['conflictResolution']['records']) == 2
                page.locator('#group-draft article').filter(has_text='冲突草稿任务').wait_for()
                assert page.locator('#group-attention article').filter(has_text='冲突草稿任务').count() == 0

                archive_id = make_conflict('归档冲突任务', '归档冲突正文', 'https://x.com/demo_account/status/777')
                card = page.locator('#group-attention article').filter(has_text='归档冲突任务')
                card.wait_for()
                card.get_by_role('button', name='一键处理恢复冲突', exact=True).click()
                card.locator('input[type="radio"][value="archive"]').check()
                card.get_by_label('我确认仅归档留证，不再发送', exact=True).check()
                card.get_by_role('button', name='确认处理恢复冲突', exact=True).click()
                page.locator('#message', has_text='恢复冲突已归档留证').wait_for()
                state = call({'type': 'list'})['state']
                assert not any(x['id'] == archive_id for x in state['tasks'])
                archived = next(x for x in state['archives'] if x['id'] == archive_id)
                assert archived['status'] == 'submission_unknown' and archived['conflictResolution']['choice'] == 'archive'
                assert len(archived['restoreConflict']['records']) == 2

                # 6. History view: archived badges + audit details + annotation edit.
                page.get_by_role('button', name='发布记录', exact=True).click()
                hcard = page.locator('#history-list article').filter(has_text='归档冲突任务')
                hcard.wait_for()
                text = hcard.inner_text()
                assert '已归档' in text and '恢复冲突留证' in text
                hcard.locator('summary', has_text='冲突审计记录（2 条）').click()
                assert '记录 1' in hcard.inner_text() and '记录 2' in hcard.inner_text()
                hcard.locator('summary', has_text='备注与标签').click()
                hcard.get_by_label('归档备注', exact=True).fill('人工复核完成')
                hcard.get_by_label('标签（逗号分隔）', exact=True).fill('复盘, 春季, 复盘')
                hcard.get_by_role('button', name='保存备注与标签', exact=True).click()
                page.locator('#message', has_text='已保存备注与标签').wait_for()
                archived = next(x for x in call({'type': 'list'})['state']['archives'] if x['id'] == archive_id)
                assert archived['note'] == '人工复核完成' and archived['tags'] == ['复盘', '春季']

                # 7. History pagination + filters (seed 35 more valid archives; 36 total).
                page.evaluate("""async () => {
                  const s = (await chrome.runtime.sendMessage({type: 'list'})).state;
                  const base = s.archives[0];
                  for (let i = 0; i < 35; i++) {
                    const c = structuredClone(base);
                    delete c.restoreConflict; delete c.conflictResolution;
                    c.id = `hist-${i}`; c.title = `历史条目 ${i}`; c.body = `历史正文 ${i}`; c.note = undefined; c.tags = ['批量'];
                    c.archivedAt = new Date(Date.UTC(2026, 0, 1 + i)).toISOString();
                    c.receipt = {url: `https://x.com/demo_account/status/${1000 + i}`, account: 'demo_account', recordedAt: c.archivedAt, verification: 'user_recorded_not_remotely_verified'};
                    c.log = [{at: c.archivedAt, event: 'synthetic_archive'}];
                    s.archives.push(c);
                  }
                  await chrome.storage.local.set({queue: s});
                }""")
                page.locator('#history-count', has_text='共 36 条 · 显示 30 条').wait_for()
                assert page.locator('#history-more').is_visible()
                page.locator('#history-more').click()
                page.locator('#history-count', has_text='共 36 条 · 显示 36 条').wait_for()
                assert not page.locator('#history-more').is_visible()
                page.locator('#history-query').fill('历史条目 34')
                page.locator('#history-count', has_text='共 1 条 · 显示 1 条').wait_for()
                assert page.locator('#history-list article').count() == 1
                page.locator('#history-query').fill('')
                page.locator('#history-status').select_option('published_recorded')
                page.locator('#history-count', has_text='共 0 条').wait_for()
                assert page.locator('#history-empty').is_visible()
                page.locator('#history-status').select_option('')
                page.locator('#history-query').fill('人工复核完成')
                page.locator('#history-count', has_text='共 1 条 · 显示 1 条').wait_for()
                assert page.locator('#history-list article').count() == 1
                page.locator('#history-query').fill('')

                # 8. Settings exports: redacted result, full result, redacted diagnostic.
                page.get_by_role('button', name='设置', exact=True).click()
                with page.expect_download() as info:
                    page.get_by_role('button', name='导出脱敏结果包', exact=True).click()
                redacted = json.loads(Path(info.value.path()).read_text(encoding='utf-8'))
                assert redacted['format'] == 'social-publish-result-export' and redacted['version'] == 1 and redacted['redacted'] is True
                rj = json.dumps(redacted, ensure_ascii=False)
                for secret in ['X 合成正文', '小红书合成正文', 'demo_account', '冲突正文', '人工复核完成', 'https://x.com']:
                    assert secret not in rj, secret
                with page.expect_download() as info:
                    page.get_by_role('button', name='导出完整结果包', exact=True).click()
                full = json.loads(Path(info.value.path()).read_text(encoding='utf-8'))
                fj = json.dumps(full, ensure_ascii=False)
                assert 'X 合成正文' in fj and 'demo_account' in fj and '人工复核完成' in fj
                page.locator('summary', has_text='高级诊断').click()
                with page.expect_download() as info:
                    page.get_by_role('button', name='导出脱敏诊断', exact=True).click()
                diag = json.loads(Path(info.value.path()).read_text(encoding='utf-8'))
                assert diag['version'] == '0.5.0' and diag['schema'] == 4
                dj = json.dumps(diag, ensure_ascii=False)
                for secret in ['X 合成正文', 'demo_account', '合成账号', '冲突正文']:
                    assert secret not in dj, secret

                # 9. 320px layout on every view, zero HTTPS requests, zero page errors.
                page.set_viewport_size({'width': 320, 'height': 700})
                for label in ['待发布', '新建稿件', '发布记录', '设置']:
                    page.get_by_role('button', name=label, exact=True).click()
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), label
                assert not requests and not errors, (requests, errors)
                print(json.dumps({'result': 'PASS', 'browser': worker.evaluate("navigator.userAgent.match(/Chrome\\/([0-9.]+)/)?.[1]"), 'checks': [
                    'task package JSON+image import with metadata and session-only preview',
                    'incremental card identity preserved across unrelated import and refresh',
                    'invalid package rejected atomically',
                    'AI proposal visible as pending and imported only by explicit click',
                    'conflict one-click UI guards + draft resolution + audit records',
                    'conflict one-click archive moves to history with audit details',
                    'history annotation note/tags persisted',
                    'history pagination (30 -> 36) and keyword/status filters',
                    'redacted/full result export and redacted diagnostic',
                    '320px layout across all four views, zero HTTPS requests, zero page errors',
                ]}, ensure_ascii=False))
            finally:
                ctx.close()


if __name__ == '__main__':
    run()