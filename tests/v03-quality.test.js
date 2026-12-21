import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,reduce,exportBackup,restoreBackup} from '../extension/core.js';
let seq=0;
const env={id:()=>`quality-${++seq}`,now:()=> 'synthetic-time'};
const first={platform:'x',account:'synthetic',title:'Synthetic title',body:'already published synthetic'};
function archived(){
 let s=reduce(emptyState(),{type:'import',tasks:[first,{...first,body:'fresh synthetic'}]},env);
 const id=s.tasks[0].id;
 for(const type of ['confirm','handoff'])s=reduce(s,{type,id,platform:'x',account:first.account,revision:1,reviewed:true},env);
 s=reduce(s,{type:'receipt',id,account:first.account,url:'https://x.com/synthetic/status/123',attested:true},env);
 return reduce(s,{type:'archive',id},env);
}
test('Q02 edit cannot resurrect archived publication; rejection is atomic and stale handoff is impossible',()=>{
 let s=archived(),t=s.tasks[0];
 s=reduce(s,{type:'confirm',id:t.id,platform:t.platform,account:t.account,revision:1,reviewed:true},env);
 const before=structuredClone(s);
 assert.throws(()=>reduce(s,{type:'edit',id:t.id,task:first},env),/重复/);
 assert.deepEqual(s,before);
 assert.throws(()=>reduce(s,{type:'confirm',id:t.id,platform:t.platform,account:t.account,revision:2,reviewed:true},env));
 assert.throws(()=>reduce(s,{type:'handoff',id:t.id,platform:t.platform,account:t.account,revision:2},env));
 assert.equal(s.archives[0].status,'published_recorded');
});
test('Q02 import and restore share active/archive duplicate boundary without losing archives',()=>{
 const s=archived(),before=structuredClone(s);
 assert.deepEqual(reduce(s,{type:'import',tasks:[first]},env),s);
 const incoming=reduce(emptyState(),{type:'import',tasks:[first]},env);
 assert.throws(()=>restoreBackup(s,exportBackup(incoming)),/重复/);
 assert.deepEqual(s,before);
 assert.deepEqual(restoreBackup(s,exportBackup(s)),s);
});
test('Q02 own signature is exempt, valid edits work, published tasks remain immutable',()=>{
 let s=archived(),t=s.tasks[0];
 assert.deepEqual(reduce(s,{type:'edit',id:t.id,task:t},env),s);
 s=reduce(s,{type:'edit',id:t.id,task:{...t,body:'new unique body'}},env);
 assert.equal(s.tasks[0].revision,2);assert.equal(s.tasks[0].body,'new unique body');
 const archive=s.archives[0];s.tasks.push({...archive,id:'published-active'});
 assert.throws(()=>reduce(s,{type:'edit',id:'published-active',task:first},env),/不可改稿/);
});
test('Q02 preexisting cross-ID duplicate cannot confirm or handoff, including restored collisions',()=>{
 const s=archived(),t=s.tasks[0];Object.assign(t,first);
 assert.throws(()=>reduce(s,{type:'confirm',id:t.id,platform:t.platform,account:t.account,revision:1,reviewed:true},env),/重复/);
 Object.assign(t,{status:'ready',confirmation:{platform:t.platform,account:t.account,revision:1}});
 assert.throws(()=>reduce(s,{type:'handoff',id:t.id,platform:t.platform,account:t.account,revision:1},env),/重复/);
 const incoming=structuredClone(s);incoming.tasks[0].id='restored-new-id';
 assert.throws(()=>restoreBackup(s,exportBackup(incoming)),/重复/);
});
