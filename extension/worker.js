import {createStore,MAX_FILE_BYTES} from './core.js';
const dispatch=createStore(chrome.storage.local);
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error);
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('sidepanel.html'))return false;
 if(JSON.stringify(message).length>MAX_FILE_BYTES){reply({ok:false,error:'请求过大'});return false;}
 dispatch(message).then(state=>reply({ok:true,state}),error=>reply({ok:false,error:error.message}));
 return true;
});
