import {EDITORS,MAX_FILE_BYTES,preflight} from './core.js';
const $=id=>document.getElementById(id);
let state={tasks:[]},editing=null;
const names={draft:'草稿',ready:'已确认',handed_off:'人工交接中',submission_unknown:'提交状态未知',published_recorded:'用户记录已发布（未远端核验）'};
function message(value){$('message').textContent=value;}
async function send(command){const result=await chrome.runtime.sendMessage(command);if(!result?.ok)throw new Error(result?.error??'后台无响应');state=result.state;render();return state;}
function safe(fn){return async()=>{try{await fn();}catch(e){message(e.message);}};}
function el(tag,text,parent){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(parent)parent.append(node);return node;}
function button(parent,label,action){const b=el('button',label,parent);b.type='button';b.addEventListener('click',safe(action));return b;}
function reset(){editing=null;$('task-form').reset();$('save').textContent='保存为草稿';}
function render(){
 $('tasks').replaceChildren();
 for(const t of state.tasks){
  const card=el('article',undefined,$('tasks'));card.dataset.id=t.id;
  el('h2',`${t.platform} · ${t.account} · v${t.revision}`,card);el('strong',names[t.status],card);
  el('h3',t.title||'（无标题）',card);el('pre',t.body,card);
  const issues=preflight(t);el('p',issues.length?`预检：${issues.join('；')}`:'本地预检通过；不等同平台审核或账号校验。',card);
  button(card,'复制正文',async()=>{await navigator.clipboard.writeText(t.body);message('已复制正文，请人工粘贴。未提交。');});
  if(t.title)button(card,'复制标题',async()=>{await navigator.clipboard.writeText(t.title);message('已复制标题。');});
  if(['draft','ready'].includes(t.status)){
   button(card,'编辑',()=>{editing=t.id;for(const k of ['platform','account','title','body'])$(k).value=t[k];$('save').textContent='保存改稿（确认将失效）';$('body').focus();});
   const review=el('label',undefined,card);const checkbox=el('input',undefined,review);checkbox.type='checkbox';
   review.append(document.createTextNode(`我已核对 ${t.platform} / ${t.account} / v${t.revision} 的完整文案与发布权利`));
   button(card,'确认此版本',async()=>{await send({type:'confirm',id:t.id,platform:t.platform,account:t.account,revision:t.revision,reviewed:checkbox.checked});message('当前版本已确认。');});
  }
  if(t.status==='ready')button(card,'开始人工交接',async()=>{await send({type:'handoff',id:t.id,platform:t.platform,account:t.account,revision:t.revision});message('已锁定该平台账号。请自行打开编辑器，粘贴并提交；不确定结果时标记未知。');});
  if(t.status==='handed_off'||t.status==='submission_unknown'){
   button(card,'打开平台入口（不填稿）',async()=>{await chrome.tabs.create({url:EDITORS[t.platform],active:true});message('已打开固定平台入口，请人工登录并核对账号。');});
   if(t.status==='handed_off')button(card,'标记提交状态未知',()=>send({type:'unknown',id:t.id}));
   const receipt=el('details',undefined,card);el('summary','人工记录发布回执',receipt);
   el('p','须在远端自行核对正文和账号。X/微博/Substack 校验 URL 账号；小红书/公众号 URL 不含账号，仅能记录你的人工声明。全部未远端核验。',receipt);
   const url=el('input',undefined,receipt);url.placeholder='完整 HTTPS 作品 URL';url.type='url';url.maxLength=2048;
   const account=el('input',undefined,receipt);account.placeholder=`重复输入账号 ${t.account}`;account.maxLength=80;
   const label=el('label',undefined,receipt),attest=el('input',undefined,label);attest.type='checkbox';label.append(document.createTextNode('我已在远端人工核对发布账号与完整正文；这是人工记录，不是远端验证'));
   button(receipt,'保存人工回执',async()=>{await send({type:'receipt',id:t.id,url:url.value,account:account.value,attested:attest.checked});message('回执已保存：用户记录，未远端核验。');});
   const reconcile=el('details',undefined,card);el('summary','对账解锁（确认未发布）',reconcile);
   const acct=el('input',undefined,reconcile);acct.placeholder='重复输入账号';acct.maxLength=80;
   const statement=el('input',undefined,reconcile);statement.placeholder='我已在目标账号核查，确认此稿未发布';statement.maxLength=80;
   const note=el('textarea',undefined,reconcile);note.placeholder='具体核查位置和依据，至少 10 字，勿填写密码';note.maxLength=500;
   const notLabel=el('label',undefined,reconcile),not=el('input',undefined,notLabel);not.type='checkbox';notLabel.append(document.createTextNode('确认未发布；若仍不确定，不得解锁重发'));
   button(reconcile,'记录对账并退回草稿',()=>send({type:'reconcile',id:t.id,account:acct.value,statement:statement.value,note:note.value,notPublished:not.checked}));
  }
  if(t.receipt){el('p',`用户记录，未远端核验：${t.receipt.url}`,card);}
  const logs=el('details',undefined,card);el('summary','本地操作日志',logs);for(const entry of t.log)el('p',`${entry.at} ${entry.event}`,logs);
 }
 if(!state.tasks.length)el('p','暂无任务。新建草稿或导入合成示例。',$('tasks'));
}
$('task-form').addEventListener('submit',async event=>{event.preventDefault();try{const task={};for(const k of ['platform','account','title','body'])task[k]=$(k).value;await send(editing?{type:'edit',id:editing,task}:{type:'import',tasks:[task]});reset();message('已保存；重复稿件不会新增。');}catch(e){message(e.message);}});
$('cancel').addEventListener('click',reset);
$('import').addEventListener('change',async()=>{try{const file=$('import').files[0];if(!file)return;if(file.size>MAX_FILE_BYTES)throw new Error('文件超过 500 KB');await send({type:'import',tasks:JSON.parse(await file.text())});message('导入完成，重复稿件已跳过。');}catch(e){message(e.message);}finally{$('import').value='';}});
$('refresh').addEventListener('click',safe(()=>send({type:'list'})));
$('export').addEventListener('click',safe(async()=>{await send({type:'list'});const u=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));const a=el('a');a.href=u;a.download='social-publish-local-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}));
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.queue){state=changes.queue.newValue??{tasks:[]};render();}});
safe(()=>send({type:'list'}))();
