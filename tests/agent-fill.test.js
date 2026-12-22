import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createAgentFill, AGENT_FILL_ACTIONS} from '../extension/agent-fill.js';
import {createStore} from '../extension/core.js';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,1]);
const data=Buffer.from(bytes).toString('base64');
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
const auth={intent:'fill_only',scope:'single_xhs_draft',userInstruction:'修改插件，然后填入首篇，不发布'};
const url='https://creator.xiaohongshu.com/publish/publish?target=image';
async function setup(decode=async()=>({width:2,height:3}), options={}) {
 let db={};const dispatch=createStore({get:async()=>structuredClone(db),set:async v=>{db=structuredClone(v);}});
 await dispatch({type:'profile_save',identity:{nickname:'测试本人',stableId:null},alias:'测试',attested:true,sessionId:'session'});
 const calls=[];
 const handle=async m=>{calls.push(m);if(m.type==='xhs_prepare'){const state=await dispatch({type:'list'});const {previewSnapshot}=await import('../extension/core.js');return {preview:previewSnapshot(state,state.tasks.find(t=>t.id===m.id),m.tabId,m.url)};} return {observation:{page:'editor',title:'标题',body:'正文',images:[{loaded:true}]}};};
 const action=createAgentFill({dispatch,handle:async m=>{if(m.type==='xhs_guided_fill'&&options.failFill)throw Error('partial/transport');return handle(m);},session:async()=>'session',decode,...(options.now?{now:options.now}:{})});
 return {action,dispatch,calls};
}
async function stage(action){return action('xhs.media.put',{uploadId:'image1',index:0,final:true,name:'cover.png',type:'image/png',data});}
const pkg={format:'social-publish-task-package',version:1,tasks:[{platform:'xhs',profile:'测试',title:'标题',body:'正文',images:[{name:'cover.png'}]}]};
async function imported(h){await stage(h.action);return h.action('xhs.draft.import',{package:pkg,mediaId:'image1',authorization:auth});}
test('only four explicit actions, chunks bounded ordered and strict schema',async()=>{
 assert.equal(AGENT_FILL_ACTIONS.length,4);const {action}=await setup();
 for(const p of [{uploadId:'i',index:1,final:true,name:'a.png',type:'image/png',data},{uploadId:'i',index:0,final:true,name:'../a.png',type:'image/png',data},{uploadId:'i',index:0,final:true,name:'a.png',type:'image/png',data,path:'/secret'}])await assert.rejects(()=>action('xhs.media.put',p));
 assert.equal((await stage(action)).digest,digest);
 await assert.rejects(()=>stage(action));
});
test('bad signature, bad decode, oversize dimensions rejected before import',async()=>{
 const a=await setup();await assert.rejects(()=>a.action('xhs.media.put',{uploadId:'bad',index:0,final:true,name:'a.png',type:'image/png',data:'YWJj'}));
 const b=await setup(async()=>{throw Error('decode');});await assert.rejects(()=>stage(b.action));
 const c=await setup(async()=>({width:20001,height:1}));await assert.rejects(()=>stage(c.action));
 assert.equal((await a.dispatch({type:'list'})).tasks.length,0);
});
test('delegated authorization mandatory, single XHS only, no profile creation',async()=>{
 const h=await setup();await stage(h.action);
 for(const p of [{package:pkg,mediaId:'image1'}, {package:{...pkg,tasks:[...pkg.tasks,...pkg.tasks]},mediaId:'image1',authorization:auth},{package:{...pkg,tasks:[{...pkg.tasks[0],profile:'absent'}]},mediaId:'image1',authorization:auth}])await assert.rejects(()=>h.action('xhs.draft.import',p));
 assert.equal((await h.dispatch({type:'list'})).tasks.length,0);
});
test('import binds decoded metadata, audit source, complete preview, exact one-shot fill',async()=>{
 const h=await setup();const r=await imported(h);const s=await h.dispatch({type:'list'});
 assert.equal(s.tasks[0].media.digest,digest);assert.equal(s.tasks[0].media.width,2);
 assert.equal(s.tasks[0].agentAuthorization.intent,'fill_only');
 const p=await h.action('xhs.draft.preview',{authorizationId:r.authorizationId,tabId:8,url});
 assert.equal(p.preview.body,'正文');assert.equal(p.preview.profile.nickname,'测试本人');assert.equal(p.media.size,bytes.length);
 await assert.rejects(()=>h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:{...p.preview,tabId:9}}));
 const filled=await h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:p.preview});assert.equal(filled.observation.page,'editor');
 assert.equal(h.calls.at(-1).type,'xhs_guided_fill');assert.equal(h.calls.at(-1).image.data,data);
 await assert.rejects(()=>h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:p.preview}));
});
test('task edit or profile revision invalidates authorization',async()=>{
 const h=await setup();const r=await imported(h);const p=await h.action('xhs.draft.preview',{authorizationId:r.authorizationId,tabId:8,url});
 const t=(await h.dispatch({type:'list'})).tasks[0];await h.dispatch({type:'edit',id:t.id,task:{...t,body:'已改稿'}});
 await assert.rejects(()=>h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:p.preview}));
});
test('transport/partial failure consumes permit; no retry or next import',async()=>{
 const h=await setup(undefined,{failFill:true});const r=await imported(h);const p=await h.action('xhs.draft.preview',{authorizationId:r.authorizationId,tabId:8,url});
 await assert.rejects(()=>h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:p.preview}),/partial/);
 await assert.rejects(()=>h.action('xhs.draft.preview',{authorizationId:r.authorizationId,tabId:8,url}));
 await assert.rejects(()=>imported(h));
});
test('ordered multiple chunks join by decoded bytes, expiration discards media',async()=>{
 let clock=1;const h=await setup(undefined,{now:()=>clock});
 await h.action('xhs.media.put',{uploadId:'chunks',index:0,final:false,name:'cover.png',type:'image/png',data:Buffer.from(bytes.subarray(0,4)).toString('base64')});
 const m=await h.action('xhs.media.put',{uploadId:'chunks',index:1,final:true,name:'cover.png',type:'image/png',data:Buffer.from(bytes.subarray(4)).toString('base64')});
 assert.equal(m.digest,digest);clock=600002;
 await assert.rejects(()=>h.action('xhs.draft.import',{package:pkg,mediaId:'chunks',authorization:auth}));
});
test('profile change and browser session invalidate authorization; metadata changes fail atomically',async()=>{
 const h=await setup();const r=await imported(h);const p=await h.action('xhs.draft.preview',{authorizationId:r.authorizationId,tabId:8,url});
 const profile=(await h.dispatch({type:'list'})).profiles[0];
 await h.dispatch({type:'profile_save',profileId:profile.id,identity:{nickname:'另一个本人号',stableId:null},alias:'测试',attested:true,sessionId:'session'});
 await assert.rejects(()=>h.action('xhs.draft.fill',{authorizationId:r.authorizationId,preview:p.preview}));
 const b=await setup();await stage(b.action);
 await assert.rejects(()=>b.action('xhs.draft.import',{package:{...pkg,tasks:[{...pkg.tasks[0],images:[{name:'cover.png',digest:'f'.repeat(64),type:'image/png',size:9,width:2,height:3}]}]},mediaId:'image1',authorization:auth}));
 assert.equal((await b.dispatch({type:'list'})).tasks.length,0);
 const q=(await b.dispatch({type:'list'})).profiles[0];
 await b.dispatch({type:'profile_save',profileId:q.id,identity:{nickname:q.nickname,stableId:null},attested:true,sessionId:'old-session'});
 await assert.rejects(()=>b.action('xhs.draft.import',{package:pkg,mediaId:'image1',authorization:auth}));
});
