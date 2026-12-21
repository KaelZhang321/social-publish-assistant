import {createStore,MAX_FILE_BYTES,previewSnapshot,assertWriteAllowed,equal} from './core.js';
import {xhsDOM} from './xhs-dom.js';
import {XHS_ORIGIN,trustedSender,validateTarget,validateBinding} from './xhs-contract.js';
const dispatch=createStore(chrome.storage.local);
// Session storage survives worker suspension, but not a browser restart.
async function session(){const saved=await chrome.storage.session.get('identitySession');if(saved.identitySession)return saved.identitySession;const id=crypto.randomUUID();await chrome.storage.session.set({identitySession:id});return id;}
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error);
let tail=Promise.resolve();
async function dom(tabId,url,command){
 validateTarget(tabId,url);
 if(!(await chrome.permissions.contains({origins:[XHS_ORIGIN]})))throw new Error('请先点击授权创作中心');
 const tab=await chrome.tabs.get(tabId);if(tab.url!==url||tab.pendingUrl&&tab.pendingUrl!==url)throw new Error('tab URL 已变化');
 const results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'ISOLATED',func:xhsDOM,args:[{...command,url}]});
 if(results.length!==1||!results[0].result)throw new Error('DOM 回读无确定结果');
 if(results[0].result.ok!==true){const e=new Error(results[0].result.error||'DOM 操作失败');e.sideEffectsPossible=results[0].result.sideEffectsPossible;throw e;}
 const after=await chrome.tabs.get(tabId);if(after.url!==url)throw new Error('操作期间页面跳转，结果未知');
 return results[0].result.value;
}
async function handle(m){
 if(m.type==='profile_connect'){
  const observation=await dom(m.tabId,m.url,{action:'inspect'});
  if(observation.page!=='editor'||observation.nonempty)throw new Error('请选择空白普通图文页');
  if(JSON.stringify(m.identity)!==JSON.stringify(observation.identity))throw new Error('目标账号已变化，请重新确认');
  return {state:await dispatch({...m,type:'profile_save',sessionId:await session()})};
 }
 if(m.type==='xhs_prepare'){
  const state=await dispatch({type:'list'}),t=state.tasks.find(t=>t.id===m.id),p=state.profiles.find(p=>p.id===t?.accountProfileId);
  if(!t||!p||t.revision!==m.revision||p.sessionId!==await session())throw new Error('登录上下文无法确认，请在设置重新确认此账号');
  const observed=await dom(m.tabId,m.url,{action:'inspect'});
  if(observed.page!=='editor'||observed.nonempty||observed.identity.nickname!==p.nickname||observed.identity.stableId!==p.stableId)throw new Error('目标已变化或存在旧稿，请重新确认账号或新建空白页');
  return {state,observation:observed,preview:previewSnapshot(state,t,m.tabId,m.url)};
 }
 if(m.type==='xhs_guided_fill'){
  if(m.reviewed!==true)throw new Error('请确认当前账号、稿件和图片');
  const prepared=await handle({...m,type:'xhs_prepare'});
  if(!m.preview||!equal(m.preview,prepared.preview))throw new Error('账号配置或预览已变化，请重新检查并预览');
  let state=await dispatch({type:'list'}),t=state.tasks.find(t=>t.id===m.id),p=state.profiles.find(p=>p.id===t.accountProfileId);
  const b={preview:m.preview,id:t.id,revision:t.revision,account:t.account,tabId:m.tabId,url:m.url,identity:{nickname:p.nickname,stableId:p.stableId},bindingMode:p.evidence==='visible_platform_stable_id'?'strict_stable_id':'personal_manual',identityEvidence:p.evidence,personalAttested:true,localAccountId:p.id};
  await dispatch({type:'confirm',id:t.id,revision:t.revision,account:t.account,platform:'xhs',reviewed:true,preview:m.preview});
  await handle({...b,type:'xhs_bind_request'});
  return handle({...b,type:'xhs_fill',image:m.image});
 }
 if(m.type==='xhs_open_bound'){
  const state=await dispatch({type:'list'}),t=state.tasks.find(t=>t.id===m.id);
  if(!t?.xhs?.attempt)throw new Error('没有可确认的原填入现场，请只读核对，不要重新填入');
  let tab;try{tab=await chrome.tabs.get(t.xhs.tabId);}catch{throw new Error('原填入标签页已关闭，无法恢复现场；请去管理页只读核对，不会新建或重填');}
  if(tab.url!==t.xhs.url||tab.pendingUrl)throw new Error('原标签页 URL 已变化，无法确认原现场；请只读核对，不会新建或重填');
  await chrome.tabs.update(tab.id,{active:true});await chrome.windows.update(tab.windowId,{focused:true});
  return {state};
 }
 if(m.type==='xhs_tabs'){
  const tabs=await chrome.tabs.query({url:XHS_ORIGIN});
  const candidates=[];for(const t of tabs.filter(t=>!t.pendingUrl)){try{const o=await dom(t.id,t.url,{action:'inspect'});candidates.push({id:t.id,url:t.url,observation:o,eligible:o.page==='editor'&&!o.nonempty});}catch{candidates.push({id:t.id,url:t.url,eligible:false});}}
  return {state:await dispatch({type:'list'}),tabs:candidates};
 }
 if(m.type==='xhs_inspect')return {state:await dispatch({type:'list'}),observation:await dom(m.tabId,m.url,{action:'inspect'})};
 if(['xhs_bind_request','xhs_fill','xhs_readback'].includes(m.type)){
  const state=await dispatch({type:'list'}),t=state.tasks.find(t=>t.id===m.id);
  if(!t||t.revision!==m.revision)throw new Error('任务或版本不符');
  if(m.type==='xhs_bind_request'){
   const observed=await dom(m.tabId,m.url,{action:'inspect'});
   validateBinding(t,m);
   if(observed.page!=='editor'||observed.nonempty||JSON.stringify(observed.identity)!==JSON.stringify(m.identity))throw new Error('账号不符或编辑器非空');
   return {state:await dispatch({...m,type:'xhs_bind'})};
  }
  if(!t.xhs)throw new Error('请先绑定精确页面与身份');
  if(m.type==='xhs_readback'){
   validateTarget(m.tabId,m.url);
   if(new URL(m.url).pathname==='/publish/publish'&&(m.tabId!==t.xhs.tabId||m.url!==t.xhs.url))throw new Error('编辑器回读必须使用绑定 tab/URL');
   const observation=await dom(m.tabId,m.url,{action:'readback',identity:t.xhs.identity,bindingMode:t.xhs.bindingMode,identityEvidence:t.xhs.identityEvidence,personalAttested:t.xhs.personalAttested,title:t.title});
   return {state:await dispatch({type:'xhs_observation',id:t.id,revision:t.revision,observation}),observation};
  }
  assertWriteAllowed(state,t);
  const b={preview:m.preview,id:t.id,revision:m.revision,account:m.account,tabId:m.tabId,url:m.url,identity:m.identity,bindingMode:m.bindingMode,identityEvidence:m.identityEvidence,personalAttested:m.personalAttested,localAccountId:m.localAccountId};validateBinding(t,b);
  if(t.accountProfileId){const p=state.profiles.find(p=>p.id===t.accountProfileId);if(!p||p.sessionId!==await session()||p.nickname!==b.identity.nickname||p.stableId!==b.identity.stableId)throw new Error('常用账号上下文失效，请重新确认');}
  const before=await dom(b.tabId,b.url,{action:'inspect'});if(before.page!=='editor'||before.nonempty||JSON.stringify(before.identity)!==JSON.stringify(b.identity))throw new Error('页面变化或已有内容，尚未写入，请重新检查');
  if(!m.image||!['image/png','image/jpeg'].includes(m.image.type)||typeof m.image.data!=='string'||m.image.data.length>7000000)throw new Error('图片格式/大小无效');
  const bytes=Uint8Array.from(atob(m.image.data),c=>c.charCodeAt(0));
  const imageDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(t.media&&t.media.digest!==imageDigest)throw new Error('图片已变化，请重新检查并确认当前图片');
  // Persist attempt BEFORE any page side effect. Worker interruption cannot permit retry.
  await dispatch({...b,type:'xhs_begin',imageDigest});
  let uploaded=false;
  try{
   const payload={action:'fill',identity:b.identity,bindingMode:b.bindingMode,identityEvidence:b.identityEvidence,personalAttested:b.personalAttested,title:t.title,body:t.body,image:m.image};
   const uploadResult=await dom(b.tabId,b.url,{...payload,phase:'upload'});uploaded=true;
   if(!uploadResult||uploadResult.stage!=='uploaded_not_submitted'||!uploadResult.baseline||typeof uploadResult.baseline!=='object')throw new Error('上传结果缺少媒体基线，结果未知；请查看现场并只读核对，不要重复上传');
   // Persist the upload baseline before any text write; text phase must match this exact baseline.
   await dispatch({type:'xhs_stage',id:t.id,revision:t.revision,stage:'writing_text',baseline:uploadResult.baseline});
   const observation=await dom(b.tabId,b.url,{...payload,phase:'text',baseline:uploadResult.baseline});
   await dispatch({type:'xhs_stage',id:t.id,revision:t.revision,stage:'readback'});
   return {state:await dispatch({type:'xhs_result',id:t.id,revision:t.revision,success:true,observation}),observation};
  }catch(error){await dispatch({type:'xhs_result',id:t.id,revision:t.revision,success:false,definitelyNotWritten:!uploaded&&error.sideEffectsPossible===false});throw error;}
 }
 if(!['list','import','edit','confirm','handoff','unknown','reconcile','receipt','restore','archive','test_resume','media'].includes(m.type))throw new Error('不支持的外部命令');
 return {state:await dispatch(m)};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(!trustedSender(sender,chrome.runtime))return false;
 if(!m||JSON.stringify(m).length>(['xhs_fill','xhs_guided_fill'].includes(m.type)?7100000:m.type==='restore'?5000000:MAX_FILE_BYTES)){reply({ok:false,error:'请求过大或无效'});return false;}
 const run=tail.then(()=>handle(m));tail=run.catch(()=>{});
 run.then(result=>reply({ok:true,...result}),async error=>{let possible=true;try{const s=await dispatch({type:'list'});possible=!!s.tasks.find(t=>t.id===m.id)?.xhs?.attempt;}catch{}reply({ok:false,error:error.message,problem:{code:possible?'RESULT_UNKNOWN':'PRECHECK_FAILED',stage:possible?'现场对账':'写入前检查',what:error.message,possibleWrite:possible,next:possible?'查看创作中心现场并只读核验；不要重复上传':'处理提示后重新检查，或使用人工复制'}});});return true;
});
