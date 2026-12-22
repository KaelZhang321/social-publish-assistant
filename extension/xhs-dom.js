// Original restricted DOM adapter. Runs only in Chrome's isolated world, top frame.
// No page-world code, hidden state, network requests, submit clicks or shadow traversal.
export async function xhsDOM(command) {
 let sideEffectsPossible=false;
 const cleanup=[];
 try { return {ok:true,value:await run()}; }
 catch(error){return {ok:false,error:String(error?.message||error),sideEffectsPossible};}
 finally{for(const dispose of cleanup)dispose();}
 async function run(){
 const fail=message=>{throw new Error(message);};
 const url=new URL(location.href);
 if(url.origin!=='https://creator.xiaohongshu.com')fail('非创作中心');
 if(!command||!['inspect','fill','readback','health'].includes(command.action))fail('不支持的 DOM 操作');
 if(location.href!==command.url)fail('页面 URL 已变化');
 const visible=e=>!!(e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none');
 const all=selector=>[...document.querySelectorAll(selector)].filter(visible);
 // Read-only adapter health: never clicks, types, uploads, or mutates the page.
 if(command.action==='health'){
  const editorPath=url.pathname==='/publish/publish', managerPath=url.pathname==='/new/note-manager';
  const count=selector=>all(selector).length;
  const readInput=e=>e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.value:e.innerText;
  const readUniqueText=selector=>{const values=[...new Set(all(selector).map(e=>e.textContent.trim()).filter(Boolean))];return values.length===1?values[0]:null;};
  const riskSelectors=['.captcha','.captcha-container','.risk-warning','.verify-dialog','.login-container'];
  const riskHits=riskSelectors.map(sel=>({selector:sel,hits:count(sel)})).filter(x=>x.hits>0);
  let identity=null;
  try{
   const nickname=readUniqueText('.user-info .name-box, .user-name, .user-nickname, .account-name');
   const label=readUniqueText('.user-id, .red-id, .account-id');
   const match=label?.match(/^(?:小红书号|账号ID|用户ID)\s*[:：]\s*([A-Za-z0-9_-]{1,80})$/);
   if(nickname)identity={nickname,stableId:match?match[1].toLowerCase():null};
  }catch{}
  const previewSelector='.img.preview, .img-container img, .upload-preview img';
  const editorHasContent=editorPath&&(all('input[placeholder*="标题"]').some(e=>readInput(e).trim())||all('.tiptap[contenteditable="true"], .ql-editor[contenteditable="true"], textarea.d-text').some(e=>readInput(e).trim())||all(previewSelector).length>0||[...document.querySelectorAll('input[type="file"]')].some(e=>e.files?.length));
  return {url:location.href,origin:url.origin,path:url.pathname,page:editorPath?'editor':managerPath?'manager':'unsupported',supported:editorPath||managerPath,adapterVersion:'xhs-dom-2',editorLazy:editorPath&&!editorHasContent,riskPrompt:riskHits.length>0,riskSelectors:riskHits,loginPrompt:count('.login-container')>0,identity,bindingRequired:identity?.stableId?null:'explicit_personal_binding_required',editorEmpty:editorPath?!editorHasContent:null,editorContent:editorPath?editorHasContent:null,unknownParams:editorPath?[...url.searchParams.keys()].filter(k=>!['target','from'].includes(k)):[],selectorHits:{title:count('input[placeholder*="标题"]'),body:count('.tiptap[contenteditable="true"], .ql-editor[contenteditable="true"], textarea.d-text'),image:count(previewSelector),file:count('input[type="file"]'),managerCards:count('.note-item, .note-card')}};
 }
 if(all('.captcha, .captcha-container, .risk-warning, .verify-dialog, .login-container').length)fail('平台要求本人登录、验证或处理风险提示，操作已停止');
 const one=selector=>{const items=all(selector);if(items.length!==1)fail(`页面结构不唯一或不可见：${selector}`);return items[0];};
 const uniqueText=selector=>{const values=[...new Set(all(selector).map(e=>e.textContent.trim()).filter(Boolean))];return values.length===1?values[0]:null;};
 const identity=()=>{
  const nickname=uniqueText('.user-info .name-box, .user-name, .user-nickname, .account-name');
  const label=uniqueText('.user-id, .red-id, .account-id');
  const match=label?.match(/^(?:小红书号|账号ID|用户ID)\s*[:：]\s*([A-Za-z0-9_-]{1,80})$/);
  if(!nickname)fail('无法从可见账号区唯一读取昵称；不会从 URL 或隐藏状态推断');
  return {nickname,stableId:match?match[1].toLowerCase():null};
 };
 const account=identity();
 const personal=command.bindingMode==='personal_manual'&&command.identityEvidence==='user_attested_personal_binding'&&command.personalAttested===true;
 if(command.action!=='inspect'&&(!command.identity||account.nickname!==command.identity.nickname||(personal?account.stableId!==null:(!account.stableId||account.stableId!==command.identity.stableId))))fail('页面账号已变化或缺少显式人工绑定');
 const assertBound=()=>{if(location.href!==command.url||JSON.stringify(identity())!==JSON.stringify(account))fail('页面 URL 或账号变化，结果未知');if(all('.captcha, .captcha-container, .risk-warning, .verify-dialog, .login-container').length)fail('平台要求本人登录、验证或处理风险提示，操作已停止');};
 const editorPath=url.pathname==='/publish/publish';
 const managerPath=url.pathname==='/new/note-manager';
 if(!editorPath&&!managerPath)fail('仅支持新建图文与笔记管理页，不支持 update/编辑已有帖子');
 if(editorPath&&[...url.searchParams.keys()].some(k=>!['target','from'].includes(k)))fail('未知页面参数或已有稿件，拒绝操作');
 const titleSelector='input[placeholder*="标题"]';
 const bodySelector='.tiptap[contenteditable="true"], .ql-editor[contenteditable="true"], textarea.d-text';
 const imageSelector='.img.preview, .img-container img, .upload-preview img';
 const readText=e=>e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.value:(e.innerText.trim()?e.innerText:e.textContent);
 const normalize=s=>s.replace(/\r\n/g,'\n').replace(/\n$/,'');
 const snapshot=()=>({title:readText(one(titleSelector)),body:normalize(readText(one(bodySelector))),images:all(imageSelector).map(e=>({src:e.currentSrc||e.src,loaded:e.complete&&e.naturalWidth>0}))});
 const noExisting=()=>{
  if(all(titleSelector).some(e=>readText(e).trim())||all(bodySelector).some(e=>readText(e).trim())||all(imageSelector).length||[...document.querySelectorAll('input[type="file"]')].some(e=>e.files?.length))fail('编辑器非空或已有图片，禁止覆盖');
 };
 if(command.action==='inspect')return {url:location.href,identity:account,bindingRequired:account.stableId?null:'explicit_personal_binding_required',identityEvidence:account.stableId?'visible_platform_stable_id':'visible_nickname_only_not_platform_id',page:editorPath?'editor':'manager',nonempty:editorPath?!!(all(titleSelector).some(e=>readText(e).trim())||all(bodySelector).some(e=>readText(e).trim())||all(imageSelector).length||[...document.querySelectorAll('input[type="file"]')].some(e=>e.files?.length)):null};
 if(command.action==='readback'){
  if(editorPath)return {url:location.href,identity:account,page:'editor',...snapshot()};
  // Exact title AND explicit ID AND explicit visible status are independent platform observations.
  const cards=all('.note-item, .note-card');const notes=[];
  for(const card of cards){
   const titleElement=card.querySelector('.title, .note-title');
   const title=visible(titleElement)?titleElement.textContent.trim():null;
   if(title!==command.title)continue;
   let id=card.getAttribute('data-note-id');
   if(!id){try{id=JSON.parse(card.getAttribute('data-impression')||'{}').noteId;}catch{}}
   const statusElement=card.querySelector('.status, .note-status');
   const status=visible(statusElement)?statusElement.textContent.trim():null;
   if(/^[a-f0-9]{24}$/.test(id||'')&&status&&['审核中','已发布','未通过','仅自己可见'].includes(status))notes.push({id,title,status});
  }
  if(notes.length!==1)fail('未唯一命中精确标题、笔记 ID 与显式状态；查重/发布结果未知，不能重发');
  return {url:location.href,identity:account,page:'manager',note:notes[0],verification:'platform_dom_observation_not_full_post_verification'};
 }
if(!editorPath)fail('管理页不能填表');
if(!['upload','text'].includes(command.phase))fail('不支持的填入阶段');
if(command.phase==='upload')noExisting();
const image=command.image;
if(!image||!['image/png','image/jpeg'].includes(image.type)||typeof image.data!=='string'||image.data.length>7000000)fail('图片无效');
const bytes=Uint8Array.from(atob(image.data),c=>c.charCodeAt(0));
if(!bytes.length||bytes.length>5*1024*1024)fail('图片大小无效');
const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;
const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
if(!(image.type==='image/png'?png:jpeg))fail('图片 MIME 与文件签名不符');
const fileControl=()=>{const files=[...document.querySelectorAll('input[type="file"]')].filter(e=>!e.disabled&&(!e.accept||/image|png|jpg|jpeg/i.test(e.accept)));if(files.length!==1)fail('未唯一找到图文上传控件；请手动切到普通图文。不会点击模式或发布按钮');return files[0];};
const blankText=()=>{if(all(titleSelector).some(e=>readText(e).trim())||all(bodySelector).some(e=>readText(e).trim()))fail('上传后出现已有正文，停止，禁止覆盖');};
// Media continuity: the authorized upload captures a baseline; the text phase must match that exact baseline, never a fresh page snapshot.
const MEDIA_BASELINE_VERSION=1,MEDIA_GRID=64,HEX16=/^[a-f0-9]{16}$/;
const sameIdentity=(a,b)=>!!a&&!!b&&a.nickname===b.nickname&&(a.stableId??null)===(b.stableId??null);
const fileFingerprint=f=>({name:f.name,size:f.size,type:f.type,lastModified:f.lastModified});
const sameFile=(b,f)=>!!f&&f.name===b.name&&f.size===b.size&&f.type===b.type&&f.lastModified===b.lastModified;
const hashPixels=data=>{let a=2166136261,b=2246822519;for(let i=0;i<data.length;i+=4){a=Math.imul(a^data[i],16777619);a=Math.imul(a^data[i+1],16777619);b=Math.imul(b^data[i+2],16777619);b=Math.imul(b^data[i+3],16777619);}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');};
const fingerprintImage=img=>{const canvas=document.createElement('canvas');canvas.width=MEDIA_GRID;canvas.height=MEDIA_GRID;const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)fail('无法建立图片像素校验');context.drawImage(img,0,0,MEDIA_GRID,MEDIA_GRID);return hashPixels(context.getImageData(0,0,MEDIA_GRID,MEDIA_GRID).data);};
// Derived only from the authorized bytes of this command, never from the live page.
const bytesFingerprint=async()=>{
 const objectUrl=URL.createObjectURL(new Blob([bytes],{type:image.type}));
 try{const probe=new Image();probe.src=objectUrl;await probe.decode();assertPending();if(!probe.naturalWidth||!probe.naturalHeight)fail('上传图片无法解码校验');return {fingerprint:fingerprintImage(probe),width:probe.naturalWidth,height:probe.naturalHeight};}
 finally{URL.revokeObjectURL(objectUrl);}
};
const validBaseline=b=>{
 if(!b||typeof b!=='object'||Array.isArray(b)||b.v!==MEDIA_BASELINE_VERSION||b.url!==command.url||!sameIdentity(b.identity,account))fail('上传媒体基线与当前页面或账号不符，停止写入');
 if(b.digest!==undefined&&(typeof b.digest!=='string'||!/^[a-f0-9]{64}$/.test(b.digest)))fail('上传媒体基线字节摘要无效');
 const f=b.file;
 if(!f||typeof f.name!=='string'||!f.name||f.name.length>255||!['image/png','image/jpeg'].includes(f.type)||!Number.isInteger(f.size)||f.size<1||f.size>5*1024*1024||!Number.isFinite(f.lastModified))fail('上传媒体基线文件信息无效');
 if(!Number.isInteger(b.width)||!Number.isInteger(b.height)||b.width<1||b.height<1||b.width>20000||b.height>20000)fail('上传媒体基线尺寸无效');
 if(b.mode==='pixel'){if(typeof b.fingerprint!=='string'||!HEX16.test(b.fingerprint))fail('上传媒体基线指纹无效');}
 else if(b.mode==='structural'){if(typeof b.src!=='string'||!b.src||b.src.length>4096)fail('上传媒体基线来源无效');}
 else fail('上传媒体基线模式无效');
};
let uploadedFile=null;
const assertMedia=baseline=>{
 // Cleared/removed controls may use the original preview evidence. A populated
 // control must additionally retain the byte-verified immutable File reference.
 const controls=[...document.querySelectorAll('input[type="file"]')].filter(e=>!e.disabled&&(!e.accept||/image|png|jpg|jpeg/i.test(e.accept)));
 // Real Creator Center can mount a second identical image input after the first upload. Empty duplicate controls are inert; only populated controls carry file identity evidence.
 const populated=controls.filter(e=>e.files&&e.files.length);
 if(populated.length>1)fail('单图上传控件状态异常，禁止写入');
 if(populated.length===1&&(populated[0].files.length!==1||!sameFile(baseline.file,populated[0].files[0])||(uploadedFile&&populated[0].files[0]!==uploadedFile)))fail('上传文件已变化，禁止继续写入');
 const images=all(imageSelector);
 if(images.length!==1)fail('单图状态已变化，禁止写入');
 const img=images[0];if(!img.complete||!img.naturalWidth)fail('单图状态已变化，禁止写入');
 if(img.naturalWidth!==baseline.width||img.naturalHeight!==baseline.height)fail('上传图片尺寸已变化，禁止写入');
 if(baseline.mode==='pixel'){
  let current;try{current=fingerprintImage(img);}catch{fail('预览图片无法完成像素校验，禁止继续写入');}
  if(current!==baseline.fingerprint)fail('预览图片与已授权上传不一致，禁止写入');
 }else if((img.currentSrc||img.src)!==baseline.src)fail('预览图片已变化，禁止写入');
};
// SHA-256 is the existing worker/media authorization digest, not the preview hash.
const digestBytes=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
const selected=()=>[...document.querySelectorAll('input[type="file"]')].filter(e=>e.files?.length).map(e=>({input:e,files:[...e.files]}));
const initialSelection=selected();
const initialControls=[...document.querySelectorAll('input[type="file"]')].map(input=>({input,disabled:input.disabled,accept:input.accept}));
let fileChanged=false;
const onFileChange=e=>{if(e.target instanceof HTMLInputElement&&e.target.type==='file')fileChanged=true;};
// Observe DOM events only; never hook page APIs or application/network state.
if(command.phase==='text'){
 document.addEventListener('change',onFileChange,true);document.addEventListener('input',onFileChange,true);
 cleanup.push(()=>{document.removeEventListener('change',onFileChange,true);document.removeEventListener('input',onFileChange,true);});
}
const assertSelection=()=>{
 const now=selected();
 const controls=[...document.querySelectorAll('input[type="file"]')];
 if(controls.length!==initialControls.length||controls.some((input,i)=>input!==initialControls[i].input||input.disabled!==initialControls[i].disabled||input.accept!==initialControls[i].accept))fail('上传控件在校验期间变化，结果未知；停止写入');
 if(fileChanged||now.length!==initialSelection.length||now.some((s,i)=>s.input!==initialSelection[i].input||s.files.length!==initialSelection[i].files.length||s.files.some((f,j)=>f!==initialSelection[i].files[j])))fail('上传文件引用或选择状态已变化，结果未知；禁止继续写入');
};
// Pin both editors and their exact blank strings before any asynchronous work.
// Whitespace-only initial drafts remain allowed, but may not change under us.
const editors=command.phase==='text'?{title:one(titleSelector),body:one(bodySelector)}:null;
const expectedText=editors?{title:readText(editors.title),body:readText(editors.body)}:null;
const assertText=()=>{for(const [key,selector] of [['title',titleSelector],['body',bodySelector]])if(one(selector)!==editors[key]||readText(editors[key])!==expectedText[key])fail('标题或正文内容/节点在填入期间变化，停止覆盖');};
const assertPending=()=>{assertBound();if(command.phase==='text'){assertSelection();blankText();assertText();assertMedia(command.baseline);}};
const requestedBaseline=command.phase==='text'?command.baseline:null;
if(command.phase==='text'){if(!requestedBaseline)fail('缺少上传媒体基线，禁止文本写入');validBaseline(requestedBaseline);assertPending();}
// Pin synchronous File identities BEFORE the first await. Every await is followed
// by a synchronous guard; an async check must not authorize a replacement File.
const bitmap=await createImageBitmap(new Blob([bytes],{type:image.type}));const width=bitmap.width,height=bitmap.height;bitmap.close();
assertPending();
if(!width||!height||width>20000||height>20000||width*height>40000000)fail('图片解码尺寸无效或过大');
if(typeof command.title!=='string'||!command.title||command.title.length>20||typeof command.body!=='string'||!command.body||command.body.length>1000)fail('图文标题/正文超限');
const expected=await bytesFingerprint();
assertPending();
const authorizedDigest=await digestBytes(bytes);
assertPending();
if(command.phase==='text'){
 if(requestedBaseline.digest!==undefined&&requestedBaseline.digest!==authorizedDigest)fail('上传媒体字节摘要与授权不符，停止写入');
 // Files are immutable. Verify this pinned reference's bytes once, then retain
 // identity checks synchronously before every field and final readback.
 if(initialSelection.length){
  if(initialSelection.length!==1||initialSelection[0].files.length!==1)fail('单图文件选择异常');
  const buffer=await initialSelection[0].files[0].arrayBuffer();assertPending();
  const selectedDigest=await digestBytes(buffer);assertPending();
  if(selectedDigest!==authorizedDigest)fail('当前上传文件字节与授权摘要不符，禁止继续写入');
 }
}
if(expected.width!==width||expected.height!==height)fail('图片解码尺寸不一致，停止');
if(command.phase==='upload'){
 const file=new File([bytes],image.type==='image/png'?'cover.png':'cover.jpg',{type:image.type});
 const baseline={v:MEDIA_BASELINE_VERSION,url:location.href,identity:{nickname:account.nickname,stableId:account.stableId},digest:authorizedDigest,mode:'pixel',fingerprint:expected.fingerprint,width,height,file:fileFingerprint(file)};
 const transfer=new DataTransfer();transfer.items.add(file);
 // No await between this final synchronous guard and the first page mutation.
 // Real Creator Center renders title/body lazily after the first image upload; require only the upload control before writing.
 assertBound();noExisting();if(all(titleSelector).length>1||all(bodySelector).length>1)fail('编辑器字段不唯一，停止上传');const input=fileControl();
 sideEffectsPossible=true;input.files=transfer.files;uploadedFile=input.files[0];input.dispatchEvent(new Event('change',{bubbles:true}));
 const until=Date.now()+15000;
 for(;;){
  assertBound();blankText();
  if(all('.upload-error, .error-message').length)fail('平台报告上传失败；不重试');
  const images=all(imageSelector);
  if(images.length>1)fail('单图状态已变化，禁止写入');
  if(images.length===1&&images[0].complete&&!images[0].naturalWidth)fail('预览图片加载失败，结果未知；不重试');
  if(images.length===1&&images[0].complete&&images[0].naturalWidth>0){
   assertMedia(baseline);
   if(all(titleSelector).length===1&&all(bodySelector).length===1&&!all('.uploading, .upload-loading, [aria-busy="true"]').length)break;
  }
  if(Date.now()>=until)fail('上传或编辑器等待超时，结果未知；不重试');
  await new Promise(r=>setTimeout(r,150));
 }
 assertBound();blankText();assertMedia(baseline);
 return {stage:'uploaded_not_submitted',baseline};
}
const baseline=requestedBaseline;
if(baseline.mode==='pixel'&&baseline.fingerprint!==expected.fingerprint)fail('上传媒体基线与本次授权图片不一致，停止写入');
if(baseline.mode!=='pixel'&&(baseline.file.size!==bytes.length||baseline.file.type!==image.type||baseline.width!==width||baseline.height!==height))fail('上传媒体基线与本次授权图片不一致，停止写入');
const assertUploaded=()=>{assertSelection();assertMedia(baseline);};
const guard=()=>{assertBound();assertUploaded();assertText();};
const write=(key,value)=>{
 const element=editors[key];
 guard();element.focus();guard();
 if(element instanceof HTMLInputElement||element instanceof HTMLTextAreaElement){
  guard();Object.getOwnPropertyDescriptor(element instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype,'value').set.call(element,value);
  expectedText[key]=value;guard();
  element.dispatchEvent(new Event('input',{bubbles:true}));guard();
 }else{
  // Revalidate after focus and selection: callbacks must not restore/replace a draft.
  const selection=window.getSelection(),range=document.createRange();
  guard();range.selectNodeContents(element);selection.removeAllRanges();selection.addRange(range);guard();
  const inserted=document.execCommand('insertText',false,value);
  if(inserted){expectedText[key]=value;guard();}
  else{
   // A failed editing command must leave the exact pre-write state intact.
   guard();const fragment=document.createDocumentFragment();
   value.split('\n').forEach((line,i)=>{if(i)fragment.append(document.createElement('br'));fragment.append(document.createTextNode(line));});
   guard();element.replaceChildren(fragment);expectedText[key]=value;guard();
   element.dispatchEvent(new Event('input',{bubbles:true}));guard();
  }
 }
 guard();element.dispatchEvent(new Event('change',{bubbles:true}));guard();
};
guard();sideEffectsPossible=true;write('title',command.title);
write('body',command.body);
guard();await new Promise(r=>setTimeout(r,500));guard();
const result=snapshot();
if(result.title!==command.title||result.body!==command.body||result.images.length!==1||!result.images[0].loaded)fail('标题、全文或单图回读不符；结果未知，不重试');
return {url:location.href,identity:account,page:'editor',...result,verification:'form_readback_only_not_submitted'};
 }
}
