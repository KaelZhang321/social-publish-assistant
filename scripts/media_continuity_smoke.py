"""Real File/PNG/decode race regressions; synthetic DOM, all requests local/aborted."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
URL = 'https://creator.xiaohongshu.com/publish/publish?from=personal'
MODES = ['unchanged', 'initial-different-bytes', 'initial-same-bytes', 'decode-different-bytes',
         'decode-same-bytes', 'image-decode', 'file-read', 'digest', 'digest-account',
         'digest-url', 'digest-risk', 'digest-draft', 'title-change', 'body-change',
         'selected-digest', 'selected-digest-account', 'body-focus',
         'final-change', 'change-event', 'cleared-before-text', 'removed-before-text']
JS = r'''async mode => {
 const make=color=>{const c=document.createElement('canvas');c.width=c.height=2;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,2,2);return Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));};
 const red=make('red'),blue=make('blue'),size=Math.max(red.length,blue.length)+32;
 const a=new Uint8Array(size),b=new Uint8Array(size);a.set(red);b.set(blue);
 const cmd={action:'fill',url:location.href,identity:{nickname:'合成个人号',stableId:null},bindingMode:'personal_manual',identityEvidence:'user_attested_personal_binding',personalAttested:true,title:'合成连续性',body:'合成完整正文',image:{type:'image/png',data:btoa(String.fromCharCode(...a))}};
 const uploaded=await adapter({...cmd,phase:'upload'});if(!uploaded.ok)throw Error(JSON.stringify(uploaded));
 const baseline=uploaded.value.baseline,input=document.querySelector('input[type=file]');let mutations=0;
 const replace=(same=false)=>{const transfer=new DataTransfer();transfer.items.add(new File([same?a:b],baseline.file.name,{type:baseline.file.type,lastModified:baseline.file.lastModified}));input.files=transfer.files;mutations++;};
 const mutate=()=>{if(mutations)return;if(mode==='digest-account')document.querySelector('.name-box').textContent='另一个号';
 else if(mode==='digest-url')history.replaceState(null,'',location.href+'&target=image');
 else if(mode==='digest-risk'){const e=document.createElement('div');e.className='risk-warning';document.body.append(e);}
 else if(mode==='digest-draft')document.querySelector('input[placeholder]').value='用户旧稿';
 else replace(mode==='decode-same-bytes');mutations=1;};
 if(mode.startsWith('initial-'))replace(mode==='initial-same-bytes');
 if(mode==='cleared-before-text')input.value='';
 if(mode==='removed-before-text')input.remove();
 const original=createImageBitmap;window.createImageBitmap=async(...args)=>{const v=await original(...args);if(mode.startsWith('decode-'))mutate();return v;};
 const decode=Image.prototype.decode;Image.prototype.decode=async function(...args){const v=await decode.apply(this,args);if(mode==='image-decode')mutate();return v;};
 const read=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=async function(...args){const v=await read.apply(this,args);if(mode==='file-read'&&this instanceof File)mutate();return v;};
 const digest=crypto.subtle.digest.bind(crypto.subtle);let digestCalls=0;crypto.subtle.digest=async(...args)=>{const v=await digest(...args);digestCalls++;if(mode.startsWith('digest')||(mode.startsWith('selected-digest')&&digestCalls===2)){if(mode==='selected-digest-account'){document.querySelector('.name-box').textContent='另一个号';mutations++;}else mutate();}return v;};
 const title=document.querySelector('input[placeholder]'),body=document.querySelector('.tiptap');
 if(mode==='body-focus')body.addEventListener('focus',()=>replace());
 if(mode==='title-change')title.addEventListener('input',()=>replace());
 if(mode==='body-change')body.addEventListener('input',()=>replace());
 if(mode==='final-change')body.addEventListener('input',()=>setTimeout(()=>replace(),25));
 if(mode==='change-event')body.addEventListener('input',()=>{input.dispatchEvent(new Event('change',{bubbles:true}));});
 const result=await adapter({...cmd,phase:'text',baseline});
 return {ok:result.ok,error:result.error,verification:result.value?.verification,title:title.value,body:body.innerText,mutations,baselineDigest:baseline.digest,metadataIdentical:!input.files.length||['name','size','type','lastModified'].every(k=>input.files[0][k]===baseline.file[k])};
}'''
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
    result=page.evaluate(JS,mode);results.append({'mode':mode,**result});page.close()
  finally:browser.close()
 print(json.dumps(results,ensure_ascii=False))
 failures=[]
 for row in results:
  mode=row['mode'];allowed=mode in ['unchanged','initial-same-bytes','cleared-before-text','removed-before-text']
  if row['ok']!=allowed:failures.append(mode+': wrong result')
  if not allowed and row.get('verification'):failures.append(mode+': false readback')
  if not allowed and mode not in ['body-change','final-change','change-event'] and row['body']:failures.append(mode+': wrote body')
  if not allowed and mode not in ['title-change','body-focus','body-change','final-change','change-event','digest-draft'] and row['title']:failures.append(mode+': wrote title')
 assert not failures, failures
 print(json.dumps({'result':'PASS','scenarios':len(results),'network':'fixture fulfill or abort; no live platform','policy':'same bytes before invocation may rebind after SHA-256; any replacement during invocation fails closed'},ensure_ascii=False))
if __name__=='__main__':run()
