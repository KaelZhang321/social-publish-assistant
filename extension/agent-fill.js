// Authenticated native caller only. No path reads, arbitrary DOM or account attestation.
import {validateTaskPackage, previewSnapshot, equal, assertWriteAllowed, preflight} from './core.js';
import {validateTarget, MAX_IMAGE_BYTES} from './xhs-contract.js';
export const AGENT_FILL_ACTIONS = ['xhs.media.put','xhs.draft.import','xhs.draft.preview','xhs.draft.fill'];
const fail = message => {throw new Error(message);};
function fields(p, keys) {
 if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some(k=>!keys.includes(k))) fail('参数字段无效');
}
export function validateAgentAuthorization(a) {
 fields(a,['intent','scope','userInstruction']);
 if(a.intent!=='fill_only'||a.scope!=='single_xhs_draft'||typeof a.userInstruction!=='string'||!a.userInstruction.trim()||a.userInstruction.length>1000)fail('需明确单篇只填不发布授权');
 return structuredClone(a);
}
export function createAgentFill({dispatch,handle,session,decode=async blob=>{
 const bitmap=await createImageBitmap(blob);
 try{return {width:bitmap.width,height:bitmap.height};}finally{bitmap.close();}
},now=()=>Date.now()}) {
 let media=null, permit=null;
 const live=()=>{if(media&&now()-media.at>600000)media=null;if(permit&&now()-permit.at>600000)permit=null;};
 async function current(id) {
  live();if(!permit||permit.id!==id||permit.consumed||!media||!media.complete)fail('授权已消费、过期或图片丢失；不要重试未知任务');
  const s=await dispatch({type:'list'}),t=s.tasks.find(t=>t.id===permit.taskId),p=s.profiles.find(p=>p.id===t?.accountProfileId);
  if(!t||!p||p.sessionId!==await session()||!equal(permit.snapshot,previewSnapshot(s,t,permit.snapshot.tabId,permit.snapshot.url)))fail('任务、账号或图片已变化');
  if(t.status!=='draft'||t.xhs?.attempt)fail('任务不再是未执行草稿');
  assertWriteAllowed(s,t);return {s,t,p};
 }
 return async function action(action,p) {
  live();
  if(action==='xhs.media.put') {
   fields(p,['uploadId','index','final','name','type','data']);
   if(typeof p.uploadId!=='string'||! /^[A-Za-z0-9_-]{1,64}$/.test(p.uploadId)||!Number.isInteger(p.index)||p.index<0||typeof p.final!=='boolean'||typeof p.name!=='string'||!p.name||p.name.length>255||/[\\/\x00-\x1f]/.test(p.name)||!['image/png','image/jpeg'].includes(p.type)||typeof p.data!=='string'||!p.data.length||p.data.length>700000||p.data.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(p.data))fail('图片分块无效');
   if(permit)fail('已有单篇授权；禁止换图或继续下一篇');
   if(!media){if(p.index!==0)fail('分块必须从 0 开始');media={id:p.uploadId,name:p.name,type:p.type,chunks:[],size:0,at:now()};}
   if(media.complete||media.id!==p.uploadId||media.name!==p.name||media.type!==p.type||p.index!==media.chunks.length)fail('分块乱序或图片已变化');
   if (media && media.chunks.length >= 32) {media=null;fail('图片分块过多');}
   const chunk=Uint8Array.from(atob(p.data),c=>c.charCodeAt(0));
   if(!chunk.length||media.size+chunk.length>MAX_IMAGE_BYTES){media=null;fail('图片超过 5MiB');}
   media.chunks.push(chunk);media.size+=chunk.length;
   if(!p.final)return {uploadId:media.id,nextIndex:media.chunks.length};
   const m=media;media=null;const bytes=new Uint8Array(m.size);let offset=0;for(const c of m.chunks){bytes.set(c,offset);offset+=c.length;}
   const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
   if(!(m.type==='image/png'?png:jpeg))fail('图片 MIME 与签名不符');
   const {width,height}=await decode(new Blob([bytes],{type:m.type}));
   if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>20000||height>20000||width*height>40000000)fail('图片尺寸无效');
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   // Re-encode joined bytes: individual chunk padding must not corrupt concatenation.
   let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
   media={id:m.id,at:m.at,complete:true,descriptor:{name:m.name,type:m.type,size:m.size,width,height,digest},image:{name:m.name,type:m.type,data:btoa(binary)}};
   return {mediaId:media.id,...media.descriptor};
  }
  if(action==='xhs.draft.import') {
   fields(p,['package','mediaId','authorization']);
   const authorization=validateAgentAuthorization(p.authorization);
   if(permit||!media?.complete||media.id!==p.mediaId)fail('图片缺失或已有单篇授权');
   const pkg=validateTaskPackage(p.package);
   if(pkg.tasks.length!==1||pkg.tasks[0].platform!=='xhs'||pkg.tasks[0].images.length!==1||pkg.tasks[0].tags.length)fail('仅允许单篇小红书单图，不自动转换话题');
   const image=pkg.tasks[0].images[0];
   for(const [k,v] of Object.entries(image))if(!equal(v,media.descriptor[k]))fail('图片元数据不符');
   pkg.tasks[0].images=[media.descriptor];
   const before=await dispatch({type:'list'}),id=crypto.randomUUID();
   const state=await dispatch({type:'agent_import',package:pkg,authorization:{...authorization,id,source:'authenticated_local_caller_delegation',createdAt:new Date(now()).toISOString()},sessionId:await session()});
   const added=state.tasks.filter(t=>!before.tasks.some(x=>x.id===t.id));
   if(added.length!==1)fail('重复内容未导入；不会重用既有任务');
   const t=added[0];permit={id,taskId:t.id,at:now(),consumed:false,snapshot:previewSnapshot(state,t,0,'https://creator.xiaohongshu.com/publish/publish')};
   return {authorizationId:id,taskId:t.id,revision:t.revision,media:media.descriptor};
  }
  if(action==='xhs.draft.preview') {
   fields(p,['authorizationId','tabId','url']);await current(p.authorizationId);validateTarget(p.tabId,p.url);
   if(new URL(p.url).pathname!=='/publish/publish')fail('仅支持新建编辑器');
   if(permit.preview) {
    if(permit.preview.tabId!==p.tabId||permit.preview.url!==p.url)fail('预览目标已冻结；更换目标需要全新明确授权，不能复用本授权');
    return {authorizationId:permit.id,preview:structuredClone(permit.preview),media:structuredClone(media.descriptor),intent:'fill_only'};
   }
   const prepared=await handle({type:'xhs_prepare',id:permit.taskId,revision:permit.snapshot.revision,tabId:p.tabId,url:p.url});
   const {s,t}=await current(p.authorizationId);
   if(!equal(prepared.preview,previewSnapshot(s,t,p.tabId,p.url)))fail('预览快照不符');
   permit.preview=structuredClone(prepared.preview);
   permit.snapshot=structuredClone(prepared.preview);
   return {authorizationId:permit.id,preview:structuredClone(permit.preview),media:structuredClone(media.descriptor),intent:'fill_only'};
  }
  if(action==='xhs.draft.fill') {
   fields(p,['authorizationId','preview']);await current(p.authorizationId);
   if(!permit.preview||!equal(p.preview,permit.preview))fail('必须使用完整未变化预览');
   if(preflight(permit.preview).length)fail('文案预检失败');
   permit.consumed=true; // consume before any await that may authorize a page write
   const result=await handle({type:'xhs_guided_fill',id:permit.taskId,revision:permit.preview.revision,tabId:permit.preview.tabId,url:permit.preview.url,preview:permit.preview,reviewed:true,image:media.image,agentAuthorizationId:permit.id});
   return {observation:result.observation,taskId:permit.taskId,intent:'filled_not_published'};
  }
  fail('不支持的受限动作');
 };
}
