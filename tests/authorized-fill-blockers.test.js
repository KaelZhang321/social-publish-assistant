import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createStore,previewSnapshot,emptyState,exportBackup,restoreBackup} from '../extension/core.js';
import {createAgentFill} from '../extension/agent-fill.js';
if (!globalThis.crypto) globalThis.crypto=webcrypto;
const url='https://creator.xiaohongshu.com/publish/publish?target=image';
const authorization={intent:'fill_only',scope:'single_xhs_draft',userInstruction:'仅合成稿填入，不发布'};
const data=Buffer.from([137,80,78,71,13,10,26,10,1]).toString('base64');
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(data,'base64'))).toString('hex');
const pkg=(profile,title)=>({format:'social-publish-task-package',version:1,tasks:[{platform:'xhs',profile,title,body:'合成正文',images:[{name:'cover.png',type:'image/png',size:9,width:1,height:1,digest}]}]});
function controller(dispatch,calls=[]) {return createAgentFill({dispatch,session:async()=>'session',decode:async()=>({width:1,height:1}),handle:async m=>{calls.push(m);const s=await dispatch({type:'list'});return {preview:previewSnapshot(s,s.tasks.find(t=>t.id===m.id),m.tabId,m.url)};}});}
async function stage(a){await a('xhs.media.put',{uploadId:'image',index:0,final:true,name:'cover.png',type:'image/png',data});}
async function setup(){let db={};const storage={get:async()=>structuredClone(db),set:async v=>{db=structuredClone(v);}};const dispatch=createStore(storage);for(const alias of ['甲','乙'])await dispatch({type:'profile_save',identity:{nickname:'同一合成本人',stableId:null},alias,attested:true,sessionId:'session'});return {dispatch,storage,replace:s=>{db={queue:structuredClone(s)};}};}
async function begin(dispatch,id){const s=await dispatch({type:'list'}),t=s.tasks.find(t=>t.id===id),p=s.profiles.find(p=>p.id===t.accountProfileId);const b={id:t.id,revision:t.revision,account:t.account,tabId:1,url,identity:{nickname:p.nickname,stableId:null},bindingMode:'personal_manual',identityEvidence:p.evidence,personalAttested:true,localAccountId:p.id,preview:previewSnapshot(s,t,1,url)};await dispatch({type:'confirm',...b,platform:'xhs',reviewed:true});await dispatch({type:'xhs_bind',...b});return dispatch({type:'xhs_begin',...b,imageDigest:t.media.digest});}
for(const status of ['handed_off','submission_unknown'])for(const legacy of [false,true])for(const backup of [false,true])test(`personal lock ${status}, legacy=${legacy}, backup=${backup} survives store/controller restart`,async()=>{
 const h=await setup();let a=controller(h.dispatch);await stage(a);const first=await a('xhs.draft.import',{package:pkg('甲','第一篇'),mediaId:'image',authorization});
 await begin(h.dispatch,first.taskId);if(status==='submission_unknown')await h.dispatch({type:'xhs_result',id:first.taskId,revision:1,success:false});
 let s=await h.dispatch({type:'list'});if(legacy)s.tasks[0].platformAccountId=s.profiles[0].id;
 const original=structuredClone(s.tasks[0]);if(backup)s=restoreBackup({...emptyState(),profiles:structuredClone(s.profiles)},exportBackup(s));h.replace(s);
 const restarted=createStore(h.storage);a=controller(restarted);await stage(a);
 await assert.rejects(()=>a('xhs.draft.import',{package:pkg('乙','第二篇'),mediaId:'image',authorization}),/账号|锁/);
 assert.deepEqual((await restarted({type:'list'})).tasks[0],original);
 // Ordinary package import may stage a draft, but cannot create another attempt.
 s=await restarted({type:'import_package',package:pkg('乙','人工导入')});
 assert.equal(s.tasks.at(-1).platformAccountId,null);
 await assert.rejects(()=>begin(restarted,s.tasks.at(-1).id),/账号|锁/);
 assert.deepEqual((await restarted({type:'list'})).tasks[0],original);
});
test('new package personal identity is null, never a local profile UUID',async()=>{const h=await setup();const s=await h.dispatch({type:'import_package',package:pkg('甲','合成')});assert.equal(s.tasks[0].platformAccountId,null);});
test('first preview freezes exact tab and URL; identical reads are idempotent',async()=>{
 const h=await setup(),calls=[],a=controller(h.dispatch,calls);await stage(a);const r=await a('xhs.draft.import',{package:pkg('甲','合成'),mediaId:'image',authorization});
 const request={authorizationId:r.authorizationId,tabId:8,url},first=await a('xhs.draft.preview',request);
 await assert.rejects(()=>a('xhs.draft.preview',{...request,tabId:9}),/授权|预览|目标/);
 await assert.rejects(()=>a('xhs.draft.preview',{...request,url:url+'&from=personal'}),/授权|预览|目标/);
 assert.deepEqual(await a('xhs.draft.preview',request),first);
 assert.equal(calls.length,1);assert.equal(calls[0].type,'xhs_prepare');
});
for(const change of ['revision','media','profile'])test(`preview cannot refresh ${change} under same authorization`,async()=>{
 const h=await setup(),a=controller(h.dispatch);await stage(a);const r=await a('xhs.draft.import',{package:pkg('甲','合成'),mediaId:'image',authorization}),q={authorizationId:r.authorizationId,tabId:8,url};
 await a('xhs.draft.preview',q);const s=await h.dispatch({type:'list'}),t=s.tasks[0];
 if(change==='revision')await h.dispatch({type:'edit',id:t.id,task:{...t,body:'改稿'}});
 if(change==='media')await h.dispatch({type:'media',id:t.id,revision:t.revision,digest:'a'.repeat(64),width:1,height:1,mime:'image/png'});
 if(change==='profile')await h.dispatch({type:'profile_save',profileId:s.profiles[0].id,identity:{nickname:'新昵称',stableId:null},alias:'甲',attested:true,sessionId:'session'});
 await assert.rejects(()=>a('xhs.draft.preview',q));
});
