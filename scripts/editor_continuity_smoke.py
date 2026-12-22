"""Exact text/node boundary regressions in isolated real Chromium; no live requests."""
import json, os
from playwright.sync_api import sync_playwright
from media_continuity_smoke import ROOT, URL, JS as MEDIA_JS
MODES=['unchanged','initial-whitespace','title-focus','body-focus','body-focus-title','title-input','title-change','body-input','body-change','title-focus-replace','body-focus-replace-title','title-input-replace-body','decode-replace','decode-whitespace','body-focus-whitespace','final-replace','fallback','failed-command-mutates']
SETUP=r'''
 const old='用户恢复的旧稿';let changes=0;
 const set=(e,v)=>{if(e instanceof HTMLInputElement)e.value=v;else e.textContent=v;changes++;};
 const swap=e=>{e.replaceWith(e.cloneNode(true));changes++;};
 const once=(e,event,fn)=>e.addEventListener(event,fn,{once:true});
 if(mode==='title-focus')once(title,'focus',()=>set(title,old));
 if(mode==='body-focus')once(body,'focus',()=>set(body,old));
 if(mode==='body-focus-title')once(body,'focus',()=>set(title,old));
 if(mode==='title-input')once(title,'input',()=>set(body,old));
 if(mode==='title-change')once(title,'change',()=>set(body,old));
 if(mode==='body-input')once(body,'input',()=>set(body,old));
 if(mode==='body-change')once(body,'change',()=>set(title,old));
 if(mode==='title-focus-replace')once(title,'focus',()=>swap(title));
 if(mode==='body-focus-replace-title')once(body,'focus',()=>swap(title));
 if(mode==='title-input-replace-body')once(title,'input',()=>swap(body));
 if(mode==='body-focus-whitespace')once(body,'focus',()=>set(body,'   '));
 if(mode==='final-replace')once(body,'input',()=>setTimeout(()=>swap(title),25));
 if(mode==='initial-whitespace'){title.value='  ';body.textContent='   ';}
 const nativeBitmap=window.createImageBitmap;
 window.createImageBitmap=async(...args)=>{const v=await nativeBitmap(...args);if(mode==='decode-replace')swap(body);if(mode==='decode-whitespace')set(body,'  ');return v;};
 if(mode==='fallback'||mode==='failed-command-mutates')document.execCommand=()=>{if(mode==='failed-command-mutates')set(body,old);return false;};
 let bodyChanges=0;body.addEventListener('change',()=>bodyChanges++);
'''
# Reuse only media generation/upload, not its adversarial mutation hooks.
JS=MEDIA_JS[:MEDIA_JS.index(' if(mode.startsWith(\'initial-\'))')]+" const title=document.querySelector('input[placeholder]'),body=document.querySelector('.tiptap');\n"+SETUP+MEDIA_JS[MEDIA_JS.index(' const result=await adapter'):]
JS=JS.replace("return {ok:result.ok", "return {changes,bodyChanges,liveTitle:document.querySelector('input[placeholder]').value,liveBody:document.querySelector('.tiptap').innerText,ok:result.ok")
def run():
 results=[]
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ['CHROME_BIN'],headless=True)
  context=browser.new_context()
  context.route('**/*',lambda r:r.fulfill(status=200,content_type='text/html',body=(ROOT/'tests/fixtures/xhs-personal.html').read_text()) if r.request.url==URL else r.abort())
  try:
   for mode in MODES:
    page=context.new_page();page.goto(URL)
    page.add_script_tag(content=(ROOT/'extension/xhs-dom.js').read_text().replace('export async function','async function',1)+';window.adapter=xhsDOM;')
    results.append({'mode':mode,**page.evaluate(JS,mode)});page.close()
  finally:browser.close()
 print(json.dumps(results,ensure_ascii=False))
 for r in results:
  allowed=r['mode'] in ['unchanged','initial-whitespace','fallback']
  assert r['ok']==allowed,r
  if allowed:assert r['liveTitle']=='合成连续性' and r['liveBody']=='合成完整正文',r
  else:
   assert not r.get('verification') and r['changes']==1,r
   if r['mode'] not in ['body-change','final-replace']:assert r['bodyChanges']==0,r
   if r['mode'] in ['body-focus','title-input','title-change','body-input','failed-command-mutates']:assert r['liveBody']=='用户恢复的旧稿',r
   if r['mode'] in ['title-focus','body-focus-title','body-change']:assert r['liveTitle']=='用户恢复的旧稿',r
 print(json.dumps({'result':'PASS','scenarios':len(results)}))
if __name__=='__main__':run()
