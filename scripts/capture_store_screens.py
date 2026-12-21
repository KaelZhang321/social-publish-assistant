"""Capture real v0.5 side-panel views for store screenshots (480x900 viewport)."""
import json, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path('/tmp/store_raw')
OUT.mkdir(exist_ok=True)
URL = 'https://creator.xiaohongshu.com/publish/publish?from=personal'

SEED = """async () => {
  const core = await import('./core.js');
  let n = 0; const env = {id: () => `web-${++n}`, now: () => new Date().toISOString()};
  let s = core.emptyState();
  s = core.reduce(s, {type: 'profile_save', identity: {nickname: '丽滋会 · 内容主理人', stableId: 'lizihui_01'}, alias: '主号', attested: true, sessionId: 's1'}, env);
  s = core.reduce(s, {type: 'profile_save', identity: {nickname: '永亮说AI', stableId: 'yongliang_ai'}, alias: '副号', attested: true, sessionId: 's1'}, env);
  s = core.reduce(s, {type: 'import', tasks: [
    {platform: 'xhs', account: s.profiles[0].id, accountProfileId: s.profiles[0].id, title: '会员日复盘：活动现场的三个可复用瞬间', body: '活动结束后，我们做了三件事：把现场素材按场景归档，把高频问题整理成选题，把可复用的流程写进 AI 工作台。', tags: ['复盘', '内容资产']},
    {platform: 'x', account: 'lizihui_brand', title: '会员日复盘：把一次活动拆成可复用的内容资产', body: '活动结束后，我们做了三件事：\\n\\n1. 把现场素材按“人物 / 场景 / 反馈”归档；\\n2. 把高频问题整理成下一轮选题；\\n3. 把可复用的流程写进 AI 工作台。\\n\\n不追求一次做完，而是让每次活动都留下可以继续生长的资产。', tags: ['复盘', '内容资产']},
    {platform: 'x', account: 'kaelzhang321', title: 'AI 工作台落地清单：从 3 个高频场景开始', body: '先找每天都会重复、又容易出错的三个动作。把输入、确认、产出和回读拆开，再决定哪一步交给 AI。', tags: ['工作台']},
    {platform: 'x', account: 'lizihui_ops', title: '发布流程复盘：为什么人工交接比全自动更稳', body: '把“发布”当成一次需要留痕的交接：确认内容、确认账号、人工提交、记录回执。自动化应该减少重复劳动，而不是绕过责任边界。', tags: ['方法论', '复盘']},
    {platform: 'x', account: 'lizihui_notes', title: '门店 AI 工作台：一线员工真正愿意用的 3 个细节', body: '少一步输入、看得见进度、出错能恢复。', tags: ['门店']},
  ]}, env);
  const find = (title) => s.tasks.find((t) => t.title === title);
  let t = find('会员日复盘：把一次活动拆成可复用的内容资产');
  let c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  t = find('发布流程复盘：为什么人工交接比全自动更稳'); c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  s = core.reduce(s, {type: 'receipt', id: t.id, account: t.account, url: 'https://x.com/lizihui_ops/status/1800000000000000001', attested: true}, env);
  s = core.reduce(s, {type: 'archive', id: t.id}, env);
  s = core.reduce(s, {type: 'annotate', id: t.id, note: '本周复盘已归档，可复用于月度分享', tags: ['方法论', '复盘']}, env);
  t = find('门店 AI 工作台：一线员工真正愿意用的 3 个细节'); c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  s = core.reduce(s, {type: 'receipt', id: t.id, account: t.account, url: 'https://x.com/lizihui_notes/status/1800000000000000002', attested: true}, env);
  await chrome.storage.local.set({queue: s});
  return s;
}"""

def run():
    with tempfile.TemporaryDirectory(prefix='spa-store-', dir=os.environ['TMPDIR']) as profile:
        ext = Path(profile) / 'extension'
        shutil.copytree(ROOT / 'extension', ext)
        m = json.loads((ext / 'manifest.json').read_text())
        m['host_permissions'] = m.pop('optional_host_permissions')
        (ext / 'manifest.json').write_text(json.dumps(m, ensure_ascii=False))
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(profile, executable_path=os.environ['CHROME_BIN'], headless=True,
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'], viewport={'width': 480, 'height': 900}, device_scale_factor=2)
            try:
                def route(r):
                    if r.request.is_navigation_request() and r.request.url.startswith('https://creator.xiaohongshu.com/'):
                        body = (ROOT / 'tests/fixtures/xhs-personal.html').read_text()
                        body = body.replace('合成个人号', '丽滋会 · 内容主理人').replace('</div>', '<span class="user-id">小红书号：lizihui_01</span></div>', 1)
                        r.fulfill(status=200, content_type='text/html', body=body)
                    else:
                        r.abort()
                ctx.route('https://**/*', route)
                worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
                ext_id = worker.url.split('/')[2]
                page = ctx.new_page()
                page.goto(f'chrome-extension://{ext_id}/sidepanel.html')
                page.wait_for_selector('#tasks .empty')
                page.evaluate(SEED)
                page.reload()
                page.wait_for_selector('#tasks article.task-card')
                page.wait_for_timeout(350)
                page.screenshot(path=str(OUT / 'pending.png'))
                # Open receipt details on handed-off card for a richer second state? Keep pending clean.

                page.get_by_role('button', name='发布记录', exact=True).click()
                page.wait_for_selector('#history-list article.task-card')
                page.wait_for_timeout(300)
                page.screenshot(path=str(OUT / 'history.png'))

                fixture = ctx.new_page()
                fixture.goto(URL)
                fixture.wait_for_timeout(300)
                page.get_by_role('button', name='设置', exact=True).click()
                page.locator('#health-check').click()
                page.locator('#health-result .health-tab').wait_for()
                page.wait_for_timeout(300)
                # Screenshot 1: top of settings (profiles + health start)
                page.screenshot(path=str(OUT / 'settings_top.png'))
                # Screenshot 2: scroll so health result is framed under sticky header.
                page.evaluate("() => { const el = document.querySelector('#health-check'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 190); }")
                page.wait_for_timeout(250)
                page.screenshot(path=str(OUT / 'settings_health.png'))
                print('captured', ext_id)
            finally:
                ctx.close()

if __name__ == '__main__':
    run()
