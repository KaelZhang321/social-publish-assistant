// Local abandonment is not a statement about platform publication.
export const HISTORY_TEST_RECORDS=Object.freeze({
 'ea51f41a-6610-4c40-9a38-fd603bc74db7':'真机适配测试稿2',
 'cf07161b-1e96-4c90-bb09-033b5db5f163':'真机适配测试稿',
 'aa4259a3-9e98-4d91-b202-8c98f991fb06':'单插件集成流程测试',
 '388b8960-3c87-4b2c-98f4-df4fb1f0f0c1':'真机适配测试稿3',
});
export const HISTORY_ACTIONS=['xhs.history.prepare','xhs.history.retire'];
const fail=m=>{throw Error(m);};
export function retirementSnapshot(state){
 const records=[...state.tasks,...state.archives].filter(t=>Object.hasOwn(HISTORY_TEST_RECORDS,t.id));
 if(records.length!==4||records.some(t=>t.platform!=='xhs'||t.title!==HISTORY_TEST_RECORDS[t.id]||t.restoreConflict||t.receipt||!['handed_off','submission_unknown'].includes(t.status)))fail('仅允许四项具名历史测试任务；存在缺失、改稿、回执或冲突');
 return {version:1,state:structuredClone(state)};
}
export function validateRetirementAuthorization(a){
 if(!a||Object.keys(a).some(k=>!['intent','scope','userInstruction'].includes(k))||a.intent!=='retire_test_history'||a.scope!=='four_named_xhs_tests'||typeof a.userInstruction!=='string'||!a.userInstruction.trim()||a.userInstruction.length>1000)fail('需要明确放弃四项本地测试会话授权；不是远端未发布声明');
 return structuredClone(a);
}
export function retireHistory(s,cmd,now,equal){
 if(Object.keys(cmd).some(k=>!['type','snapshot','authorization','backup'].includes(k)))fail('清理参数字段无效');
 const authorization=validateRetirementAuthorization(cmd.authorization);
 if(!equal(cmd.snapshot,retirementSnapshot(s)))fail('清理快照已变化；必须重新完整备份');
 const b=cmd.backup;
 if(!b||b.verified!==true||typeof b.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(b.id)||!/^[a-f0-9]{64}$/.test(b.digest||''))fail('缺少已验证私有备份');
 s.retirements??=[];
 for(const t of [...s.tasks,...s.archives].filter(t=>Object.hasOwn(HISTORY_TEST_RECORDS,t.id))){
  s.retirements.push({taskId:t.id,at:now,kind:'user-requested-abandonment',remoteStatus:'remote_status_unknown',authorization,backup:structuredClone(b),record:structuredClone(t)});
 }
 s.tasks=s.tasks.filter(t=>!Object.hasOwn(HISTORY_TEST_RECORDS,t.id));
 s.archives=s.archives.filter(t=>!Object.hasOwn(HISTORY_TEST_RECORDS,t.id));
 // This narrowly scoped abandonment acknowledges these four old sessions only.
 // Do not release a pause held by another unreviewed test session.
 if(!s.tasks.some(t=>t.testMode&&!t.testReviewed))s.testPaused=false;
 return s;
}
