import {validateBinding} from './xhs-contract.js';
export const EDITORS = Object.freeze({x:'https://x.com/compose/post',weibo:'https://weibo.com/',xhs:'https://creator.xiaohongshu.com/publish/publish',wechat:'https://mp.weixin.qq.com/',substack:'https://substack.com/home'});
export const MAX_TASKS=100, MAX_FILE_BYTES=512000;
const states=['draft','ready','handed_off','submission_unknown','published_recorded'];
const active=t=>['handed_off','submission_unknown'].includes(t.status);
const fail=message=>{throw new Error(message);};
// A preview is an immutable authorization, not a request to use the newest profile.
export function previewSnapshot(s,t,tabId,url){
 const p=s.profiles.find(p=>p.id===t?.accountProfileId);if(!p)fail('账号配置不存在');
 return {taskId:t.id,revision:t.revision,platform:t.platform,account:t.account,title:t.title,body:t.body,imageDigest:t.media?.digest??null,tabId,url,profile:structuredClone(p)};
}
export function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
export const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function verifyPreview(s,t,preview){if(!preview||!equal(preview,previewSnapshot(s,t,preview.tabId,preview.url)))fail('预览账号、目标、稿件或图片已变化，请重新检查并预览');}
export function assertWriteAllowed(s,t){
 assertUnique(s,t);
 if(s.testPaused||s.tasks.some(x=>x.id!==t.id&&x.testMode&&!x.testReviewed&&x.status!=='published_recorded'))fail('测试会话活跃或已暂停，请人工查看结果后明确解除暂停');
 if(t.testMode&&!t.testReviewed&&s.tasks.some(x=>x.id!==t.id&&active(x)))fail('测试前需先处理其他交接中或未知任务');
 if(t.restoreConflict)fail('恢复冲突尚未解决，禁止写入');
}
function identities(s,t){
 const variants=[t,...(t.restoreConflict?.records??[])];
 return variants.map(x=>{const p=s.profiles.find(p=>p.id===x.accountProfileId);const stable=x.xhs?.identity?.stableId??x.platformAccountId??p?.stableId??(!x.accountProfileId&&x.platform!=='xhs'?x.account:null);return {platform:x.platform,stable,account:x.account};});
}
function locked(s,t){return [...s.tasks,...s.archives].some(other=>other.id!==t.id&&(active(other)||other.restoreConflict)&&identities(s,t).some(a=>identities(s,other).some(b=>a.platform===b.platform&&(a.account===b.account||!a.stable||!b.stable||a.stable===b.stable))));}
function text(v,name,max,empty=false){if(typeof v!=='string'||(!empty&&!v.trim())||v.length>max)fail(`${name} 无效或过长`);return v.trim();}
export function normalize(input){
 if(!input||typeof input!=='object'||Array.isArray(input))fail('任务必须是对象');
 const platform=text(input.platform,'平台',20);if(!Object.hasOwn(EDITORS,platform))fail('不支持的平台');
 const account=text(input.account,'账号',80).toLowerCase();
 if(!/^[a-z0-9_-]{1,80}$/.test(account))fail('账号使用平台 handle / ID / Substack 子域名（不含 @）');
 if(platform==='x'&&!/^[a-z0-9_]{1,15}$/.test(account))fail('X handle 无效');
 if(platform==='weibo'&&!/^\d+$/.test(account))fail('微博账号填数字 UID');
 if(platform==='substack'&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(account))fail('Substack 填 publication 子域名');
 return {platform,account,title:text(input.title??'','标题',200,true),body:text(input.body,'正文',20000)};
}
const signature=t=>{const n=normalize(t);return JSON.stringify([n.platform,n.account,n.title,n.body]);};
const duplicate=(s,t)=>[...s.tasks,...s.archives].some(other=>other.id!==t.id&&signature(other)===signature(t));
const assertUnique=(s,t)=>{if(duplicate(s,t))fail('稿件与现有任务或归档重复');};
export function preflight(t){
 const issues=[]; const n=[...t.body].length;
 if(t.platform==='x'&&[...t.body].reduce((s,c)=>s+(c.codePointAt(0)>127?2:1),0)>280)issues.push('X 保守加权计数超过 280；不支持长帖，链接不做缩短估算');
 if(t.platform==='xhs'&&(t.title.length>20||t.body.length>1000))issues.push('小红书标题超过 20 字或正文超过 1000 字');
 if(['xhs','wechat','substack'].includes(t.platform)&&!t.title)issues.push('该平台需要标题');
 if(t.platform==='weibo'&&n>2000)issues.push('微博本地上限 2000 字');
 return issues;
}
export function validateReceipt(t,raw,account){
 if(account!==t.account)fail('回执账号必须与任务账号完全一致');
 let u;try{u=new URL(raw);}catch{fail('回执 URL 无效');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)fail('回执仅允许标准 HTTPS URL，无凭据、端口或片段');
 const host=u.hostname,p=u.pathname;
 let ok=false;
 if(t.platform==='x')ok=host==='x.com'&&new RegExp(`^/${t.account}/status/[0-9]+/?$`,'i').test(p)&&!u.search;
 if(t.platform==='weibo')ok=host==='weibo.com'&&new RegExp(`^/${t.account}/[A-Za-z0-9]+/?$`).test(p)&&!u.search;
 if(t.platform==='xhs')ok=host==='www.xiaohongshu.com'&&/^\/explore\/[a-f0-9]{24}\/?$/.test(p)&&[...u.searchParams.keys()].every(k=>['xsec_token','xsec_source'].includes(k));
 if(t.platform==='wechat')ok=host==='mp.weixin.qq.com'&&/^\/s\/[A-Za-z0-9_-]+$/.test(p)&&!u.search;
 if(t.platform==='substack')ok=host===`${t.account}.substack.com`&&/^\/p\/[a-zA-Z0-9_-]+\/?$/.test(p)&&!u.search;
 if(!ok)fail('回执 hostname / path / 账号不匹配（不接受短链、重定向或自定义域名）');
 return u.href;
}
export function emptyState(){return {version:3,tasks:[],profiles:[],archives:[],testPaused:false};}
export function migrateState(raw){
 const s=structuredClone(raw);if(!s||![1,3].includes(s.version)||!Array.isArray(s.tasks)||s.tasks.length>MAX_TASKS)fail('本地数据格式无效');
 if(s.version===1){s.version=3;s.profiles=[];s.archives=[];s.testPaused=false;}
 if(!Array.isArray(s.profiles)||!Array.isArray(s.archives)||s.archives.length>500)fail('本地数据格式无效');
 for(const t of [...s.tasks,...s.archives]){normalize(t);if(typeof t.id!=='string'||!Number.isInteger(t.revision)||t.revision<1||!states.includes(t.status)||!Array.isArray(t.log))fail('任务记录无效');if(t.receipt&&['draft','ready'].includes(t.status))fail('回执不能恢复成草稿');if(t.xhs?.attempt&&['draft','ready'].includes(t.status))fail('存在执行记录不能恢复成草稿');}
 if(new Set([...s.tasks,...s.archives].map(t=>t.id)).size!==s.tasks.length+s.archives.length)fail('任务 ID 重复');
 for(const p of s.profiles)if(typeof p.id!=='string'||p.platform!=='xhs'||typeof p.nickname!=='string'||!['user_attested_personal_binding','visible_platform_stable_id'].includes(p.evidence))fail('账号配置无效');
 return s;
}
export function exportBackup(state){return {format:'social-publish-backup',version:1,state:structuredClone(state)};}
export function restoreBackup(current,backup){
 if(backup?.format!=='social-publish-backup'||backup.version!==1||backup.state?.version!==3)fail('备份格式或版本不支持');
 const incoming=migrateState(backup.state),s=migrateState(current);
 // Preserve both safety histories. An ambiguous same-ID merge is quarantined, never made sendable.
 for(const t of [...incoming.tasks,...incoming.archives]){
  const existing=[...s.tasks,...s.archives].find(x=>x.id===t.id);
  if(!existing){assertUnique(s,t);s.tasks.push(t);continue;}
  if(equal(existing,t))continue;
  if([existing,t].every(x=>['draft','ready'].includes(x.status)&&!x.receipt&&!x.xhs?.attempt&&!x.restoreConflict))continue;
  const records=[existing,t].flatMap(x=>x.restoreConflict?.records??[x]).map(x=>{const r=structuredClone(x);delete r.restoreConflict;return r;});
  const unique=[...new Map(records.map(x=>[JSON.stringify(x),x])).values()];
  const receiptRecord=unique.find(x=>x.receipt),attemptRecord=unique.find(x=>x.xhs?.attempt);
  const merged={...existing,status:'submission_unknown',confirmation:null,restoreConflict:{records:unique},log:[...new Map(unique.flatMap(x=>x.log).map(x=>[JSON.stringify(x),x])).values()]};
  if(receiptRecord)merged.receipt=structuredClone(receiptRecord.receipt);
  if(attemptRecord)merged.xhs={...merged.xhs,...structuredClone(attemptRecord.xhs)};
  s.tasks=s.tasks.filter(x=>x.id!==t.id);s.archives=s.archives.filter(x=>x.id!==t.id);delete merged.archivedAt;s.tasks.push(merged);
 }
 for(const t of incoming.archives){const restored=s.tasks.find(x=>x.id===t.id);if(restored&&restored.status==='published_recorded'){s.tasks=s.tasks.filter(x=>x.id!==t.id);s.archives.push(restored);}}
 for(const p of incoming.profiles)if(!s.profiles.some(x=>x.id===p.id))s.profiles.push({...p,sessionId:null});
 s.testPaused=s.testPaused||incoming.testPaused;
 for(const t of s.tasks)if(['draft','ready'].includes(t.status))assertUnique(s,t);
 return migrateState(s);
}
function validateMediaBaseline(t,b){
 const x=t.xhs;
 if(!b||typeof b!=='object'||Array.isArray(b)||b.v!==1)fail('上传媒体基线无效');
 if(b.url!==x.url||!b.identity||b.identity.nickname!==x.identity.nickname||(b.identity.stableId??null)!==(x.identity.stableId??null))fail('上传媒体基线目标不符');
 const f=b.file;
 if(!f||typeof f.name!=='string'||!f.name||f.name.length>255||!['image/png','image/jpeg'].includes(f.type)||!Number.isInteger(f.size)||f.size<1||f.size>5*1024*1024||!Number.isFinite(f.lastModified))fail('上传媒体基线文件信息无效');
 if(!Number.isInteger(b.width)||!Number.isInteger(b.height)||b.width<1||b.height<1||b.width>20000||b.height>20000)fail('上传媒体基线尺寸无效');
 if(b.mode==='pixel'){if(typeof b.fingerprint!=='string'||!/^[a-f0-9]{16}$/.test(b.fingerprint))fail('上传媒体基线指纹无效');}
 else if(b.mode==='structural'){if(typeof b.src!=='string'||!b.src||b.src.length>4096)fail('上传媒体基线来源无效');}
 else fail('上传媒体基线模式无效');
}
export function diagnostic(s){return {version:'0.3.0',schema:s.version,tasks:s.tasks.length,archived:s.archives.length,stages:s.tasks.map(t=>({status:t.status,stage:t.xhs?.attempt?.stage??'not_started',code:t.lastError?.code??null})),adapter:'experimental_fixture_only'};}
export function reduce(state,cmd,env={id:()=>crypto.randomUUID(),now:()=>new Date().toISOString()}){
 if(!cmd||typeof cmd!=='object')fail('命令无效');
 const s=migrateState(state);
 const now=env.now();
 if(cmd.type==='restore')return restoreBackup(s,cmd.backup);
 if(cmd.type==='profile_save'){
  const i=cmd.identity;if(cmd.attested!==true||!i||typeof i.nickname!=='string'||!i.nickname.trim()||i.nickname.length>80||typeof cmd.sessionId!=='string')fail('请本人明确确认当前账号');
  if(cmd.strict===true&&!i.stableId)fail('严格模式需要页面可见稳定 ID，不会自动降级');
  const existing=cmd.profileId?s.profiles.find(p=>p.id===cmd.profileId):null;if(cmd.profileId&&!existing)fail('账号配置不存在');
  const profile={id:existing?.id??env.id(),revision:(existing?.revision??0)+1,platform:'xhs',alias:typeof cmd.alias==='string'?cmd.alias.slice(0,80):i.nickname,nickname:i.nickname,stableId:i.stableId??null,evidence:i.stableId?'visible_platform_stable_id':'user_attested_personal_binding',confirmedAt:now,lastCheckedAt:now,sessionId:cmd.sessionId};
  if(existing)Object.assign(existing,profile);else s.profiles.push(profile);
  for(const t of s.tasks)if(t.accountProfileId===profile.id&&['draft','ready'].includes(t.status)&&!t.xhs?.attempt){t.platformAccountId=profile.stableId;t.revision++;t.confirmation=null;delete t.xhs;t.status='draft';t.log.push({at:now,event:'profile_changed_confirmation_invalidated'});}
  return s;
 }
 if(cmd.type==='test_resume'){if(!s.testPaused||cmd.reviewed!==true||s.tasks.some(t=>t.testMode&&!t.testReviewed&&['draft','ready'].includes(t.status)))fail('请先查看当前测试结果并明确确认人工处理；未知锁不会解除');for(const t of s.tasks)if(t.testMode)t.testReviewed=true;s.testPaused=false;return s;}
 if(cmd.type==='archive'){
  const t=s.tasks.find(t=>t.id===cmd.id);if(!t||t.status!=='published_recorded')fail('仅有完成记录的任务可归档；未知任务须先对账');if(s.archives.length>=500)fail('归档容量已满，请导出备份');s.archives.push({...t,archivedAt:now});s.tasks=s.tasks.filter(x=>x.id!==t.id);return s;
 }
 if(cmd.type==='import'){
  if(!Array.isArray(cmd.tasks)||!cmd.tasks.length||cmd.tasks.length>MAX_TASKS)fail('每次导入 1–100 个任务');
  const candidates=cmd.tasks.map((raw)=>{const t=normalize(raw);if(raw.accountProfileId){if(!s.profiles.some(p=>p.id===raw.accountProfileId&&p.id===t.account&&p.platform===t.platform))fail('账号配置不符');t.accountProfileId=raw.accountProfileId;t.platformAccountId=s.profiles.find(p=>p.id===raw.accountProfileId).stableId;}if(raw.testMode===true)t.testMode=true;return t;});
  if(candidates.some(t=>t.testMode)&&(s.testPaused||candidates.length!==1||s.tasks.some(t=>t.testMode&&!t.testReviewed&&t.status!=='published_recorded')))fail('测试模式仅允许单平台单任务；完成后暂停');
  for(const t of candidates){if(duplicate(s,t))continue;if(s.tasks.length>=MAX_TASKS)fail('队列最多 100 个任务');s.tasks.push({...t,id:env.id(),revision:1,status:'draft',confirmation:null,receipt:null,log:[{at:now,event:'created'}]});}
  return s;
 }
 const t=s.tasks.find(t=>t.id===cmd.id);if(!t)fail('任务不存在');
 const log=event=>{if(t.log.length>=500)fail('日志已达上限，请保留当前队列并停止操作');t.log.push({at:now,event});};
 switch(cmd.type){
 case 'media':
  if(!['draft','ready'].includes(t.status)||t.xhs?.attempt||t.revision!==cmd.revision||!/^[a-f0-9]{64}$/.test(cmd.digest))fail('图片版本状态无效');
  if(t.media?.digest!==cmd.digest){t.media={digest:cmd.digest,width:cmd.width,height:cmd.height,type:cmd.mime};t.revision++;t.confirmation=null;delete t.xhs;t.status='draft';log('media_changed_confirmation_invalidated');}break;
 case 'xhs_stage':
  if(!t.xhs?.attempt||t.xhs.attempt.result!=='unknown'||t.revision!==cmd.revision||!['writing_text','readback'].includes(cmd.stage))fail('执行阶段无效');
  if(cmd.baseline!==undefined){
   if(cmd.stage!=='writing_text')fail('仅文案阶段可持久化上传媒体基线');
   if(t.xhs.attempt.mediaBaseline)fail('上传媒体基线已持久化，禁止覆盖');
   validateMediaBaseline(t,cmd.baseline);t.xhs.attempt.mediaBaseline=structuredClone(cmd.baseline);
  }
  t.xhs.attempt.stage=cmd.stage;break;
 case 'xhs_bind':
  validateBinding(t,cmd);
  if(t.xhs?.attempt)fail('已有填表尝试，禁止重新绑定或重试，请先对账');
  t.xhs={tabId:cmd.tabId,url:cmd.url,revision:t.revision,identity:{nickname:cmd.identity.nickname,stableId:cmd.identity.stableId},bindingMode:cmd.bindingMode??'strict_stable_id',identityEvidence:cmd.identityEvidence??'visible_platform_stable_id',personalAttested:cmd.personalAttested===true,localAccountId:cmd.localAccountId??null};log(cmd.bindingMode==='personal_manual'?'xhs_user_attested_personal_binding_not_platform_id':'xhs_visible_identity_bound');break;
 case 'xhs_begin':
  assertWriteAllowed(s,t);
  validateBinding(t,cmd);
  if(!t.xhs||t.xhs.tabId!==cmd.tabId||t.xhs.url!==cmd.url||t.xhs.revision!==t.revision||JSON.stringify(t.xhs.identity)!==JSON.stringify(cmd.identity)||(cmd.bindingMode??'strict_stable_id')!==t.xhs.bindingMode||(t.xhs.bindingMode==='personal_manual'&&(cmd.personalAttested!==t.xhs.personalAttested||cmd.identityEvidence!==t.xhs.identityEvidence||cmd.localAccountId!==t.xhs.localAccountId))||t.xhs.attempt)fail('绑定不符或已有尝试；禁止重试');
  if(locked(s,t))fail('该账号已有交接中/未知任务锁');
  if(t.accountProfileId){verifyPreview(s,t,cmd.preview);if(!equal(cmd.preview,t.confirmation?.preview)||cmd.preview.tabId!==cmd.tabId||cmd.preview.url!==cmd.url||cmd.preview.imageDigest!==cmd.imageDigest)fail('预览授权不符，请重新预览');}
  if(!/^[a-f0-9]{64}$/.test(cmd.imageDigest))fail('缺少图片摘要');
  t.xhs.attempt={id:env.id(),revision:t.revision,imageDigest:cmd.imageDigest,result:'unknown',stage:'uploading',sideEffectsPossible:true,startedAt:now};t.status='handed_off';log('xhs_fill_attempt_durable_no_submit');break;
 case 'xhs_result':
  if(!t.xhs?.attempt||t.xhs.revision!==cmd.revision||t.xhs.attempt.result!=='unknown'||t.status!=='handed_off')fail('填表结果状态无效');
  if(cmd.success!==true&&cmd.definitelyNotWritten===true){t.xhs.lastSafeFailure={at:now,stage:'prewrite',executionId:t.xhs.attempt.id};delete t.xhs.attempt;t.status='ready';log('xhs_definitely_no_side_effect_recheck_allowed');break;}
  t.xhs.attempt.result=cmd.success===true?'form_readback':'unknown';t.xhs.attempt.stage=cmd.success===true?'form_readback':'result_unknown';t.executionStatus=cmd.success===true?'filled':'unknown';if(t.testMode)s.testPaused=true;
  if(cmd.success===true)t.xhs.formObservation=cmd.observation;
  else t.status='submission_unknown';
  log(cmd.success===true?'xhs_full_form_readback_not_submitted':'xhs_fill_unknown_do_not_retry');break;
 case 'xhs_observation':
  if(t.platform!=='xhs'||!t.xhs||t.revision!==cmd.revision||!['handed_off','submission_unknown','published_recorded'].includes(t.status))fail('不可记录观察');
  t.xhs.platformObservation=cmd.observation;log('xhs_platform_dom_observation_separate_from_user_receipt');break;
 case 'edit':{
  if(active(t)||t.status==='published_recorded')fail('交接中、未知状态或已记录任务不可改稿');
  const next=normalize(cmd.task);assertUnique(s,{...next,id:t.id});if(signature(t)!==signature(next)){Object.assign(t,next);if(cmd.task.accountProfileId){const p=s.profiles.find(p=>p.id===cmd.task.accountProfileId&&p.id===next.account);if(!p)fail('账号配置不符');t.accountProfileId=p.id;t.platformAccountId=p.stableId;}else {delete t.accountProfileId;delete t.platformAccountId;}t.revision++;t.confirmation=null;delete t.xhs;t.status='draft';log('edited_confirmation_invalidated');}break;
 }
 case 'confirm':
  assertUnique(s,t);
  if(!['draft','ready'].includes(t.status))fail('该状态不可确认');
  if(cmd.account!==t.account||cmd.platform!==t.platform||cmd.revision!==t.revision||cmd.reviewed!==true)fail('请确认平台、账号和当前稿件版本');
  if(preflight(t).length)fail(preflight(t).join('；'));
  if(cmd.preview)verifyPreview(s,t,cmd.preview);
  t.confirmation={platform:t.platform,account:t.account,revision:t.revision,...(cmd.preview?{preview:structuredClone(cmd.preview)}:{})};t.status='ready';log('revision_confirmed');break;
 case 'handoff':
  assertWriteAllowed(s,t);
  if(cmd.platform!==t.platform||cmd.account!==t.account||cmd.revision!==t.revision)fail('交接版本或账号已变化，请刷新后重试');
  if(t.status!=='ready'||t.confirmation?.revision!==t.revision||t.confirmation?.account!==t.account||t.confirmation?.platform!==t.platform)fail('当前稿件尚未确认，或状态不允许再次交接');
  if(locked(s,t))fail('该平台账号已有交接中/未知任务锁，请先对账');
  t.status='handed_off';log('manual_handoff');break;
 case 'unknown':
  if(t.status!=='handed_off')fail('仅交接中的任务可标记未知');t.status='submission_unknown';if(t.testMode)s.testPaused=true;log('submission_unknown');break;
 case 'reconcile':
  if(!active(t))fail('仅交接中/未知任务可对账');
  if(t.restoreConflict)fail('恢复冲突需保留两侧证据，不能解除锁');
  if(t.xhs?.attempt)fail('可能已写入编辑器，不能用未发布声明解除上传保护；请只读对账并保留记录');
  if(cmd.notPublished!==true||cmd.account!==t.account||cmd.statement!=='我已在目标账号核查，确认此稿未发布')fail('需具体确认未发布且账号一致');
  {const note=text(cmd.note,'对账依据（至少 10 字）',500);if(note.length<10)fail('请提供至少 10 字的核查依据');log(`reconciled_not_published: ${note}`);}
  t.status='draft';t.confirmation=null;delete t.xhs;break;
 case 'receipt':
  if(t.restoreConflict)fail('恢复冲突不能覆盖既有回执或执行证据');
  if(!active(t))fail('先人工交接后才能记录回执');
  if(cmd.attested!==true)fail('必须人工核对远端正文和发布账号');
  t.receipt={url:validateReceipt(t,cmd.url,cmd.account),account:cmd.account,recordedAt:now,verification:'user_recorded_not_remotely_verified'};
  t.status='published_recorded';if(t.testMode)s.testPaused=true;log('user_recorded_not_remotely_verified');break;
 default:fail('不支持的命令');
 }
 if(!states.includes(t.status))fail('状态无效');return s;
}
export function createStore(storage,env){
 let tail=Promise.resolve();
 return command=>{
  const run=tail.then(async()=>{const saved=await storage.get('queue');const current=migrateState(saved.queue??emptyState());if(saved.queue?.version===1)await storage.set({queue:current,migrationBackupV1:saved.queue});if(command.type==='list')return current;const next=reduce(current,command,env);await storage.set({queue:next});return next;});
  tail=run.catch(()=>{});return run;
 };
}
