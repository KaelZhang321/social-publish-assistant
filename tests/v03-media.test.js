import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,reduce,exportBackup,restoreBackup,previewSnapshot} from '../extension/core.js';
let n=0;const env={id:()=>`media-${++n}`,now:()=> '2026-12-21T00:00:00Z'};
const url='https://creator.xiaohongshu.com/publish/publish';
const baseline={v:1,url,identity:{nickname:'合成账号',stableId:'same_123'},mode:'pixel',fingerprint:'0123456789abcdef',width:1080,height:1440,file:{name:'cover.png',size:68,type:'image/png',lastModified:1700000000000}};
function attemptState(){
 let s=reduce(emptyState(),{type:'profile_save',identity:{nickname:'合成账号',stableId:'same_123'},attested:true,sessionId:'session'},env);const p=s.profiles[0];
 s=reduce(s,{type:'import',tasks:[{platform:'xhs',account:p.id,accountProfileId:p.id,title:'媒体基线稿',body:'测试不发布'}]},env);s.tasks[0].media={digest:'a'.repeat(64)};
 const t=s.tasks[0],b={id:t.id,revision:t.revision,account:t.account,tabId:7,url,identity:{nickname:p.nickname,stableId:p.stableId}};
 s=reduce(s,{type:'confirm',...b,platform:'xhs',reviewed:true,preview:previewSnapshot(s,t,7,url)},env);
 s=reduce(s,{type:'xhs_bind',...b},env);
 return reduce(s,{type:'xhs_begin',...b,preview:previewSnapshot(s,t,7,url),imageDigest:'a'.repeat(64)},env);
}
test('upload media baseline persists once with writing_text, cannot be overwritten or attached to readback',()=>{
 const s=attemptState(),id=s.tasks[0].id;
 const next=reduce(s,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline},env);
 assert.deepEqual(next.tasks[0].xhs.attempt.mediaBaseline,baseline);assert.equal(next.tasks[0].xhs.attempt.stage,'writing_text');
 assert.throws(()=>reduce(next,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline:{...baseline,fingerprint:'fedcba9876543210'}},env),/禁止覆盖/);
 assert.throws(()=>reduce(next,{type:'xhs_stage',id,revision:1,stage:'readback',baseline},env),/仅文案阶段/);
 const rb=reduce(next,{type:'xhs_stage',id,revision:1,stage:'readback'},env);
 assert.equal(rb.tasks[0].xhs.attempt.stage,'readback');assert.deepEqual(rb.tasks[0].xhs.attempt.mediaBaseline,baseline);
});
test('malformed or mismatched media baselines are rejected atomically before stage changes',()=>{
 const s=attemptState(),id=s.tasks[0].id;
 const {fingerprint,...noFp}=baseline;
 const bad=[null,[],{...baseline,v:2},{...baseline,url:url+'?target=image'},{...baseline,identity:{nickname:'别人',stableId:'same_123'}},{...baseline,identity:{nickname:'合成账号',stableId:'other_123'}},{...baseline,file:{...baseline.file,size:0}},{...baseline,file:{...baseline.file,size:5*1024*1024+1}},{...baseline,file:{...baseline.file,type:'image/gif'}},{...baseline,file:{...baseline.file,name:''}},{...baseline,width:0},{...baseline,width:20001},{...baseline,fingerprint:'XYZ'},{...baseline,fingerprint:'0123456789abcde'},{...baseline,mode:'magic'},{...noFp,mode:'pixel'},{...noFp,mode:'structural'},{...noFp,mode:'structural',src:''}];
 for(const b of bad){assert.throws(()=>reduce(s,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline:b},env));assert.equal(s.tasks[0].xhs.attempt.stage,'uploading');assert.equal(s.tasks[0].xhs.attempt.mediaBaseline,undefined);}
 const structural=reduce(s,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline:{...noFp,mode:'structural',src:'blob:https://creator.xiaohongshu.com/synthetic'}},env);
 assert.equal(structural.tasks[0].xhs.attempt.mediaBaseline.mode,'structural');
});
test('unknown result, backup and restore preserve the persisted media baseline and keep the retry lock',()=>{
 const s=attemptState(),id=s.tasks[0].id;
 const staged=reduce(s,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline},env);
 const unknown=reduce(staged,{type:'xhs_result',id,revision:1,success:false},env);
 assert.equal(unknown.tasks[0].status,'submission_unknown');assert.equal(unknown.tasks[0].xhs.attempt.result,'unknown');assert.deepEqual(unknown.tasks[0].xhs.attempt.mediaBaseline,baseline);
 const restored=restoreBackup(emptyState(),exportBackup(unknown));
 assert.equal(restored.tasks[0].status,'submission_unknown');assert.deepEqual(restored.tasks[0].xhs.attempt.mediaBaseline,baseline);
 assert.throws(()=>reduce(restored,{type:'xhs_stage',id,revision:1,stage:'writing_text',baseline},env));
});