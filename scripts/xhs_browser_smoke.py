"""Real isolated MV3 wizard. Exact-host pregrant in scratch copy only; all HTTPS routed to fixtures."""
import base64
import json
import os
import shutil
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
URL='https://creator.xiaohongshu.com/publish/publish?from=personal'
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
def run():
 with tempfile.TemporaryDirectory(prefix='spa-xhs-v03-',dir=os.environ['TMPDIR']) as profile:
  ext=Path(profile)/'extension';shutil.copytree(ROOT/'extension',ext)
  m=json.loads((ext/'manifest.json').read_text());m['host_permissions']=m.pop('optional_host_permissions');(ext/'manifest.json').write_text(json.dumps(m))
  with sync_playwright() as p:
   ctx=p.chromium.launch_persistent_context(profile,executable_path=os.environ['CHROME_BIN'],headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
   try:
    hits=[]
    def route(r):
     hits.append(r.request.url)
     if r.request.is_navigation_request() and r.request.url.startswith('https://creator.xiaohongshu.com/'):
      fixture='xhs-personal.html' if 'personal' in r.request.url else 'xhs.html'
      r.fulfill(status=200,content_type='text/html',body=(ROOT/'tests/fixtures'/fixture).read_text())
     else:r.abort()
    ctx.route('https://**/*',route)
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    panel=ctx.new_page();panel.goto(f'chrome-extension://{worker.url.split("/")[2]}/sidepanel.html');panel.wait_for_selector('#tasks .empty')
    errors=[];panel.on('pageerror',lambda e:errors.append(str(e)))
    def wait_panel(expr,timeout=15):
     import time
     until=time.time()+timeout
     while time.time()<until:
      if panel.evaluate(expr):return
      time.sleep(.05)
     raise TimeoutError(expr)
    def call(m,ok=True):
     r=panel.evaluate('(m)=>chrome.runtime.sendMessage(m)',m);assert r['ok']==ok,r;return r
    page=ctx.new_page();page.goto(URL)
    panel.get_by_role('button',name='设置',exact=True).click()
    # v0.5: read-only adapter health check against the real fixture editor page.
    panel.locator('#health-check').click()
    panel.locator('#health-result .health-tab').wait_for()
    health_text=panel.locator('#health-result').text_content()
    assert '适配器 xhs-dom-1' in health_text and '图文编辑页' in health_text and '只读检查完成' in health_text, health_text
    assert panel.locator('#health-result .health-warning').count()==0, health_text
    assert panel.locator('#health-result .health-cell.is-ok').count()>=3, health_text
    health=call({'type':'xhs_health'})['health']; assert health['readOnly'] is True and health['permission'] is True and health['tabs'][0]['page']=='editor'
    panel.get_by_role('button',name='连接小红书',exact=True).click()
    panel.get_by_text('我确认当前页面是我要使用的账号',exact=True).wait_for()
    panel.get_by_role('button',name='保存账号确认',exact=True).click();assert not call({'type':'list'})['state']['profiles']
    panel.get_by_text('我确认当前页面是我要使用的账号',exact=True).check();panel.get_by_role('button',name='保存账号确认',exact=True).click()
    wait_panel("() => document.querySelector('#message').textContent.includes('账号已保存')")
    profile_id=call({'type':'list'})['state']['profiles'][0]['id'];assert len(profile_id)==36
    def create(title):
     panel.get_by_role('button',name='新建稿件',exact=True).click();panel.locator('#title').fill(title);panel.locator('#body').fill('合成正文\n第二行');panel.locator('#save').click();panel.get_by_role('heading',name=title,exact=True).wait_for()
    def select_image(card):
     card.get_by_label('小红书单图',exact=True).set_input_files({'name':'synthetic.png','mimeType':'image/png','buffer':base64.b64decode(PNG)})
     wait_panel("() => document.querySelector('article img') || document.querySelector('#message').textContent.includes('发生什么')")

     card.locator('img').first.wait_for()
    create('测试不要发布');card=panel.locator('article').first;select_image(card)
    # Unrelated queue updates must not discard a selected image.
    call({'type':'import','tasks':[{'platform':'x','account':'fixture','body':'Unrelated synthetic'}]})
    assert card.get_by_label('小红书单图').evaluate('(e)=>e.files.length')==1
    card.get_by_role('button',name='检查并预览',exact=True).click();card.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).wait_for()
    card.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).focus();panel.keyboard.press('Enter')
    try:wait_panel("() => document.querySelector('article').textContent.includes('已填入创作中心，尚未发布')")
    except Exception:
     print(panel.locator('article').first.inner_text());print(call({'type':'list'}));raise
    s=call({'type':'list'})['state'];t=s['tasks'][0];assert t['receipt'] is None and t['xhs']['attempt']['result']=='form_readback'
    assert panel.evaluate("document.activeElement.closest('article')?.dataset.id")==t['id']
    assert panel.evaluate("document.activeElement.tagName")!='BODY'
    assert card.get_by_role('status').count()==1
    assert '已填入创作中心' in card.get_by_role('status').inner_text()
    before_tabs=len(ctx.pages);card.get_by_role('button',name='前往创作中心发布',exact=True).click()
    assert len(ctx.pages)==before_tabs
    active=panel.evaluate("async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0].id")
    assert active==t['xhs']['tabId']
    assert page.get_by_placeholder('填写标题').input_value()=='测试不要发布'
    page.goto(URL+'&changed=true');call({'type':'xhs_open_bound','id':t['id']},False);assert len(ctx.pages)==before_tabs
    page.close();before_closed=len(ctx.pages);call({'type':'xhs_open_bound','id':t['id']},False);assert len(ctx.pages)==before_closed
    page=ctx.new_page();page.goto(URL)
    call({'type':'xhs_guided_fill','id':t['id'],'revision':1,'tabId':t['xhs']['tabId'],'url':URL,'reviewed':True,'image':{'type':'image/png','data':PNG}},False)
    call({'type':'reconcile','id':t['id'],'account':profile_id,'notPublished':True,'statement':'我已在目标账号核查，确认此稿未发布','note':'合成测试不能解除可能写入的上传锁'},False)
    # Explicit synthetic user receipt ends account lock; no real publication is implied.
    call({'type':'receipt','id':t['id'],'account':profile_id,'url':'https://www.xiaohongshu.com/explore/0123456789abcdef01234567','attested':True})
    page.goto(URL);create('第二篇合成测试');assert len(call({'type':'list'})['state']['profiles'])==1
    second=panel.locator('article').filter(has=panel.get_by_role('heading',name='第二篇合成测试',exact=True));select_image(second)
    another=ctx.new_page();another.goto(URL+'&target=image')
    second.get_by_role('button',name='检查并预览',exact=True).click()
    second.get_by_text('多个空白页，请明确选择：',exact=True).wait_for()
    assert second.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).count()==0
    another.close();second.get_by_role('button',name='检查并预览',exact=True).click();second.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).wait_for()
    # Supported cross-panel profile update must invalidate a retained old authorization.
    peer=ctx.new_page();peer.goto(panel.url);peer.wait_for_selector('article')
    pending=call({'type':'list'})['state']['tasks'][-1]
    target=next(x for x in call({'type':'xhs_tabs'})['tabs'] if x['url']==URL)
    old_preview=call({'type':'xhs_prepare','id':pending['id'],'revision':pending['revision'],'tabId':target['id'],'url':URL})['preview']
    page.locator('.name-box').evaluate('(e)=>e.textContent="合成账号B"')
    changed=peer.evaluate('(m)=>chrome.runtime.sendMessage(m)',{'type':'profile_connect','profileId':profile_id,'tabId':target['id'],'url':URL,'identity':{'nickname':'合成账号B','stableId':None},'attested':True})
    assert changed['ok'],changed
    wait_panel("() => ![...document.querySelectorAll('button')].some(b=>b.textContent==='确认并填入（只填入，不发布）')")
    call({'type':'xhs_guided_fill','id':pending['id'],'revision':pending['revision'],'tabId':target['id'],'url':URL,'reviewed':True,'preview':old_preview,'image':{'type':'image/png','data':PNG}},False)
    assert page.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    assert second.get_by_label('小红书单图').evaluate('(e)=>e.files.length')==1
    assert second.get_by_role('img',name='所选封面',exact=True).count()==1
    assert not call({'type':'list'})['state']['tasks'][-1].get('xhs',{}).get('attempt')
    page.locator('.name-box').evaluate('(e)=>e.textContent="合成个人号"')
    restored=peer.evaluate('(m)=>chrome.runtime.sendMessage(m)',{'type':'profile_connect','profileId':profile_id,'tabId':target['id'],'url':URL,'identity':{'nickname':'合成个人号','stableId':None},'attested':True});assert restored['ok']
    peer.close()
    second.get_by_role('button',name='检查并预览',exact=True).click();second.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).wait_for()
    # Change account after preview: pre-write failure remains safely retryable.
    page.locator('.name-box').evaluate('(e)=>e.textContent="不同账号"')
    second.get_by_role('button',name='确认并填入（只填入，不发布）',exact=True).click()
    second.get_by_text('发生什么：',exact=False).wait_for()
    t2=call({'type':'list'})['state']['tasks'][-1];assert not t2.get('xhs',{}).get('attempt')
    page.locator('.name-box').evaluate('(e)=>e.textContent="合成个人号"')
    # Simulated browser identity-session change: reusable profile must be reconfirmed.
    panel.evaluate("() => chrome.storage.session.clear()")
    target=call({'type':'xhs_tabs'})['tabs'][0]
    call({'type':'xhs_prepare','id':t2['id'],'revision':t2['revision'],'tabId':target['id'],'url':target['url']},False)
    # Strict-ID legacy task independently tests zero-side-effect decode failure,
    # then actual upload error -> durable unknown -> no retry after reload.
    page.goto('https://creator.xiaohongshu.com/publish/publish?from=fail')
    badtarget=call({'type':'xhs_tabs'})['tabs'][0]
    # Two local UUIDs with the same verified stable ID must share the durable lock.
    page.goto('https://creator.xiaohongshu.com/publish/publish?from=stable')
    stable_target=call({'type':'xhs_tabs'})['tabs'][0]
    ident={'nickname':'合成测试号','stableId':'fixture_123'}
    duplicate_profiles=[]
    for i in range(2):
     saved=call({'type':'profile_connect','tabId':stable_target['id'],'url':stable_target['url'],'identity':ident,'attested':True,'strict':True})
     duplicate_profiles.append(saved['state']['profiles'][-1])
    fills=[];stable_pages=[page]
    second_stable=ctx.new_page();second_stable.goto('https://creator.xiaohongshu.com/publish/publish?from=stable2');stable_pages.append(second_stable)
    stable_targets=call({'type':'xhs_tabs'})['tabs']
    for i,dp in enumerate(duplicate_profiles):
     stable_target=next(x for x in stable_targets if x['url']==stable_pages[i].url)
     dt=call({'type':'import','tasks':[{'platform':'xhs','account':dp['id'],'accountProfileId':dp['id'],'title':f'稳定账号并发{i}','body':'合成不发布'}]})['state']['tasks'][-1]
     dt=call({'type':'media','id':dt['id'],'revision':1,'digest':t['media']['digest'],'width':1,'height':1,'mime':'image/png'})['state']['tasks'][-1]
     preview=call({'type':'xhs_prepare','id':dt['id'],'revision':dt['revision'],'tabId':stable_target['id'],'url':stable_target['url']})['preview']
     fills.append({'type':'xhs_guided_fill','id':dt['id'],'revision':dt['revision'],'tabId':stable_target['id'],'url':stable_target['url'],'reviewed':True,'preview':preview,'image':{'type':'image/png','data':PNG}})
    peer=ctx.new_page();peer.goto(panel.url);peer.wait_for_selector('article')
    results=peer.evaluate('(messages)=>Promise.all(messages.map(m=>chrome.runtime.sendMessage(m)))',fills)
    assert sum(r['ok'] for r in results)==1,results
    assert '锁' in next(r['error'] for r in results if not r['ok'])
    assert sum(pg.locator('input[type=file]').evaluate('(e)=>e.files.length') for pg in stable_pages)==1
    duplicate_ids={m['id'] for m in fills}
    duplicate_tasks=[x for x in call({'type':'list'})['state']['tasks'] if x['id'] in duplicate_ids]
    assert sum(bool(x.get('xhs',{}).get('attempt')) for x in duplicate_tasks)==1
    winner=next(x for x in duplicate_tasks if x.get('xhs',{}).get('attempt'))
    call({'type':'receipt','id':winner['id'],'account':winner['account'],'url':'https://www.xiaohongshu.com/explore/1123456789abcdef01234567','attested':True})
    peer.close();second_stable.close();page.goto('https://creator.xiaohongshu.com/publish/publish?from=fail')
    badtarget=call({'type':'xhs_tabs'})['tabs'][0]
    failure_task=call({'type':'import','tasks':[{'platform':'xhs','account':'fixture_123','title':'失败测试','body':'合成失败回归'}]})['state']['tasks'][-1]
    fid=failure_task['id'];ident={'nickname':'合成测试号','stableId':'fixture_123'}
    binding={'id':fid,'revision':1,'account':'fixture_123','identity':ident,'tabId':badtarget['id'],'url':badtarget['url']}
    call({'type':'confirm','id':fid,'platform':'xhs','account':'fixture_123','revision':1,'reviewed':True})
    call({'type':'xhs_bind_request',**binding})
    test_task=call({'type':'import','tasks':[{'platform':'x','account':'testsession','body':'合成测试暂停','testMode':True}]})['state']['tasks'][-1]
    tc={'id':test_task['id'],'revision':1,'platform':'x','account':'testsession'}
    call({'type':'confirm',**tc,'reviewed':True});call({'type':'handoff',**tc});call({'type':'unknown','id':test_task['id']})
    call({'type':'xhs_fill',**binding,'image':{'type':'image/png','data':PNG}},False)
    assert page.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    assert call({'type':'xhs_inspect','tabId':binding['tabId'],'url':binding['url']})['observation']['page']=='editor'
    wb=call({'type':'import','tasks':[{'platform':'weibo','account':'123','body':'跨平台普通稿'}]})['state']['tasks'][-1]
    wc={'id':wb['id'],'revision':1,'platform':'weibo','account':'123'}
    call({'type':'confirm',**wc,'reviewed':True});call({'type':'handoff',**wc},False)
    call({'type':'test_resume'},False);call({'type':'test_resume','reviewed':True})
    assert next(x for x in call({'type':'list'})['state']['tasks'] if x['id']==test_task['id'])['status']=='submission_unknown'
    call({'type':'xhs_begin',**binding,'imageDigest':'a'*64},False)
    invalid='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='
    call({'type':'xhs_fill',**binding,'image':{'type':'image/png','data':invalid}},False)
    safe_task=next(x for x in call({'type':'list'})['state']['tasks'] if x['id']==fid);assert safe_task['status']=='ready' and not safe_task['xhs'].get('attempt')
    call({'type':'xhs_fill',**binding,'image':{'type':'image/png','data':PNG}},False)
    assert next(x for x in call({'type':'list'})['state']['tasks'] if x['id']==fid)['status']=='submission_unknown'
    panel.reload();panel.wait_for_selector('article')
    call({'type':'xhs_fill',**binding,'image':{'type':'image/png','data':PNG}},False)
    page.goto('https://creator.xiaohongshu.com/new/note-manager')
    # Exact title mismatch remains unknown. The DOM never invents a match.
    call({'type':'xhs_readback','id':fid,'revision':1,'tabId':badtarget['id'],'url':page.url},False)
    page.locator('.note-item .title').evaluate('(e)=>e.textContent="失败测试"')
    observed=call({'type':'xhs_readback','id':fid,'revision':1,'tabId':badtarget['id'],'url':page.url})
    assert observed['observation']['note']['status']=='审核中' and next(x for x in observed['state']['tasks'] if x['id']==fid)['receipt'] is None
    panel.reload();panel.wait_for_selector('article');assert panel.locator('article input[type=file]').evaluate_all('(nodes)=>nodes.every(e=>e.files.length===0)')
    panel.set_viewport_size({'width':320,'height':700});assert panel.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors,errors
    print(json.dumps({'result':'PASS','browser':worker.evaluate("navigator.userAgent.match(/Chrome\\/([0-9.]+)/)?.[1]"),'production_permission_prompt_tested':False,'fixture_pregrant':'exact original optional origin, byte-identical JS','checks':['read-only adapter health check on real fixture editor','explicit personal confirmation required','automatic UUID no numeric ID','unique safe page auto-selected','one-screen image/full text/account preview','real fixture PNG upload and readback','keyboard Enter restores same-task focus and live status','exact bound tab activated no new page','closed or changed bound tab refused','cross-panel A to B preview invalidation zero upload with FileList preserved','duplicate UUID stable-ID profiles permit only one queued attempt','no repeat upload','nonpublication cannot unlock editor attempt','same profile reused next draft','multiple pages require explicit selection','account change stops before write','browser session reattestation','global test pause blocks ordinary XHS fill and Weibo handoff while inspect allowed','explicit review resumes without clearing unknown task lock','reload requires image reselection','320px layout','zero page errors'],'fixture_https_only':hits},ensure_ascii=False))
   finally:ctx.close()
if __name__=='__main__':run()
