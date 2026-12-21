"""Adversarial native-decode adapter tests. Scratch Chrome; local fixtures only."""
import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
URL = 'https://creator.xiaohongshu.com/publish/publish'
PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='

def run():
 source = (ROOT/'extension/xhs-dom.js').read_text().replace('export async function xhsDOM', 'async function xhsDOM')
 results = []
 with tempfile.TemporaryDirectory(prefix='spa-quality-', dir=os.environ['TMPDIR']) as profile:
  with sync_playwright() as p:
   ctx = p.chromium.launch_persistent_context(profile, executable_path=os.environ['CHROME_BIN'], headless=True)
   try:
    hits = []
    def route(r):
     hits.append(r.request.url)
     if r.request.is_navigation_request() and r.request.url == URL:
      r.fulfill(status=200, content_type='text/html', body=(ROOT/'tests/fixtures/xhs.html').read_text())
     else:
      r.abort()
    ctx.route('https://**/*', route)
    page = ctx.new_page()
    mutations = {
     'account': "document.querySelector('.user-name').textContent='另一个账号'",
     'url': "history.replaceState(null,'','?from=changed')",
     'draft': "document.querySelector('input[placeholder*=标题]').value='已有私稿';const dt=new DataTransfer();dt.items.add(new File(['old'],'old.png',{type:'image/png'}));document.querySelector('input[type=file]').files=dt.files",
     'risk': "const e=document.createElement('div');e.className='risk-warning';e.textContent='请本人验证';document.body.append(e)",
     'control': "document.querySelector('input[type=file]').disabled=true",
     'duplicate_title': "document.body.append(document.querySelector('input[placeholder*=标题]').cloneNode())",
     'image': "const dt=new DataTransfer();dt.items.add(new File(['replacement'],'other.png',{type:'image/png'}));document.querySelector('input[type=file]').files=dt.files",
    }
    for phase in ['upload', 'text']:
     for mutation, code in mutations.items():
      page.goto(URL)
      page.evaluate(source+';window.reviewDOM=xhsDOM;')
      base={'action':'fill','url':URL,'identity':{'nickname':'合成测试号','stableId':'fixture_123'},'title':'质量审查合成','body':'只在隔离fixture','image':{'type':'image/png','data':PNG}}
      cmd={**base,'phase':phase}
      if phase == 'text':
       up=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'upload'})
       assert up['ok'] and up['value']['baseline']['mode']=='pixel',up
       page.wait_for_function("() => document.querySelector('.upload-preview img')?.naturalWidth>0")
       cmd={**base,'phase':'text','baseline':up['value']['baseline']}
      page.evaluate("""() => {const native=createImageBitmap;window.decodeStarted=false;window.createImageBitmap=async(...a)=>{const bitmap=await native(...a);window.decodeStarted=true;await new Promise(r=>window.releaseDecode=r);return bitmap;};window.changes=0;document.querySelector('input[type=file]').addEventListener('change',()=>window.changes++);} """)
      page.evaluate('(cmd)=>{window.resultPromise=window.reviewDOM(cmd);}', cmd)
      page.wait_for_function('() => window.decodeStarted')
      page.evaluate('() => {'+code+';}')
      before=page.evaluate("() => ({title:document.querySelector('input[placeholder*=标题]').value,body:document.querySelector('.tiptap').innerText,files:[...document.querySelector('input[type=file]').files].map(f=>f.name)})")
      page.evaluate('() => window.releaseDecode()')
      result=page.evaluate('() => window.resultPromise')
      after=page.evaluate("() => ({title:document.querySelector('input[placeholder*=标题]').value,body:document.querySelector('.tiptap').innerText,files:[...document.querySelector('input[type=file]').files].map(f=>f.name)})")
      passed=not result['ok'] and result['sideEffectsPossible'] is False and page.evaluate('window.changes')==0 and before==after
      results.append({'scenario':phase+'_decode_'+mutation,'pass':passed,'changes':page.evaluate('window.changes'),'result':result,'unchanged':before==after})
    # Normal two-phase path must accept its own uploaded image, not flag it as an old draft.
    page.goto(URL);page.evaluate(source+';window.reviewDOM=xhsDOM;')
    r1=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'upload'})
    r2=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'text','baseline':r1['value']['baseline']}) if r1['ok'] else r1
    results.append({'scenario':'normal_upload_text','pass':r1['ok'] and r2['ok'] and r2['value']['title']=='质量审查合成' and r2['value']['body']=='只在隔离fixture','result':[r1,r2]})
    # Synchronous upload listener injects risk; failure after upload must stay unknown.
    page.goto(URL);page.evaluate(source+';window.reviewDOM=xhsDOM;')
    page.evaluate("() => document.querySelector('input[type=file]').addEventListener('change',()=>{const e=document.createElement('div');e.className='risk-warning';e.textContent='风险';document.body.append(e);})")
    r=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'upload'})
    results.append({'scenario':'risk_after_upload','pass':not r['ok'] and r['sideEffectsPossible'] is True,'result':r})
    # Input handlers run synchronously: a risk or account change after title must prevent body write.
    for mutation in ['risk','account']:
     page.goto(URL);page.evaluate(source+';window.reviewDOM=xhsDOM;')
     up=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'upload'});assert up['ok'],up
     page.evaluate("() => document.querySelector('input[placeholder*=标题]').addEventListener('input',()=>{"+mutations[mutation]+";})")
     r=page.evaluate('(c)=>window.reviewDOM(c)',{**base,'phase':'text','baseline':up['value']['baseline']})
     results.append({'scenario':mutation+'_after_title','pass':not r['ok'] and r['sideEffectsPossible'] is True and page.locator('.tiptap').inner_text()=='','result':r})
    print(json.dumps({'browser':page.evaluate("navigator.userAgent.match(/Chrome\\/([0-9.]+)/)?.[1]"),'results':results,'fixture_routes':hits},ensure_ascii=False))
    assert all(r['pass'] for r in results), 'quality regression failed'
   finally:
    ctx.close()
if __name__ == '__main__':
 run()
