export const XHS_ORIGIN='https://creator.xiaohongshu.com/*';
export const MAX_IMAGE_BYTES=5*1024*1024;
export function trustedSender(sender,runtime){return sender?.id===runtime.id&&sender.url===runtime.getURL('sidepanel.html')&&(sender.frameId===undefined||sender.frameId===0);}
export function validateTarget(tabId,url){
 if(!Number.isInteger(tabId)||tabId<0)throw new Error('需要精确 tab ID');
 const u=new URL(url);if(u.origin!=='https://creator.xiaohongshu.com'||u.username||u.password||u.hash||!['/publish/publish','/new/note-manager'].includes(u.pathname))throw new Error('不支持的创作中心 URL');
 return u.href;
}
export function validateBinding(task,command){
 validateTarget(command.tabId,command.url);
 if(task.platform!=='xhs'||task.revision!==command.revision||task.account!==command.account||!['ready','handed_off'].includes(task.status))throw new Error('小红书任务状态/账号/版本不符');
 if(!command.identity||typeof command.identity.nickname!=='string'||!command.identity.nickname.trim()||command.identity.nickname.length>80)throw new Error('预期昵称不能为空');
 const mode=command.bindingMode??'strict_stable_id';
 if(mode==='personal_manual'){
  if(command.personalAttested!==true||command.identityEvidence!=='user_attested_personal_binding'||command.identity.stableId!==null||command.localAccountId!==task.account)throw new Error('个人绑定需用户明确确认及匹配的本地账号标识；不是平台 ID 验证');
 }else if(mode!=='strict_stable_id'||command.identity.stableId!==(task.platformAccountId??task.account))throw new Error('页面可见稳定 ID 必须与任务账号一致；不会静默降级');
}
