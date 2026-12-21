import test from 'node:test';
import assert from 'node:assert/strict';
import {reduce,emptyState,preflight} from '../extension/core.js';
import {trustedSender,validateTarget} from '../extension/xhs-contract.js';
const identity={nickname:'合成测试号',stableId:'fixture_123'};
const bind={id:'test',tabId:7,url:'https://creator.xiaohongshu.com/publish/publish',revision:1,account:'fixture_123',identity};
const env={id:()=> 'test',now:()=> 'fixture'};
function ready(){let s=reduce(emptyState(),{type:'import',tasks:[{platform:'xhs',account:'fixture_123',title:'测试不要发布',body:'合成正文\n第二行'}]},env);return reduce(s,{type:'confirm',id:'test',platform:'xhs',account:'fixture_123',revision:1,reviewed:true},env);}
function bound(){return reduce(ready(),{type:'xhs_bind',...bind},env);}
const begin={type:'xhs_begin',...bind,imageDigest:'a'.repeat(64)};
const personal={...bind,identity:{nickname:'合成个人号',stableId:null},bindingMode:'personal_manual',identityEvidence:'user_attested_personal_binding',personalAttested:true,localAccountId:'fixture_123'};
test('personal mode explicit attestation and local ID, no silent fallback, tab/revision/identity guards',()=>{
 for(const bad of [{personalAttested:false},{personalAttested:undefined},{identityEvidence:undefined},{localAccountId:'wrong'},{bindingMode:undefined},{identity:{nickname:'合成个人号',stableId:'fixture_123'}}])assert.throws(()=>reduce(ready(),{type:'xhs_bind',...personal,...bad},env));
 const s=reduce(ready(),{type:'xhs_bind',...personal},env);assert.equal(s.tasks[0].xhs.identityEvidence,'user_attested_personal_binding');assert.equal(s.tasks[0].xhs.identity.stableId,null);
 for(const bad of [{revision:2},{tabId:8},{url:bind.url+'?from=other'},{identity:{nickname:'other',stableId:null}},{personalAttested:false},{bindingMode:'strict_stable_id'},{identityEvidence:'visible_platform_stable_id'}])assert.throws(()=>reduce(s,{...personal,type:'xhs_begin',imageDigest:'a'.repeat(64),...bad},env));
 assert.equal(reduce(s,{...personal,type:'xhs_begin',imageDigest:'a'.repeat(64)},env).tasks[0].xhs.attempt.result,'unknown');
 const edited=reduce(s,{type:'edit',id:'test',task:{platform:'xhs',account:'fixture_123',title:'改稿',body:'改稿正文'}},env);assert.equal(edited.tasks[0].xhs,undefined);
});
test('reject malicious page/content/frame/other-extension senders',()=>{const runtime={id:'own',getURL:p=>'chrome-extension://own/'+p};for(const sender of [{id:'evil',url:runtime.getURL('sidepanel.html')},{id:'own',url:'https://creator.xiaohongshu.com/'},{id:'own',url:runtime.getURL('sidepanel.html'),tab:{id:7},frameId:2},{id:'own',url:runtime.getURL('sidepanel.html')+'?fake'}])assert.equal(trustedSender(sender,runtime),false);assert.equal(trustedSender({id:'own',url:runtime.getURL('sidepanel.html')},runtime),true);});
test('target restricted to exact creator new editor/manager',()=>{for(const url of ['https://evil.test/publish/publish','https://creator.xiaohongshu.com/publish/update?id=1','https://creator.xiaohongshu.com.evil.test/new/note-manager'])assert.throws(()=>validateTarget(7,url));assert.throws(()=>validateTarget('7',bind.url));});
test('binding and fill reject stale revision wrong account tab URL identity',()=>{for(const bad of [{revision:2},{account:'wrong'},{identity:{...identity,stableId:'wrong'}}])assert.throws(()=>reduce(ready(),{type:'xhs_bind',...bind,...bad},env));for(const bad of [{revision:2},{tabId:8},{url:bind.url+'?target=image'},{identity:{...identity,nickname:'other'}},{imageDigest:'bad'}])assert.throws(()=>reduce(bound(),{...begin,...bad},env));});
test('durable fill attempt prevents retries, rebind and unknown-state fill',()=>{const s=reduce(bound(),begin,env);assert.equal(s.tasks[0].xhs.attempt.result,'unknown');for(const cmd of [begin,{type:'xhs_bind',...bind}])assert.throws(()=>reduce(s,cmd,env));const failed=reduce(s,{type:'xhs_result',id:'test',revision:1,success:false},env);assert.equal(failed.tasks[0].status,'submission_unknown');assert.throws(()=>reduce(failed,begin,env));});
test('full form readback and platform observation do not imply published user receipt',()=>{let s=reduce(bound(),begin,env);s=reduce(s,{type:'xhs_result',id:'test',revision:1,success:true,observation:{verification:'form_readback_only_not_submitted'}},env);s=reduce(s,{type:'xhs_observation',id:'test',revision:1,observation:{note:{id:'0123456789abcdef01234567',status:'审核中'}}},env);assert.equal(s.tasks[0].receipt,null);assert.equal(s.tasks[0].status,'handed_off');assert.ok(s.tasks[0].xhs.platformObservation);assert.throws(()=>reduce(s,begin,env));});
test('revision change clears identity binding and UTF16 title budget enforced',()=>{const s=reduce(bound(),{type:'edit',id:'test',task:{platform:'xhs',account:'fixture_123',title:'改稿',body:'改稿正文'}},env);assert.equal(s.tasks[0].xhs,undefined);assert.equal(s.tasks[0].revision,2);assert.ok(preflight({platform:'xhs',title:'😀'.repeat(11),body:'合成'}).length);});
test('manual check archives uploaded-unknown evidence and clears the XHS account lock',()=>{
 let s=reduce(bound(),begin,env); s=reduce(s,{type:'xhs_result',id:'test',revision:1,success:false},env);
 const base={type:'reconcile_uploaded',id:'test',account:'fixture_123',attested:true,note:'已在笔记管理页核对没有此稿的发布记录'};
 for(const bad of [{attested:false},{note:'太短'},{account:'other'}])assert.throws(()=>reduce(s,{...base,...bad},env));
 const next=reduce(s,base,env);
 assert.equal(next.tasks.length,0);assert.equal(next.archives.length,1);
 assert.equal(next.archives[0].reconciliation.kind,'manual_check_after_upload_unknown');
 assert.equal(next.archives[0].xhs.attempt.result,'unknown');
 const env2={id:()=> 'test2',now:()=> 'fixture2'};
 let t=reduce(next,{type:'import',tasks:[{platform:'xhs',account:'fixture_123',title:'下一条测试',body:'合成正文'}]},env2);
 assert.equal(t.tasks[0].id,'test2');
 t=reduce(t,{type:'confirm',id:'test2',platform:'xhs',account:'fixture_123',revision:1,reviewed:true},env2);
 t=reduce(t,{type:'xhs_bind',...bind,id:'test2'},env2);
 t=reduce(t,{...begin,id:'test2'},env2);
 assert.equal(t.tasks[0].status,'handed_off');assert.equal(t.tasks[0].xhs.attempt.result,'unknown');
});
