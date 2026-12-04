'use strict';
(() => {
 const extension=globalThis.browser??globalThis.chrome;
 let connection=null, sent=0;
 function notice(message,error=false){const el=document.getElementById('crm-status');el.textContent=message;el.classList.toggle('error',error);}
 function target(value){const url=new URL(value);if(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)||url.username||url.password||!['/voronkahr','/hhvoronka'].includes(url.pathname.replace(/\/$/,'')))throw Error('Укажите локальный адрес CRM, например http://127.0.0.1:1223/voronkahr');return url.origin+url.pathname.replace(/\/$/,'');}
 async function call(tabId,base,method,body){
   const tab=await extension.tabs.get(tabId);
   if(!tab.url || !(tab.url===base||tab.url.startsWith(base+'/')||tab.url.startsWith(base+'?')||tab.url.startsWith(base+'#')))throw Error('Вкладка CRM закрыта или её адрес изменился');
   const result=await extension.scripting.executeScript({target:{tabId},func:async(base,method,body)=>{
     try{
       if(location.origin!==new URL(base).origin)throw Error('Адрес CRM изменился');
       const response=await fetch(base+'/api/hh-archive'+(method==='GET'?'?ping=1':''),{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
       const data=await response.json();if(!response.ok)throw Error(data.error||'Ошибка CRM');return {data};
     }catch(error){return {error:error.message};}
   },args:[base,method,body]});
   const response=result?.[0]?.result;
   if(!response||response.error)throw Error(response?.error||'CRM не ответила');return response.data;
 }
 async function connect(value){connection=null;sent=0;const base=target(value);const tabs=await extension.tabs.query({});const tab=tabs.find(t=>t.url&&(t.url===base||t.url.startsWith(base+'/')||t.url.startsWith(base+'?')||t.url.startsWith(base+'#')));if(!tab)throw Error('Откройте локальную CRM в этом браузере и войдите в аккаунт');const data=await call(tab.id,base,'GET',null);if(data.hhArchive!==1)throw Error('Обновите локальную CRM: модуль архива HH не найден');connection={base,tabId:tab.id,userId:data.userId};notice(`Подключено: ${data.name}. Новые резюме будут отправляться автоматически.`);}
 async function send(record){if(!connection)throw Error('Сначала подключите CRM');const c=connection;await call(c.tabId,c.base,'POST',{userId:c.userId,records:[record]});sent++;notice(`CRM подключена. Передано резюме: ${sent}.`);}
 async function autoSend(record){if(!connection)return;try{await send(record);}catch(error){connection=null;notice(`Передача остановлена: ${error.message}. Резюме сохранены локально. Подключите CRM и отправьте весь архив.`,true);}}
 async function sendAll(records){if(!connection)throw Error('Сначала подключите CRM');for(const record of records)await send(record);notice(`Архив передан в CRM: ${records.length} резюме. Дубли обновлены.`);}
 globalThis.hhCrm=Object.freeze({connect,notice,autoSend,sendAll});
})();
