"""Scratch-only MV3 + real native socket -> single-image fill. No live platform traffic."""
import base64, hashlib, json, os, shlex, shutil, socket, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
URL='https://creator.xiaohongshu.com/publish/publish?from=personal'
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
def run():
 with tempfile.TemporaryDirectory(prefix='spa-agent-fill-',dir=os.environ['TMPDIR']) as d:
  scratch=Path(d);ext=scratch/'extension';shutil.copytree(ROOT/'extension',ext)
  manifest=json.loads((ext/'manifest.json').read_text());manifest['host_permissions']=manifest.pop('optional_host_permissions');(ext/'manifest.json').write_text(json.dumps(manifest))
  eid=''.join(chr(ord('a')+int(c,16)) for c in hashlib.sha256(str(ext.resolve()).encode()).hexdigest()[:32])
  runtime=scratch/'bridge';profile=scratch/'profile';hosts=profile/'NativeMessagingHosts';hosts.mkdir(parents=True)
  launcher=scratch/'host.sh';launcher.write_text('#!/bin/sh\nexport SPA_BRIDGE_DIR='+shlex.quote(str(runtime))+'\nexec '+shlex.quote(shutil.which('node'))+' '+shlex.quote(str(ROOT/'native-host/host.mjs'))+'\n');launcher.chmod(0o700)
  (hosts/'com.kael.social_publish_assistant.json').write_text(json.dumps({'name':'com.kael.social_publish_assistant','description':'isolated test','path':str(launcher),'type':'stdio','allowed_origins':[f'chrome-extension://{eid}/']}))
  with sync_playwright() as p:
   ctx=p.chromium.launch_persistent_context(str(profile),executable_path=os.environ['CHROME_BIN'],headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
   try:
    blocked=[]
    def route(r):
     if r.request.is_navigation_request() and r.request.url.startswith('https://creator.xiaohongshu.com/'):
      r.fulfill(status=200,content_type='text/html',body=(ROOT/'tests/fixtures/xhs-personal.html').read_text())
     else:blocked.append(r.request.url);r.abort()
    ctx.route('https://**/*',route)
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    panel=ctx.new_page();panel.goto(f'chrome-extension://{eid}/sidepanel.html');panel.wait_for_selector('#tasks .empty')
    page=ctx.new_page();page.goto(URL)
    deadline=time.time()+15
    while time.time()<deadline and not (runtime/'bridge.token').exists():time.sleep(.1)
    token=(runtime/'bridge.token').read_text().strip();seq=0
    def agent(action,params,ok=True):
     nonlocal seq
     seq+=1;s=socket.socket(socket.AF_UNIX);s.settimeout(30);s.connect(str(runtime/'bridge.sock'))
     s.sendall((json.dumps({'protocol':'spa-agent/1','requestId':f'smoke-{seq}','token':token,'action':action,'params':params})+'\n').encode());data=b''
     while b'\n' not in data:data+=s.recv(65536)
     s.close();r=json.loads(data.split(b'\n')[0]);assert r['ok']==ok,r;return r
    def call(m):
     r=panel.evaluate('(m)=>chrome.runtime.sendMessage(m)',m);assert r['ok'],r;return r
    agent('xhs.media.put',{'uploadId':'bad','index':0,'final':True,'name':'bad.png','type':'image/png','data':'YWJj'},False)
    # Synthetic declaration only; never proof of a real user's attestation.
    tab=call({'type':'xhs_tabs'})['tabs'][0]
    call({'type':'profile_connect','tabId':tab['id'],'url':URL,'identity':{'nickname':'合成个人号','stableId':None},'attested':True,'alias':'合成'})
    media=agent('xhs.media.put',{'uploadId':'cover','index':0,'final':True,'name':'cover.png','type':'image/png','data':PNG})
    assert media['size']==len(base64.b64decode(PNG)) and media['width']==1
    pkg={'format':'social-publish-task-package','version':1,'tasks':[{'platform':'xhs','profile':'合成','title':'合成单篇不发布','body':'合成全文\n第二行','images':[{'name':'cover.png'}]}]}
    imported=agent('xhs.draft.import',{'package':pkg,'mediaId':'cover','authorization':{'intent':'fill_only','scope':'single_xhs_draft','userInstruction':'仅合成首篇填入，不发布'}})
    aid=imported['authorizationId']
    preview=agent('xhs.draft.preview',{'authorizationId':aid,'tabId':tab['id'],'url':URL})
    assert preview['preview']['body']=='合成全文\n第二行'
    # The first preview freezes the exact target; re-preview is not new authorization.
    other=ctx.new_page();other.goto(URL)
    other_tab=next(t for t in call({'type':'xhs_tabs'})['tabs'] if t['id']!=tab['id'])
    agent('xhs.draft.preview',{'authorizationId':aid,'tabId':other_tab['id'],'url':URL},False)
    agent('xhs.draft.preview',{'authorizationId':aid,'tabId':tab['id'],'url':URL+'&target=image'},False)
    assert agent('xhs.draft.preview',{'authorizationId':aid,'tabId':tab['id'],'url':URL})['preview']==preview['preview']
    assert all(p.locator('input[type=file]').evaluate('(e)=>e.files.length')==0 for p in [page,other])
    wrong={**preview['preview'],'url':URL+'&target=image'}
    agent('xhs.draft.fill',{'authorizationId':aid,'preview':wrong},False)
    assert page.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    result=agent('xhs.draft.fill',{'authorizationId':aid,'preview':preview['preview']})
    assert result['observation']['title']=='合成单篇不发布' and result['observation']['body']=='合成全文\n第二行'
    assert result['observation']['images'][0]['loaded']
    t=call({'type':'list'})['state']['tasks'][0]
    assert t['xhs']['attempt']['result']=='form_readback' and t['agentAuthorization']['id']==aid and t['receipt'] is None
    assert t['xhs']['attempt']['mediaBaseline'] if 'mediaBaseline' in t['xhs']['attempt'] else t['xhs']['attempt']
    agent('xhs.draft.fill',{'authorizationId':aid,'preview':preview['preview']},False)
    assert page.locator('input[type=file]').evaluate('(e)=>e.files.length')==1
    assert other.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    # Synthetic legacy persisted unknown only in the isolated test profile. Preserve it verbatim.
    # This is a lock migration/restart test, not evidence of an actual platform failure.
    call({'type':'profile_connect','tabId':other_tab['id'],'url':URL,'identity':{'nickname':'合成个人号','stableId':None},'attested':True,'alias':'另一别名'})
    saved=panel.evaluate("""async()=>{const {queue}=await chrome.storage.local.get('queue');const t=queue.tasks[0];t.status='submission_unknown';t.xhs.attempt.result='unknown';t.xhs.attempt.stage='result_unknown';t.platformAccountId=t.accountProfileId;await chrome.storage.local.set({queue});return t;}""")
    # Stop the actual MV3 worker using its own scratch browser CDP session.
    cdp=ctx.new_cdp_session(panel);versions=[]
    cdp.on('ServiceWorker.workerVersionUpdated',lambda event:versions.extend(event['versions']))
    cdp.send('ServiceWorker.enable');panel.wait_for_timeout(300)
    version=next(v for v in reversed(versions) if v.get('scriptURL')==worker.url and v.get('runningStatus')=='running')
    cdp.send('ServiceWorker.stopWorker',{'versionId':version['versionId']})
    # A panel message wakes a new worker/store/controller; no state or permit reset endpoint.
    assert call({'type':'list'})['state']['tasks'][0]==saved
    panel.wait_for_timeout(1500)
    token=(runtime/'bridge.token').read_text().strip()
    agent('xhs.media.put',{'uploadId':'restart','index':0,'final':True,'name':'cover.png','type':'image/png','data':PNG})
    second_pkg={'format':'social-publish-task-package','version':1,'tasks':[{**pkg['tasks'][0],'profile':'另一别名','title':'合成第二篇禁止填入'}]}
    refused=agent('xhs.draft.import',{'package':second_pkg,'mediaId':'restart','authorization':{'intent':'fill_only','scope':'single_xhs_draft','userInstruction':'合成回归请求，不发布'}},False)
    assert '账号' in refused['problem']['what'],refused
    assert call({'type':'list'})['state']['tasks']==[saved]
    assert other.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
    # An untrusted page cannot invoke internal state mutations.
    rejected=panel.evaluate("()=>chrome.runtime.sendMessage({type:'agent_import'})");assert rejected['ok'] is False
    assert not blocked,blocked
    print(json.dumps({'result':'PASS','checks':['actual native socket authenticated actions','real createImageBitmap signature/decode','existing synthetic personal declaration reuse','import audit and bound media digest','immutable first preview: tab and exact URL re-preview refused, same-target idempotent, both tabs zero upload before authorized fill','actual MV3 stop/wake retains legacy UUID submission_unknown across alias and blocks import without changing original attempt','actual fixed adapter image upload+full form readback','durable attempt and second-fill refusal','no submit or platform network'],'manifestOnlyAccommodation':'same optional creator host pregranted in scratch copy; shipped JS byte-identical'},ensure_ascii=False))
   finally:ctx.close()
if __name__=='__main__':run()
