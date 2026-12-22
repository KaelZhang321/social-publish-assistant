"""Real MV3 media continuity adversary; synthetic fixture, scratch profile only."""
import base64
import json
import os
import shutil
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
URL = 'https://creator.xiaohongshu.com/publish/publish'
PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
# Generate real valid PNG bytes; same-name variant is also 1x1, not a dimensions test.
REPLACE = """() => {const c=document.createElement('canvas');c.width=window.sameSize?1:2;c.height=c.width;c.getContext('2d').fillRect(0,0,c.width,c.height);const data=c.toDataURL('image/png');const bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],window.sameSize?'cover.png':'replacement.png',{type:'image/png'}));document.querySelector('input[type=file]').files=dt.files;document.querySelector('.upload-preview img').src=data;window.replaced=true;}"""
def run():
 results=[]
 with tempfile.TemporaryDirectory(prefix='spa-media-',dir=os.environ['TMPDIR']) as profile:
  ext=Path(profile)/'extension';shutil.copytree(ROOT/'extension',ext)
  manifest=json.loads((ext/'manifest.json').read_text());manifest['host_permissions']=manifest.pop('optional_host_permissions');(ext/'manifest.json').write_text(json.dumps(manifest))
  with sync_playwright() as p:
   ctx=p.chromium.launch_persistent_context(profile,executable_path=os.environ['CHROME_BIN'],headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
   try:
    hits=[]
    def route(r):
     hits.append(r.request.url)
     if r.request.is_navigation_request() and r.request.url==URL:r.fulfill(status=200,content_type='text/html',body=(ROOT/'tests/fixtures/xhs.html').read_text())
     else:r.abort()
    ctx.route('https://**/*',route)
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    panel=ctx.new_page();panel.goto(f'chrome-extension://{worker.url.split("/")[2]}/sidepanel.html');panel.wait_for_selector('#tasks .empty')
    page=ctx.new_page()
    def call(m):return panel.evaluate('(m)=>chrome.runtime.sendMessage(m)',m)
    # Pause only scheduling of the real text injection; original API, func, args and world retained.
    worker.evaluate("""() => {const native=chrome.scripting.executeScript.bind(chrome.scripting);chrome.scripting.executeScript=async options=>{if(globalThis.gateText&&options.args?.[0]?.phase==='text'){globalThis.atText=true;await new Promise(r=>globalThis.releaseText=r);}return native(options);};}""")
    for scenario in ['normal','upload_wait','upload_to_text','final_readback','same_name_size_bytes','input_cleared','preview_only','same_metadata_old_preview']:
     panel.evaluate('() => chrome.storage.local.clear()');page.goto(URL)
     task=call({'type':'import','tasks':[{'platform':'xhs','account':'fixture_123','title':'媒体竞态合成','body':'仅隔离fixture正文'}]})['state']['tasks'][0]
     tab=call({'type':'xhs_tabs'})['tabs'][0]
     binding={'id':task['id'],'revision':1,'account':'fixture_123','identity':{'nickname':'合成测试号','stableId':'fixture_123'},'tabId':tab['id'],'url':URL}
     assert call({'type':'confirm',**binding,'platform':'xhs','reviewed':True})['ok']
     assert call({'type':'xhs_bind_request',**binding})['ok']
     page.evaluate('() => { window.replaceMedia = ' + REPLACE + '; }')
     if scenario in ['upload_wait','same_name_size_bytes','input_cleared','preview_only']:
      page.evaluate("""scenario=>{window.sameSize=scenario==='same_name_size_bytes';document.querySelector('input[type=file]').addEventListener('change',()=>{const busy=document.createElement('div');busy.className='uploading';document.body.append(busy);setTimeout(()=>{if(scenario==='input_cleared'){document.querySelector('input[type=file]').value='';window.replaced=true;}else if(scenario==='preview_only'){const c=document.createElement('canvas');c.width=1;c.height=1;document.querySelector('.upload-preview img').src=c.toDataURL();window.replaced=true;}else window.replaceMedia();busy.remove();},20);});}""",scenario)
     if scenario=='final_readback':page.evaluate("() => document.querySelector('.tiptap').addEventListener('input',()=>setTimeout(window.replaceMedia,20))")
     worker.evaluate('(gate)=>{globalThis.gateText=gate;globalThis.atText=false;}',scenario in ['upload_to_text','same_metadata_old_preview'])
     message={'type':'xhs_fill',**binding,'image':{'type':'image/png','data':PNG}}
     panel.evaluate('(m)=>{window.pendingMedia=chrome.runtime.sendMessage(m);}',message)
     if scenario in ['upload_to_text','same_metadata_old_preview']:
      until=time.monotonic()+20
      while not worker.evaluate('globalThis.atText'):
       assert time.monotonic()<until,'text scheduling gate timeout'
       time.sleep(.02)
      if scenario=='same_metadata_old_preview':
       page.evaluate("""async()=>{const input=document.querySelector('input[type=file]'),file=input.files[0],bytes=new Uint8Array(await file.arrayBuffer());bytes[bytes.length-1]^=1;const dt=new DataTransfer();dt.items.add(new File([bytes],file.name,{type:file.type,lastModified:file.lastModified}));input.files=dt.files;window.replaced=true;}""")
      else:page.evaluate('window.replaceMedia()')
      before_attempt=panel.evaluate("async()=>{const {queue}=await chrome.storage.local.get('queue');return queue.tasks[0].xhs.attempt;}")
      worker.evaluate('globalThis.releaseText()')
     response=panel.evaluate('() => window.pendingMedia')
     observed=page.evaluate("() => ({replaced:!!window.replaced,title:document.querySelector('input[placeholder*=标题]').value,body:document.querySelector('.tiptap').innerText,name:document.querySelector('input[type=file]').files[0]?.name,width:document.querySelector('.upload-preview img')?.naturalWidth})")
     persisted=call({'type':'list'})['state']['tasks'][0]
     attempt=persisted.get('xhs',{}).get('attempt',{})
     # Clearing the input during upload is the supported Creator Center lifecycle;
     # the byte-bound upload baseline + matching preview remains authoritative.
     if scenario in ['normal','input_cleared']:passed=response['ok'] and attempt.get('result')=='form_readback' and observed['body']=='仅隔离fixture正文'
     else:
      passed=not response['ok'] and observed['replaced'] and persisted['status']=='submission_unknown' and attempt.get('result')!='form_readback'
      if scenario!='final_readback':passed=passed and observed['title']=='' and observed['body']==''
      if scenario=='same_metadata_old_preview':passed=passed and all(attempt.get(k)==before_attempt.get(k) for k in ['id','revision','imageDigest','startedAt','mediaBaseline'])
      panel.reload();panel.wait_for_selector('article')
      retry=call(message);passed=passed and not retry['ok']
     results.append({'scenario':scenario,'pass':passed,'response_ok':response['ok'],'error':response.get('error'),'attempt':attempt,'observation':observed})
    print(json.dumps({'browser':worker.evaluate('navigator.userAgent.match(/Chrome\\/([0-9.]+)/)?.[1]'),'results':results,'production_permission_prompt_tested':False,'fixture_routes':hits},ensure_ascii=False))
    assert all(r['pass'] for r in results),'MV3 media regression failed'
   finally:ctx.close()
if __name__=='__main__':run()
