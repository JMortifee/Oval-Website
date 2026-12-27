// Points the bot at the online copy. From the chat folder: node telegram-online.mjs https://the-site-address
import { readFileSync } from 'node:fs';
const v=Object.fromEntries(readFileSync('.dev.vars','utf8').split('\n').filter(Boolean).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));
const c=async(m,b={})=>{const r=await(await fetch(`https://api.telegram.org/bot${v.TELEGRAM_TOKEN}/${m}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),signal:AbortSignal.timeout(15000)})).json();if(!r.ok)console.log(m,'failed:',r.description);return r.result};
await c('setMySettings',{has_topics_enabled:true,has_topic_sidebar:true});await c('setMyCommands',{commands:[{command:'close',description:'Close this customer\u2019s chat'}]});
await c('setWebhook',{url:process.argv[2]+'/api/telegram',secret_token:v.TELEGRAM_SECRET,allowed_updates:['message','callback_query']});
const w=await c('getWebhookInfo');console.log('bot points at',w.url,'| waiting',w.pending_update_count,'| listens for',w.allowed_updates.join(),'| last error',w.last_error_message||'none');
const m=await c('getMe');console.log('topics on:',m.has_topics_enabled,'sidebar:',m.has_topic_sidebar,'| /close in menu:',(await c('getMyCommands')).some(x=>x.command==='close'));
// right secret, not the owner's chat: proves the online site accepts the bot without sending anything
const r=await fetch(process.argv[2]+'/api/telegram',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':v.TELEGRAM_SECRET},body:JSON.stringify({message:{message_id:1,chat:{id:1},text:'x'}})});console.log('site accepts the bot:',r.status);
