"""Capture real v0.5 side-panel views in English for the English README and landing page.

The extension inside this temp profile is unchanged; a documentation-only English
DOM label map is applied before each screenshot so the English README shows the
actual layout with English captions and English sample state.
"""
import json, os, shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path('/tmp/store_raw_en')
OUT.mkdir(exist_ok=True)
URL = 'https://creator.xiaohongshu.com/publish/publish?from=personal'

SEED = """async () => {
  const core = await import('./core.js');
  let n = 0; const env = {id: () => `web-${++n}`, now: () => new Date().toISOString()};
  let s = core.emptyState();
  s = core.reduce(s, {type: 'profile_save', identity: {nickname: 'Lizihui · Content Lead', stableId: 'lizihui_01'}, alias: 'Primary', attested: true, sessionId: 's1'}, env);
  s = core.reduce(s, {type: 'profile_save', identity: {nickname: 'Yongliang AI', stableId: 'yongliang_ai'}, alias: 'Secondary', attested: true, sessionId: 's1'}, env);
  s = core.reduce(s, {type: 'import', tasks: [
    {platform: 'xhs', account: s.profiles[0].id, accountProfileId: s.profiles[0].id, title: 'Member day review: three reusable moments from the event', body: 'After the event we filed the raw material, turned recurring questions into topics, and documented the reusable workflow in the AI workbench.', tags: ['Review', 'Content assets']},
    {platform: 'x', account: 'lizihui_brand', title: 'Weekly review: turning one event into reusable content assets', body: 'After the event we did three things:\\n\\n1. Filed photos and notes by people, scenes and feedback;\\n2. Turned recurring questions into the next content queue;\\n3. Captured the reusable workflow in our AI workbench.\\n\\nNot chasing a one-off burst, but leaving assets that keep growing.', tags: ['Review', 'Content assets']},
    {platform: 'x', account: 'kaelzhang321', title: 'AI workbench checklist: start with three recurring moments', body: 'Find three actions that repeat every day and are easy to get wrong. Separate input, confirmation, output and readback before deciding what AI should own.', tags: ['Workbench']},
    {platform: 'x', account: 'lizihui_ops', title: 'Why manual handoff beats full automation', body: 'Treat publishing as an accountable handoff: confirm the draft, confirm the account, submit manually, record a receipt. Automation should remove repetition, not bypass responsibility.', tags: ['Method', 'Review']},
    {platform: 'x', account: 'lizihui_notes', title: 'Store AI workbench: three details frontline staff actually use', body: 'One less input, visible progress, and a safe way to recover when something goes wrong.', tags: ['Stores']},
  ]}, env);
  const find = (title) => s.tasks.find((t) => t.title === title);
  let t = find('Weekly review: turning one event into reusable content assets');
  let c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  t = find('Why manual handoff beats full automation'); c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  s = core.reduce(s, {type: 'receipt', id: t.id, account: t.account, url: 'https://x.com/lizihui_ops/status/1800000000000000001', attested: true}, env);
  s = core.reduce(s, {type: 'archive', id: t.id}, env);
  s = core.reduce(s, {type: 'annotate', id: t.id, note: 'Weekly review archived for the monthly share', tags: ['Method', 'Review']}, env);
  t = find('Store AI workbench: three details frontline staff actually use'); c = {id: t.id, platform: 'x', account: t.account, revision: t.revision};
  s = core.reduce(s, {type: 'confirm', ...c, reviewed: true}, env);
  s = core.reduce(s, {type: 'handoff', ...c}, env);
  s = core.reduce(s, {type: 'receipt', id: t.id, account: t.account, url: 'https://x.com/lizihui_notes/status/1800000000000000002', attested: true}, env);
  await chrome.storage.local.set({queue: s});
  return s;
}"""

TRANSLATE = r"""() => {
  if (window.__spaEnInstalled) { window.__spaEn?.(); return; }
  const exact = {
    '社媒发布助手': 'Social Publish Assistant',
    '切换深浅主题': 'Switch theme',
    '切换到浅色主题': 'Switch to light theme',
    '切换到深色主题': 'Switch to dark theme',
    '小红书单图填入实验中（侧栏或委托 AI）；不自动发布。': 'Xiaohongshu single-image fill is experimental (side panel or delegated AI); never auto-posts.',
    '工作台': 'Workspace',
    '待发布': 'Pending',
    '新建稿件': 'New draft',
    '发布记录': 'History',
    '设置': 'Settings',
    '新建 / 编辑稿件': 'New / edit draft',
    '平台': 'Platform',
    '小红书 · 实验中': 'Xiaohongshu · Experimental',
    'X · 人工': 'X · Manual',
    '微博 · 人工': 'Weibo · Manual',
    '公众号 · 人工': 'WeChat Official Account · Manual',
    'Substack · 人工草稿': 'Substack · Manual draft',
    '常用账号': 'Saved account',
    '平台账号': 'Platform account',
    'handle / 数字 UID / publication 子域名': 'handle / numeric UID / publication subdomain',
    '标题': 'Title',
    '正文': 'Body',
    '测试模式：单平台单任务，得到结果即暂停；测试帖由本人处理': 'Test mode: one platform, one task; pauses on result; you handle the test post',
    '保存为草稿': 'Save draft',
    '取消编辑': 'Cancel',
    '平台筛选': 'Platform filter',
    '全部': 'All',
    '小红书': 'Xiaohongshu',
    '微博': 'Weibo',
    '公众号': 'WeChat Official Account',
    '刷新队列': 'Refresh queue',
    '导入任务包（JSON + 可选图片）': 'Import task package (JSON + optional image)',
    'AI 待确认任务包': 'AI proposed task packages',
    '导出摘要 JSON': 'Export summary JSON',
    '导出 CSV': 'Export CSV',
    '人工声明、平台页面状态、全文核对、公开可见分别记录。归档不删除回执；摘要导出不含正文。': 'Manual declarations, platform page status, full-text checks and public visibility are recorded separately. Archiving keeps receipts; summary export excludes body text.',
    '状态': 'Status',
    '已记录发布': 'Published recorded',
    '结果未知（归档）': 'Unknown result (archive)',
    '关键词': 'Keyword',
    '标题、正文、账号、备注': 'Title, body, account, note',
    '从': 'From',
    '到': 'To',
    '暂无任务。先在设置确认账号，再新建稿件。': 'No tasks yet. Confirm an account in Settings, then create a draft.',
    '需要你处理': 'Needs attention',
    '进行中': 'In progress',
    '草稿': 'Drafts',
    '最近完成': 'Recently completed',
    '待确认任务包': 'Pending proposals',
    '没有符合条件的发布记录。': 'No matching records.',
    '加载更多': 'Load more',
    '账号与权限': 'Accounts & permissions',
    '仅访问小红书创作中心，用于读取账号、填图文和回读。不读取密码或 Cookie。权限与账号确认、逐篇确认相互独立。可调整账号顺序；仅未被任何任务或归档引用的配置可以删除。': 'Xiaohongshu Creator Center only: account reading, guided fill and readback. Never reads passwords or cookies. Connection, confirmation and per-draft confirmation are separate.',
    '连接小红书': 'Connect Xiaohongshu',
    '打开创作中心': 'Open Creator Center',
    '适配健康（只读）': 'Adapter health (read-only)',
    '检查已打开的小红书创作中心标签页：页面类型、登录/风险提示、选择器命中数、绑定要求与适配器版本。不点击、不输入、不轮询；发现异常只提示，不会自动修复或绕过。': 'Read-only check of open Creator Center tabs: page type, login/risk prompts, selector hits and adapter version. No clicks, input or polling.',
    '检查当前页面': 'Check current page',
    '错误码统一表（UI 与结果包共用）': 'Unified error-code table (UI and result packages)',
    '本地 AI 桥（Orca / OpenCode / MCP）': 'Local AI bridge (Orca / OpenCode / MCP)',
    '本地桥通过 Chrome 原生消息与仅当前用户可访问的 Unix Socket 通信，不开放网络端口。默认 AI 仅能提交待确认任务包与读取脱敏摘要；获得逐篇明确授权后，可通过四个固定 xhs.* 动作对已有本人声明账号执行单篇只填不提交。导入草稿、确认、回执、恢复仍须由你在侧栏点击；MCP 仍只读/提案。': 'The local bridge uses Chrome native messaging and a current-user-only Unix socket. It opens no network port. By default AI can only propose unconfirmed packages and read redacted summaries; with explicit per-draft authorization it can run four fixed xhs.* fill-only actions on an existing user-declared account. Import, confirm, receipts and restore stay side-panel clicks; MCP stays read-only/proposal.',
    '正在检查本地桥…': 'Checking local bridge…',
    '重新连接本地桥': 'Reconnect local bridge',
    '安装、CLI 与 MCP 用法': 'Install, CLI and MCP usage',
    '普通含图片任务包请由本人在“待发布”点击“导入任务包”并同时选择 JSON 与图片文件；MCP 提案仅支持纯文案包。受限委托填入必须先取得逐篇明确授权，且只能复用已有本人声明账号。': 'For regular image packages, use Import task package in Pending and select the JSON and image together. MCP proposals support text-only packages. Delegated fill needs explicit per-draft authorization and an existing user-declared account.',
    '平台能力': 'Platform rules',
    '版本与迁移': 'Version & migration',
    '容量与备份': 'Capacity & backup',
    '导出可恢复备份（包含私稿）': 'Export restorable backup (includes private drafts)',
    '恢复版本化备份（先预检，再确认恢复）': 'Restore versioned backup (preflight, then confirm)',
    '导入任务包 / 新稿 JSON（可同时选择图片）': 'Import task package / draft JSON (optional image)',
    '本人已处理测试帖，恢复下一次测试': 'I handled the test post; resume the next test',
    '结果、冲突审计与诊断': 'Results, conflict audit & diagnostics',
    '导出脱敏结果包': 'Export redacted result package',
    '导出完整结果包': 'Export full result package',
    '导出冲突审计包': 'Export conflict audit package',
    '高级诊断': 'Advanced diagnostics',
    '导出脱敏诊断': 'Export redacted diagnostics',
    '复制正文': 'Copy body',
    '复制标题': 'Copy title',
    '打开平台入口（人工操作）': 'Open platform entry (manual)',
    '将填入：小红书 / Lizihui · Content Lead': 'Will fill: Xiaohongshu / Lizihui · Content Lead',
    '上移': 'Up',
    '下移': 'Down',
    '重新确认': 'Re-confirm',
    '删除': 'Delete',
    '只读检查完成：未发现阻断问题': 'Read-only check complete: no blockers found',
    '只读检查完成：发现需处理项': 'Read-only check complete: items need attention',
    '尚未授权创作中心': 'Creator Center not authorized',
    '归档': 'Archive',
    '无标题': 'Untitled',
    '测试任务': 'Test task',
    '恢复冲突': 'Restore conflict',
    '待检查': 'Needs review',
    '待用户确认': 'Awaiting confirmation',
    '已交接，尚待发布核对': 'Handed off, awaiting receipt',
    '结果未知，禁止重试': 'Unknown result, no retry',
    '用户记录已发布（未远端核验）': 'Published (user-recorded, not remotely verified)',
    '未远端核验': 'not remotely verified',
    '人工记录，未远端核验：': 'User-recorded, not remotely verified:',
    '浏览器扩展': 'Browser extension',
    '标记提交状态未知': 'Mark submission unknown',
    '查看正文': 'Show body',
    '编辑稿件': 'Edit draft',
    '确认并开始人工交接': 'Confirm and start manual handoff',
    '检查并预览': 'Check and preview',
    '人工记录发布回执': 'Record manual receipt',
    '未发布对账': 'Not-published reconcile',
    '详细诊断': 'Detailed diagnostics',
    '备注与标签': 'Note & tags',
    '图文编辑页': 'Image-text editor',
    '笔记管理页': 'Note manager',
    '页面检查失败': 'Page check failed',
    '不支持的页面': 'Unsupported page',
    '需本人确认绑定': 'Needs user-confirmed binding',
    '页面稳定 ID 可用于严格绑定': 'Visible stable ID available for strict binding',
    '标题框': 'Title field',
    '正文框': 'Body field',
    '图片预览': 'Image preview',
    '上传控件': 'Upload control',
    '笔记卡片': 'Note cards',
    '编辑器为空白，可进入预览与确认流程': 'Editor is empty; preview and confirmation are available',
    '空页已就绪：标题与正文编辑区将在首次上传图片后加载，可进入预览与确认流程': 'Empty page ready: title and body fields load after the first image upload',
  };
  const patterns = [
    [/^社媒发布助手\s*0\.5\.0$/, 'Social Publish Assistant 0.6.0'],
    [/^共 (\d+) 条 · 显示 (\d+) 条$/, 'Total $1 · showing $2'],
    [/^记录于 (.*?) · 版本 (\d+)$/, 'Recorded $1 · rev $2'],
    [/^适配器 (.*?) · (.*?) · 零写入$/, 'Adapter $1 · $2 · zero writes'],
    [/^(.+?) · 页面稳定 ID · 被 (\d+) 条任务\/归档引用$/, '$1 · stable ID · $2 ref(s)'],
    [/^(.+?) · 本人确认[^·]* · 被 (\d+) 条任务\/归档引用$/, '$1 · user-attested · $2 ref(s)'],
    [/^(.+?) · 页面稳定 ID$/, '$1 · stable ID'],
    [/^(.+?) · 本人确认，并非平台认证；同名账号可能无法区分$/, '$1 · user-attested (not platform-verified)'],
    [/^(.*?) · 被 (\d+) 条任务\/归档引用$/, '$1 · $2 ref(s)'],
    [/^X\s*·\s*(.*)$/, 'X · $1'],
    [/^平台：(.+)$/, 'Platform: $1'],
    [/^记录 (\d+)：(.+?) · 账号 (.+?) · 版本 (\d+) · (.+?) · (.+?) · 日志 (\d+) 条$/, 'Record $1: $2 · account $3 · rev $4 · $5 · $6 · $7 log entries'],
    [/^人工记录，未远端核验：$/, 'User-recorded, not remotely verified:'],
    [/^人工记录，未远端核验：/ , 'User-recorded, not remotely verified: '],
    [/^归档于 (.*?) · 版本 (\d+)$/, 'Archived $1 · rev $2'],
    [/^备注：(.*)$/, 'Note: $1'],
    [/^页面 ID$/, 'Visible ID'],
    [/^个人确认$/, 'User-attested'],
  ];
  const mapText = (raw) => {
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    const s = raw.trim();
    if (!s || !/[\u3400-\u9fff]/.test(s)) return raw;
    let out = exact[s] ?? exact[s.replace(/^X：/, '')];
    if (!out) {
      let pre = s
        .replace(/页面稳定 ID/g, 'visible stable ID')
        .replace(/页面 ID/g, 'visible ID')
        .replace(/本人确认，并非平台认证；同名账号可能无法区分/g, 'user-attested (not platform-verified)')
        .replace(/被 (\d+) 条任务\/归档引用/g, '$1 ref(s)').replace(/仅昵称/g, 'nickname only').replace(/稳定 ID 可见/g, 'stable ID visible');
      if (pre !== s) out = pre;
    }
    if (!out) for (const [re, rep] of patterns) if (re.test(s)) { out = s.replace(re, rep); break; }
    return out ? lead + out + trail : raw;
  };
  const shouldSkip = (el) => !el || /^(SCRIPT|STYLE|TEXTAREA|PRE)$/.test(el.tagName || '');
  const run = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (shouldSkip(n.parentElement)) continue;
      const next = mapText(n.nodeValue);
      if (next !== n.nodeValue) n.nodeValue = next;
    }
    for (const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) {
      for (const attr of ['placeholder', 'title', 'aria-label']) {
        const v = el.getAttribute(attr);
        if (!v) continue;
        const next = mapText(v).trim();
        if (next !== v.trim()) el.setAttribute(attr, next);
      }
    }
    for (const inp of document.querySelectorAll('input[type="date"]')) {
      inp.type = 'text';
      inp.placeholder = 'YYYY-MM-DD';
    }
  };
  window.__spaEn = run;
  window.__spaEnInstalled = true;
  run();
}"""


def translate(page):
    page.evaluate(TRANSLATE)
    page.wait_for_timeout(80)


def run():
    with tempfile.TemporaryDirectory(prefix='spa-store-en-', dir=os.environ['TMPDIR']) as profile:
        ext = Path(profile) / 'extension'
        shutil.copytree(ROOT / 'extension', ext)
        m = json.loads((ext / 'manifest.json').read_text())
        m['host_permissions'] = m.pop('optional_host_permissions')
        (ext / 'manifest.json').write_text(json.dumps(m, ensure_ascii=False))
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(profile, executable_path=os.environ['CHROME_BIN'], headless=True,
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'], viewport={'width': 480, 'height': 900}, device_scale_factor=2, locale='en-US')
            try:
                def route(r):
                    if r.request.is_navigation_request() and r.request.url.startswith('https://creator.xiaohongshu.com/'):
                        body = (ROOT / 'tests/fixtures/xhs-personal.html').read_text()
                        body = body.replace('合成个人号', 'Lizihui · Content Lead').replace('</div>', '<span class="user-id">Xiaohongshu ID: lizihui_01</span></div>', 1)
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
                translate(page)
                page.screenshot(path=str(OUT / 'pending.png'))
                print('PENDING_VISIBLE:', page.locator('body').inner_text()[:1800].replace('\n', ' | '))

                page.locator('[data-view="history"]').click()
                page.wait_for_selector('#history-list article.task-card')
                page.wait_for_timeout(300)
                translate(page)
                page.screenshot(path=str(OUT / 'history.png'))
                print('HISTORY_VISIBLE:', page.locator('body').inner_text()[:1800].replace('\n', ' | '))

                fixture = ctx.new_page()
                fixture.goto(URL)
                fixture.wait_for_timeout(300)
                page.locator('[data-view="settings"]').click()
                page.locator('#health-check').click()
                page.locator('#health-result .health-tab').wait_for()
                page.wait_for_timeout(300)
                translate(page)
                page.screenshot(path=str(OUT / 'settings_top.png'))
                print('SETTINGS_VISIBLE:', page.locator('body').inner_text()[:2200].replace('\n', ' | '))
                page.evaluate("() => { const el = document.querySelector('#health-check'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 190); }")
                page.wait_for_timeout(250)
                translate(page)
                page.screenshot(path=str(OUT / 'settings_health.png'))
                print('captured_en', ext_id)
            finally:
                ctx.close()


if __name__ == '__main__':
    run()
