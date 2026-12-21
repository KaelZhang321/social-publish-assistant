import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,reduce,exportBackup,restoreBackup,createStore,previewSnapshot} from '../extension/core.js';
let n=0;const env={id:()=>`fix-${++n}`,now:()=> '2026-12-21T00:00:00Z'};
const url='https://creator.xiaohongshu.com/publish/publish';
function profile(s,stableId='same_123'){return reduce(s,{type:'profile_save',identity:{nickname:'合成账号',stableId},attested:true,sessionId:'session'},env);}
function add(s,p,title='合成稿'){s=reduce(s,{type:'import',tasks:[{platform:'xhs',account:p.id,accountProfileId:p.id,title,body:'测试不发布'}]},env);s.tasks.at(-1).media={digest:'a'.repeat(64)};return s;}
function begin(s,t,p){const b={id:t.id,revision:t.revision,account:t.account,tabId:7,url,identity:{nickname:p.nickname,stableId:p.stableId},...(p.stableId?{}:{bindingMode:'personal_manual',identityEvidence:p.evidence,personalAttested:true,localAccountId:p.id})};const preview=previewSnapshot(s,t,7,url);s=reduce(s,{type:'confirm',...b,platform:'xhs',reviewed:true,preview},env);s=reduce(s,{type:'xhs_bind',...b},env);return reduce(s,{type:'xhs_begin',...b,preview,imageDigest:'a'.repeat(64)},env);}
test('profile change invalidates preview and atomically rejects stale begin even with refreshed task revision',()=>{
 let s=profile(emptyState());s=add(s,s.profiles[0]);const t=s.tasks[0],p=s.profiles[0],preview=previewSnapshot(s,t,7,url);
 s=reduce(s,{type:'confirm',id:t.id,revision:1,account:t.account,platform:'xhs',reviewed:true,preview},env);
 s=reduce(s,{type:'profile_save',profileId:p.id,identity:{nickname:'合成B',stableId:'other_123'},sessionId:'session',attested:true},env);
 assert.equal(s.profiles[0].revision,2);assert.equal(s.tasks[0].confirmation,null);assert.equal(s.tasks[0].status,'draft');
 assert.throws(()=>reduce(s,{type:'confirm',id:t.id,revision:s.tasks[0].revision,account:t.account,platform:'xhs',reviewed:true,preview},env),/预览/);
 assert.equal(s.tasks[0].xhs,undefined);
});
test('canonical preview survives storage key ordering but never changed target media or profile',()=>{
 let s=profile(emptyState());s=add(s,s.profiles[0]);const t=s.tasks[0];const preview=previewSnapshot(s,t,7,url);
 const reordered=Object.fromEntries(Object.entries(preview).reverse());
 s=reduce(s,{type:'confirm',id:t.id,revision:1,account:t.account,platform:'xhs',reviewed:true,preview:reordered},env);
 for(const delta of [{revision:2},{imageDigest:'b'.repeat(64)},{profile:{...preview.profile,revision:99}}])assert.throws(()=>reduce(s,{type:'confirm',id:t.id,revision:1,account:t.account,platform:'xhs',reviewed:true,preview:{...preview,...delta}},env));
 const b={id:t.id,revision:1,account:t.account,tabId:7,url,identity:{nickname:s.profiles[0].nickname,stableId:s.profiles[0].stableId}};
 s=reduce(s,{type:'xhs_bind',...b},env);
 for(const delta of [{tabId:8},{url:url+'?changed=1'},{imageDigest:'b'.repeat(64)}])assert.throws(()=>reduce(s,{type:'xhs_begin',...b,preview,imageDigest:'a'.repeat(64),...delta},env));
 s.profiles[0].revision++;assert.throws(()=>reduce(s,{type:'xhs_begin',...b,preview,imageDigest:'a'.repeat(64)},env),/预览/);
});
test('stable platform identity excludes duplicate UUID profiles and restored aliases',()=>{let s=profile(profile(emptyState()));for(const [i,p] of s.profiles.entries())s=add(s,p,`稿${i}`);s=begin(s,s.tasks[0],s.profiles[0]);assert.throws(()=>begin(s,s.tasks[1],s.profiles[1]),/账号|锁/);const restored=restoreBackup(emptyState(),exportBackup(s));assert.throws(()=>begin(restored,restored.tasks[1],restored.profiles[1]),/账号|锁/);});
test('personal bindings conservatively lock entire platform, not nickname',()=>{let s=profile(profile(emptyState(),null),null);s.profiles[1].nickname='另一昵称';for(const [i,p] of s.profiles.entries())s=add(s,p,`稿${i}`);s=begin(s,s.tasks[0],s.profiles[0]);assert.throws(()=>begin(s,s.tasks[1],s.profiles[1]),/账号|锁/);});
function conflict(status,attempt=false,receipt=false){let s=reduce(emptyState(),{type:'import',tasks:[{platform:'xhs',account:'legacy',title:'冲突稿',body:'不发布'}]},env);Object.assign(s.tasks[0],{id:'same',status,log:[{event:status}]});if(attempt)s.tasks[0].xhs={attempt:{id:status,sideEffectsPossible:true}};if(receipt)s.tasks[0].receipt={url:'https://www.xiaohongshu.com/explore/0123456789abcdef01234567',account:'legacy'};return s;}
test('restore safety conflicts preserve both directions attempts receipts logs and block reconcile',()=>{for(const [a,b] of [['handed_off','submission_unknown'],['submission_unknown','handed_off'],['published_recorded','submission_unknown'],['submission_unknown','published_recorded']]){const local=conflict(a,a==='submission_unknown',a==='published_recorded'),incoming=conflict(b,b==='submission_unknown',b==='published_recorded');const s=restoreBackup(local,exportBackup(incoming));const t=s.tasks[0];assert.equal(t.status,'submission_unknown');assert.ok(t.xhs?.attempt);assert.ok(t.restoreConflict);assert.ok(t.log.some(l=>l.event===a)&&t.log.some(l=>l.event===b));if([a,b].includes('published_recorded'))assert.ok(t.receipt);assert.throws(()=>reduce(s,{type:'reconcile',id:'same',account:'legacy',notPublished:true,statement:'我已在目标账号核查，确认此稿未发布',note:'已在合成平台检查未发布记录'},env));const again=restoreBackup(s,exportBackup(local));assert.ok(again.tasks[0].xhs?.attempt);}});
test('restore conflict matrix preserves distinct attempts and conflicting receipt identities',()=>{
 for(const a of ['draft','ready','handed_off','submission_unknown','published_recorded'])for(const b of ['draft','ready','handed_off','submission_unknown','published_recorded']){
  const local=conflict(a,['handed_off','submission_unknown'].includes(a),a==='published_recorded'),incoming=conflict(b,['handed_off','submission_unknown'].includes(b),b==='published_recorded');
  incoming.tasks[0].log.push({event:'incoming'});if(incoming.tasks[0].xhs)incoming.tasks[0].xhs.attempt.id='remote-attempt';if(incoming.tasks[0].receipt)incoming.tasks[0].receipt.url+='?remote=1';
  const result=restoreBackup(local,exportBackup(incoming)).tasks[0];
  if([a,b].every(x=>['draft','ready'].includes(x)))continue;
  assert.equal(result.status,'submission_unknown');assert.ok(result.restoreConflict);
  for(const record of [local.tasks[0],incoming.tasks[0]])assert.ok(result.restoreConflict.records.some(x=>JSON.stringify(x)===JSON.stringify(record)));
  assert.throws(()=>reduce(restoreBackup(local,exportBackup(incoming)),{type:'receipt',id:'same',account:'legacy',url:'https://www.xiaohongshu.com/explore/0123456789abcdef01234567',attested:true},env));
 }
});
test('paused ordinary XHS begin is blocked atomically while read-only list and edit remain allowed',async()=>{
 let s=profile(emptyState());s=add(s,s.profiles[0]);const t=s.tasks[0],p=s.profiles[0],preview=previewSnapshot(s,t,7,url),b={id:t.id,revision:1,account:t.account,tabId:7,url,identity:{nickname:p.nickname,stableId:p.stableId}};
 s=reduce(s,{type:'confirm',...b,platform:'xhs',reviewed:true,preview},env);s=reduce(s,{type:'xhs_bind',...b},env);s.testPaused=true;
 assert.throws(()=>reduce(s,{type:'xhs_begin',...b,preview,imageDigest:'a'.repeat(64)},env),/测试/);assert.equal(s.tasks[0].xhs.attempt,undefined);
 const edited=reduce(s,{type:'edit',id:t.id,task:{platform:'xhs',account:t.account,accountProfileId:p.id,title:'暂停时改稿',body:'仍可本地编辑'}},env);assert.equal(edited.tasks[0].title,'暂停时改稿');
 const data={queue:s};assert.equal((await createStore({get:async()=>data,set:async()=>{}},env)({type:'list'})).testPaused,true);
});
test('test session pauses all platforms including ordinary handoff and requires explicit review',()=>{let s=reduce(emptyState(),{type:'import',tasks:[{platform:'x',account:'test',body:'测试',testMode:true},{platform:'weibo',account:'123',body:'普通'}].slice(0,1)},env);s=reduce(s,{type:'import',tasks:[{platform:'weibo',account:'123',body:'普通'}]},env);const [t,o]=s.tasks;const confirm=t=>({type:'confirm',id:t.id,account:t.account,platform:t.platform,revision:1,reviewed:true});s=reduce(s,confirm(o),env);assert.throws(()=>reduce(s,{...confirm(o),type:'handoff'},env),/测试/);s=reduce(s,confirm(t),env);s=reduce(s,{...confirm(t),type:'handoff'},env);s=reduce(s,{type:'unknown',id:t.id},env);assert.equal(s.testPaused,true);assert.throws(()=>reduce(s,{...confirm(o),type:'handoff'},env),/测试/);assert.throws(()=>reduce(s,{type:'test_resume'},env));s=reduce(s,{type:'test_resume',reviewed:true},env);assert.equal(s.tasks[0].status,'submission_unknown');assert.equal(reduce(s,{...confirm(o),type:'handoff'},env).tasks[1].status,'handed_off');});
test('serialized store cannot grant duplicate stable account attempts across panels',async()=>{let s=profile(profile(emptyState()));for(const [i,p] of s.profiles.entries())s=add(s,p,`并发${i}`);for(const t of s.tasks){const p=s.profiles.find(p=>p.id===t.account);s=reduce(s,{type:'confirm',id:t.id,revision:1,account:t.account,platform:'xhs',reviewed:true,preview:previewSnapshot(s,t,7,url)},env);s=reduce(s,{type:'xhs_bind',id:t.id,revision:1,account:t.account,tabId:7,url,identity:{nickname:p.nickname,stableId:p.stableId}},env);}let data={queue:s};const store=createStore({get:async()=>structuredClone(data),set:async x=>{data=structuredClone(x);}},env);const results=await Promise.allSettled(s.tasks.map(t=>store({type:'xhs_begin',id:t.id,revision:1,account:t.account,tabId:7,url,identity:t.xhs.identity,preview:t.confirmation.preview,imageDigest:'a'.repeat(64)})));assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(data.queue.tasks.filter(t=>t.xhs?.attempt).length,1);});
