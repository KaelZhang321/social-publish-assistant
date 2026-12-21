export const EDITORS = Object.freeze({x:'https://x.com/compose/post',weibo:'https://weibo.com/',xhs:'https://creator.xiaohongshu.com/publish/publish',wechat:'https://mp.weixin.qq.com/',substack:'https://substack.com/home'});
export const MAX_TASKS=100, MAX_FILE_BYTES=512000;
const states=['draft','ready','handed_off','submission_unknown','published_recorded'];
const active=t=>['handed_off','submission_unknown'].includes(t.status);
const fail=message=>{throw new Error(message);};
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
const signature=t=>JSON.stringify([t.platform,t.account,t.title,t.body]);
export function preflight(t){
 const issues=[]; const n=[...t.body].length;
 if(t.platform==='x'&&[...t.body].reduce((s,c)=>s+(c.codePointAt(0)>127?2:1),0)>280)issues.push('X 保守加权计数超过 280；不支持长帖，链接不做缩短估算');
 if(t.platform==='xhs'&&([...t.title].length>20||n>1000))issues.push('小红书标题超过 20 字或正文超过 1000 字');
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
export function emptyState(){return {version:1,tasks:[]};}
export function reduce(state,cmd,env={id:()=>crypto.randomUUID(),now:()=>new Date().toISOString()}){
 if(!cmd||typeof cmd!=='object')fail('命令无效');
 const s=structuredClone(state);if(s.version!==1||!Array.isArray(s.tasks)||s.tasks.length>MAX_TASKS)fail('本地数据格式无效');
 const now=env.now();
 if(cmd.type==='import'){
  if(!Array.isArray(cmd.tasks)||!cmd.tasks.length||cmd.tasks.length>MAX_TASKS)fail('每次导入 1–100 个任务');
  const candidates=cmd.tasks.map(normalize);
  for(const t of candidates){if(s.tasks.some(old=>signature(old)===signature(t)))continue;if(s.tasks.length>=MAX_TASKS)fail('队列最多 100 个任务');s.tasks.push({...t,id:env.id(),revision:1,status:'draft',confirmation:null,receipt:null,log:[{at:now,event:'created'}]});}
  return s;
 }
 const t=s.tasks.find(t=>t.id===cmd.id);if(!t)fail('任务不存在');
 const log=event=>{if(t.log.length>=500)fail('日志已达上限，请保留当前队列并停止操作');t.log.push({at:now,event});};
 switch(cmd.type){
 case 'edit':{
  if(active(t)||t.status==='published_recorded')fail('交接中、未知状态或已记录任务不可改稿');
  const next=normalize(cmd.task);if(s.tasks.some(other=>other.id!==t.id&&signature(other)===signature(next)))fail('改稿与现有任务重复');if(signature(t)!==signature(next)){Object.assign(t,next);t.revision++;t.confirmation=null;t.status='draft';log('edited_confirmation_invalidated');}break;
 }
 case 'confirm':
  if(!['draft','ready'].includes(t.status))fail('该状态不可确认');
  if(cmd.account!==t.account||cmd.platform!==t.platform||cmd.revision!==t.revision||cmd.reviewed!==true)fail('请确认平台、账号和当前稿件版本');
  if(preflight(t).length)fail(preflight(t).join('；'));
  t.confirmation={platform:t.platform,account:t.account,revision:t.revision};t.status='ready';log('revision_confirmed');break;
 case 'handoff':
  if(cmd.platform!==t.platform||cmd.account!==t.account||cmd.revision!==t.revision)fail('交接版本或账号已变化，请刷新后重试');
  if(t.status!=='ready'||t.confirmation?.revision!==t.revision||t.confirmation?.account!==t.account||t.confirmation?.platform!==t.platform)fail('当前稿件尚未确认，或状态不允许再次交接');
  if(s.tasks.some(other=>other.id!==t.id&&other.platform===t.platform&&other.account===t.account&&active(other)))fail('该平台账号已有交接中/未知任务，请先对账');
  t.status='handed_off';log('manual_handoff');break;
 case 'unknown':
  if(t.status!=='handed_off')fail('仅交接中的任务可标记未知');t.status='submission_unknown';log('submission_unknown');break;
 case 'reconcile':
  if(!active(t))fail('仅交接中/未知任务可对账');
  if(cmd.notPublished!==true||cmd.account!==t.account||cmd.statement!=='我已在目标账号核查，确认此稿未发布')fail('需具体确认未发布且账号一致');
  {const note=text(cmd.note,'对账依据（至少 10 字）',500);if(note.length<10)fail('请提供至少 10 字的核查依据');log(`reconciled_not_published: ${note}`);}
  t.status='draft';t.confirmation=null;break;
 case 'receipt':
  if(!active(t))fail('先人工交接后才能记录回执');
  if(cmd.attested!==true)fail('必须人工核对远端正文和发布账号');
  t.receipt={url:validateReceipt(t,cmd.url,cmd.account),account:cmd.account,recordedAt:now,verification:'user_recorded_not_remotely_verified'};
  t.status='published_recorded';log('user_recorded_not_remotely_verified');break;
 default:fail('不支持的命令');
 }
 if(!states.includes(t.status))fail('状态无效');return s;
}
export function createStore(storage,env){
 let tail=Promise.resolve();
 return command=>{
  const run=tail.then(async()=>{const saved=await storage.get('queue');const current=saved.queue??emptyState();if(command.type==='list')return current;const next=reduce(current,command,env);await storage.set({queue:next});return next;});
  tail=run.catch(()=>{});return run;
 };
}
