'use client';

import {useCallback,useEffect,useMemo,useRef,useState,type ClipboardEvent} from 'react';
import {ArrowDown,ArrowLeft,ArrowUp,Check,ChevronLeft,ChevronRight,FileAudio,FileVideo,ImageIcon,LoaderCircle,MessageCircle,Mic,MoreHorizontal,Paperclip,Pin,Reply,Search,Send,Smile,Square,UserRound,Users,X} from 'lucide-react';
import {API_BASE as BASE} from '@/lib/base-path';
import {ROLE_LABELS,type Candidate,type User} from '@/lib/types';
import {STICKERS,type Media,type Message,type Profile,type TeamData} from '@/lib/team-types';

type Target={peer:string;candidate?:Candidate};
type Props={user:User;team:TeamData;target:Target;onTarget:(target:Target)=>void;onCandidate:(id:string)=>void};
type Unread={id:number;channel:string;senderId:string;body:string;createdAt:string};
type Draft={body:string;files:Media[];symbol:string;reply?:Message|null;candidate?:Candidate};
const emptyDraft=():Draft=>({body:'',files:[],symbol:''});
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase()||'?';
const mediaUrl=(id:string)=>BASE+'/media/'+encodeURIComponent(id);
const clock=(value:string)=>new Date(value).toLocaleTimeString('ru-RU',{timeZone:'Asia/Qyzylorda',hour:'2-digit',minute:'2-digit'});
const dayKey=(value:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
const dayLabel=(value:string)=>new Date(value).toLocaleDateString('ru-RU',{timeZone:'Asia/Qyzylorda',day:'numeric',month:'long',year:'numeric'});
const normalized=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const readableSize=(size:number)=>size>=1048576?(size/1048576).toFixed(1)+' МБ':Math.max(1,Math.round(size/1024))+' КБ';
const draftKey=(userId:string,peer:string)=>'voronkahr:chat-draft:v1:'+encodeURIComponent(userId)+':'+encodeURIComponent(peer);
function storedDraft(userId:string,peer:string):Draft {try{return {body:(window.localStorage.getItem(draftKey(userId,peer))||'').slice(0,5000),files:[],symbol:''};}catch{return emptyDraft();}}
function rememberDraft(userId:string,peer:string,body:string){try{if(body)window.localStorage.setItem(draftKey(userId,peer),body);else window.localStorage.removeItem(draftKey(userId,peer));}catch{}}
function aborted(error:unknown){return error instanceof Error&&error.name==='AbortError';}
async function request<T>(route:string,body:unknown|undefined,signal:AbortSignal):Promise<T>{
  const response=await fetch(BASE+route,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?undefined:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),cache:'no-store',signal});
  let result;try{result=await response.json();}catch{throw Error('Сервер временно недоступен. Попробуйте ещё раз.');}if(!response.ok)throw Error(result.error||'Не удалось выполнить операцию');return result as T;
}
function Avatar({person,name,group=false}:{person?:Profile;name?:string;group?:boolean}) {return <span className={'ms-avatar'+(person?.online?' online':'')+(group?' group':'')}>
  {group?<Users size={21}/>:person?.avatar?<img loading="lazy" decoding="async" src={mediaUrl(person.avatar)} alt=""/>:initials(name||person?.name||'')}{person?.online&&<i/>}
</span>;}
function Highlight({text,query}:{text:string;query:string}){
  const search=normalized(query);if(!search)return <>{text}</>;
  const lower=normalized(text),parts:React.ReactNode[]=[];let from=0,index=lower.indexOf(search);
  while(index>=0){parts.push(text.slice(from,index),<mark key={index}>{text.slice(index,index+search.length)}</mark>);from=index+search.length;index=lower.indexOf(search,from);}
  parts.push(text.slice(from));return <>{parts}</>;
}
function MessageMedia({files}:{files:Media[]}){return <div className="ms-media">{files.map(file=><div key={file.id}>
  {file.mime.startsWith('image/')?<a href={mediaUrl(file.id)} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={mediaUrl(file.id)} alt={file.name}/></a>:file.mime.startsWith('video/')?<video controls preload="metadata" src={mediaUrl(file.id)}/>:<audio controls preload="metadata" src={mediaUrl(file.id)}/>}
  <a className="ms-file-label" href={mediaUrl(file.id)} download={file.name}>{file.name} · {readableSize(file.size)}</a>
</div>)}</div>;}

export default function Messenger(props:Props){
  const {user,team,target,onTarget}=props,peer=target.peer||'general';
  const [contactSearch,setContactSearch]=useState(''),[onlyUnread,setOnlyUnread]=useState(false),[mobileConversation,setMobileConversation]=useState(peer!=='general'||Boolean(target.candidate)),[unread,setUnread]=useState<Unread[]>([]);
  const [narrow,setNarrow]=useState(()=>typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(max-width:760px)').matches);
  const drafts=useMemo(()=>new Map<string,Draft>(),[user.id]),summaryController=useRef<AbortController|null>(null),summaryScope=useRef(user.id);
  const visibleUnread=summaryScope.current===user.id?unread:[];
  const refreshUnread=useCallback(async()=>{
    summaryController.current?.abort();const controller=new AbortController();summaryController.current=controller;
    try{const data=await request<{unread:Unread[]}>('/chat?summary=1',undefined,controller.signal);if(!controller.signal.aborted&&summaryScope.current===user.id)setUnread(data.unread);}
    catch(error){if(!aborted(error)&&summaryScope.current===user.id){/* Conversation requests display connection errors. */}}
  },[user.id]);
  useEffect(()=>{summaryScope.current=user.id;setUnread([]);setContactSearch('');setOnlyUnread(false);drafts.clear();void refreshUnread();const interval=setInterval(()=>{if(document.visibilityState!=='hidden')void refreshUnread();},5000);return()=>{clearInterval(interval);summaryController.current?.abort();};},[user.id,refreshUnread]);
  useEffect(()=>{if(peer!=='general'||target.candidate)setMobileConversation(true);},[peer,target.candidate?.id]);
  useEffect(()=>{if(typeof window.matchMedia!=='function')return;const media=window.matchMedia('(max-width:760px)'),changed=()=>setNarrow(media.matches);changed();if(media.addEventListener)media.addEventListener('change',changed);else media.addListener(changed);return()=>{if(media.removeEventListener)media.removeEventListener('change',changed);else media.removeListener(changed);};},[]);
  const summary=useMemo(()=>{
    const result=new Map<string,{count:number;last:Unread}>();
    for(const item of visibleUnread){let id='general';if(item.channel!=='general'){try{const members=JSON.parse(item.channel.slice(3)) as string[];id=members.find(member=>member!==user.id)||'';}catch{continue;}}
      if(!id)continue;const old=result.get(id);result.set(id,{count:(old?.count||0)+1,last:old&&old.last.id>item.id?old.last:item});}
    return result;
  },[unread,user.id]);
  const contacts=team.profiles.filter(person=>person.active&&person.id!==user.id&&normalized(person.name+' '+ROLE_LABELS[person.role]).includes(normalized(contactSearch))&&(!onlyUnread||summary.has(person.id))).sort((a,b)=>Number(summary.has(b.id))-Number(summary.has(a.id))||Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,'ru'));
  const select=(id:string)=>{setMobileConversation(true);onTarget({peer:id});};
  const groupVisible=normalized('Общий чат Вся команда рекрутинга').includes(normalized(contactSearch))&&(!onlyUnread||summary.has('general'));
  return <section className={'ms-messenger panel'+(mobileConversation?' ms-mobile-conversation':'')} aria-label="Сообщения команды">
    <aside className="ms-sidebar"><header><div><span>КОМАНДА НА СВЯЗИ</span><h2>Сообщения</h2></div><span className="ms-online-count"><i/>{team.profiles.filter(person=>person.online).length} в сети</span></header>
      <label className="ms-contact-search"><Search size={17}/><input aria-label="Поиск собеседника" placeholder="Имя или роль коллеги" value={contactSearch} onChange={event=>setContactSearch(event.target.value)}/>{contactSearch&&<button type="button" aria-label="Очистить поиск собеседника" onClick={()=>setContactSearch('')}><X size={14}/></button>}</label>
      <div className="ms-list-filters"><button type="button" className={!onlyUnread?'selected':''} onClick={()=>setOnlyUnread(false)}>Все разговоры</button><button type="button" className={onlyUnread?'selected':''} onClick={()=>setOnlyUnread(true)}>Непрочитанные{visibleUnread.length>0&&<b>{visibleUnread.length}</b>}</button></div>
      <div className="ms-contact-list">
        {groupVisible&&<button type="button" className={'ms-contact'+(peer==='general'?' selected':'')} aria-current={peer==='general'?'page':undefined} onClick={()=>select('general')}><Avatar group/><span><strong>Общий чат</strong><small>{summary.get('general')?.last.body||'Вся команда рекрутинга'}</small></span>{summary.has('general')&&<b className="ms-unread">{summary.get('general')!.count}</b>}</button>}
        {contacts.map(person=><button type="button" key={person.id} className={'ms-contact'+(peer===person.id?' selected':'')} aria-current={peer===person.id?'page':undefined} onClick={()=>select(person.id)}><Avatar person={person}/><span><strong>{person.name}</strong><small>{summary.get(person.id)?.last.body||ROLE_LABELS[person.role]}</small></span>{summary.has(person.id)?<b className="ms-unread">{summary.get(person.id)!.count}</b>:person.online&&<span className="ms-online-dot" aria-label="В сети"/>}</button>)}
        {!contacts.length&&!groupVisible&&<div className="ms-contact-empty"><Search size={25}/><strong>{onlyUnread?'Всё прочитано':'Коллега не найден'}</strong><p>{onlyUnread?'Новые сообщения появятся здесь.':'Попробуйте другое имя или роль.'}</p></div>}
      </div><footer>Общий чат и личные вопросы по кандидатам</footer>
    </aside>
    <Conversation key={user.id+':'+peer} {...props} peer={peer} active={!narrow||mobileConversation} drafts={drafts} onRead={refreshUnread} onBack={()=>setMobileConversation(false)}/>
  </section>;
}

function Conversation({user,team,target,onTarget,onCandidate,peer,active,drafts,onRead,onBack}:Props&{peer:string;active:boolean;drafts:Map<string,Draft>;onRead:()=>Promise<void>;onBack:()=>void}){
  const initial=useRef(drafts.get(peer)||storedDraft(user.id,peer)),person=team.profiles.find(item=>item.id===peer);
  const [items,setItems]=useState<Message[]>([]),[body,setBody]=useState(initial.current.body),[files,setFiles]=useState<Media[]>(initial.current.files),[symbol,setSymbol]=useState(initial.current.symbol),[error,setError]=useState(''),[connectionError,setConnectionError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[uploading,setUploading]=useState(false),[recording,setRecording]=useState(false),[voicePreparing,setVoicePreparing]=useState(false),[recordSeconds,setRecordSeconds]=useState(0),[more,setMore]=useState(false),[historyBusy,setHistoryBusy]=useState(false),[searchOpen,setSearchOpen]=useState(false),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[pinsOnly,setPinsOnly]=useState(false),[match,setMatch]=useState(0),[reply,setReply]=useState<Message|null>(initial.current.reply||null),[candidateContext,setCandidateContext]=useState<Candidate|undefined>(target.candidate||initial.current.candidate),[editing,setEditing]=useState<Message|null>(null),[editText,setEditText]=useState(''),[picker,setPicker]=useState(false),[menu,setMenu]=useState<number|null>(null),[newMessages,setNewMessages]=useState(0);
  const alive=useRef(true),activeRef=useRef(active),controllers=useRef(new Set<AbortController>()),pollRef=useRef<AbortController|null>(null),itemsRef=useRef<Message[]>([]),filesRef=useRef<Media[]>(files),draftRef=useRef<Draft>(initial.current),scroll=useRef<HTMLDivElement>(null),composer=useRef<HTMLTextAreaElement>(null),fileInput=useRef<HTMLInputElement>(null),searchInput=useRef<HTMLInputElement>(null),stickBottom=useRef(true),previousHeight=useRef<number|null>(null),readId=useRef(0),filterRef=useRef({query:'',pinsOnly:false}),filterEpoch=useRef(0),recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),recordTimer=useRef<ReturnType<typeof setInterval>|null>(null),cancelVoice=useRef(false),voicePending=useRef(false);
  itemsRef.current=items;filesRef.current=files;draftRef.current={body,files,symbol,reply,candidate:candidateContext};filterRef.current={query,pinsOnly};activeRef.current=active;
  const controller=()=>{const value=new AbortController();controllers.current.add(value);return value;};
  async function call<T>(route:string,value?:unknown,signal?:AbortSignal):Promise<T>{const own=signal?null:controller();try{return await request<T>(route,value,signal||own!.signal);}finally{if(own)controllers.current.delete(own);}}
  const markRead=async(lastId:number)=>{
    if(!activeRef.current||!lastId||lastId<=readId.current||!stickBottom.current||document.visibilityState==='hidden'||!document.hasFocus()||filterRef.current.query||filterRef.current.pinsOnly)return;
    readId.current=lastId;
    try{await call('/chat',{action:'read',peer,lastId});if(alive.current)void onRead();}catch(error){readId.current=0;if(!aborted(error)&&alive.current)setError((error as Error).message);}
  };
  async function load(signal:AbortSignal,reset=false){
    const filters=filterRef.current,epoch=filterEpoch.current;
    const result=await call<{messages:Message[]}>(`/chat?peer=${encodeURIComponent(peer)}&search=${encodeURIComponent(filters.query)}&pinned=${filters.pinsOnly?'1':'0'}`,undefined,signal);
    if(!alive.current||signal.aborted||epoch!==filterEpoch.current||filters.query!==filterRef.current.query||filters.pinsOnly!==filterRef.current.pinsOnly)return;
    const previous=itemsRef.current,previousLast=previous.at(-1)?.id||0;
    setItems(old=>reset||filters.query||filters.pinsOnly?result.messages:[...new Map([...old,...result.messages].map(message=>[message.id,message])).values()].sort((a,b)=>a.id-b.id));
    if(reset)setMore(!filters.query&&!filters.pinsOnly&&result.messages.length===60);
    if(!stickBottom.current&&!filters.query&&!filters.pinsOnly){const fresh=result.messages.filter(message=>message.id>previousLast&&message.senderId!==user.id).length;if(fresh)setNewMessages(count=>count+fresh);}
    else setNewMessages(0);
    setConnectionError('');setLoading(false);void markRead(result.messages.at(-1)?.id||previousLast);
  }
  useEffect(()=>{
    alive.current=true;
    return()=>{alive.current=false;drafts.set(peer,draftRef.current);rememberDraft(user.id,peer,draftRef.current.body);for(const current of controllers.current)current.abort();pollRef.current?.abort();cancelVoice.current=true;if(recordTimer.current)clearInterval(recordTimer.current);try{if(recorder.current?.state==='recording')recorder.current.stop();}catch{}stream.current?.getTracks().forEach(track=>track.stop());};
  },[]);
  useEffect(()=>{rememberDraft(user.id,peer,body);},[body,peer,user.id]);
  useEffect(()=>{if(target.candidate)setCandidateContext(target.candidate);},[target.candidate?.id]);
  useEffect(()=>{const timeout=setTimeout(()=>setQuery(search.trim().slice(0,200)),220);return()=>clearTimeout(timeout);},[search]);
  useEffect(()=>{
    let live=true,running=false;filterEpoch.current++;setItems([]);itemsRef.current=[];setLoading(true);setMore(false);setMatch(0);setNewMessages(0);stickBottom.current=true;
    const poll=async(reset=false)=>{if(running||!live||document.visibilityState==='hidden')return;running=true;const current=controller();pollRef.current=current;try{await load(current.signal,reset);}catch(error){if(live&&alive.current&&!aborted(error)){setConnectionError((error as Error).message);setLoading(false);}}finally{controllers.current.delete(current);running=false;}};
    void poll(true);const interval=setInterval(()=>void poll(),3000);const visible=()=>{if(document.visibilityState!=='hidden')void poll();};document.addEventListener('visibilitychange',visible);
    return()=>{live=false;clearInterval(interval);pollRef.current?.abort();document.removeEventListener('visibilitychange',visible);};
  },[query,pinsOnly]);
  useEffect(()=>{
    const element=scroll.current;if(!element)return;
    if(previousHeight.current!==null){element.scrollTop+=element.scrollHeight-previousHeight.current;previousHeight.current=null;return;}
    if(activeRef.current&&stickBottom.current&&!query){element.scrollTop=element.scrollHeight;setNewMessages(0);}
  },[items.length,items.at(-1)?.id,query]);
  useEffect(()=>{if(!active){cancelVoice.current=true;try{if(recorder.current?.state==='recording')recorder.current.stop();}catch{}stream.current?.getTracks().forEach(track=>track.stop());if(recordTimer.current){clearInterval(recordTimer.current);recordTimer.current=null;}setRecording(false);return;}const frame=window.requestAnimationFrame(()=>{if(!activeRef.current)return;if(stickBottom.current&&scroll.current){scroll.current.scrollTop=scroll.current.scrollHeight;setNewMessages(0);}void markRead(itemsRef.current.at(-1)?.id||0);});return()=>window.cancelAnimationFrame(frame);},[active]);
  useEffect(()=>{const element=composer.current;if(element){element.style.height='auto';element.style.height=Math.min(150,element.scrollHeight||44)+'px';}},[body]);
  useEffect(()=>{if(searchOpen)searchInput.current?.focus();},[searchOpen]);
  useEffect(()=>{if(query&&items.length){const index=Math.max(0,Math.min(match,items.length-1));document.getElementById('ms-message-'+items[index].id)?.scrollIntoView?.({block:'center',behavior:'smooth'});}},[match,query,items.length]);
  useEffect(()=>{if(menu)document.getElementById('ms-tools-'+menu)?.scrollIntoView?.({block:'nearest'});},[menu]);
  useEffect(()=>{if(!menu&&!picker)return;const outside=(event:PointerEvent)=>{const node=event.target as Element;if(!node.closest('.ms-popover,.ms-menu-trigger,.ms-sticker-toggle')){setMenu(null);setPicker(false);}};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMenu(null);setPicker(false);}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[menu,picker]);
  function bottom(){stickBottom.current=true;setNewMessages(0);if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;void markRead(itemsRef.current.at(-1)?.id||0);}
  async function previous(){if(historyBusy)return;setHistoryBusy(true);setError('');const current=controller(),epoch=filterEpoch.current;try{const result=await call<{messages:Message[]}>(`/chat?peer=${encodeURIComponent(peer)}&before=${itemsRef.current[0]?.id||0}`,undefined,current.signal);if(!alive.current||epoch!==filterEpoch.current)return;stickBottom.current=false;previousHeight.current=scroll.current?.scrollHeight||0;setItems(old=>[...new Map([...result.messages,...old].map(message=>[message.id,message])).values()].sort((a,b)=>a.id-b.id));setMore(result.messages.length===60);}catch(error){if(alive.current&&!aborted(error))setError((error as Error).message);}finally{controllers.current.delete(current);if(alive.current)setHistoryBusy(false);}}
  async function send(){
    if(busy||uploading||recording||voicePending.current||!body.trim()&&!files.length&&!symbol)return;
    setBusy(true);setError('');let posted=false;
    try{
      const result=await call<{id:number}>('/chat',{peer,body,media:files.map(file=>file.id),sticker:symbol,candidateId:candidateContext?.id||'',replyTo:reply?.id});posted=true;
      if(!alive.current)return;
      setBody('');setFiles([]);setSymbol('');setReply(null);setCandidateContext(undefined);setPicker(false);draftRef.current=emptyDraft();drafts.delete(peer);rememberDraft(user.id,peer,'');stickBottom.current=true;setNewMessages(0);
      if(target.candidate)onTarget({peer});
      if(query||pinsOnly){setSearch('');setQuery('');setPinsOnly(false);}else{const current=controller();try{await load(current.signal);}finally{controllers.current.delete(current);}}
      void markRead(result.id);composer.current?.focus();
    }catch(error){if(alive.current&&!aborted(error))setError(posted?'Сообщение отправлено. Не удалось обновить разговор; повторно отправлять его не нужно.':(error as Error).message);}
    finally{if(alive.current)setBusy(false);}
  }
  async function action(value:unknown){if(busy)return;setBusy(true);setError('');try{const result=await call<{message:Partial<Message>&{id:number}}>('/chat',value);if(!alive.current)return;setItems(old=>old.map(message=>message.id===result.message.id?{...message,...result.message}:message));setEditing(null);setMenu(null);const current=controller();try{await load(current.signal);}finally{controllers.current.delete(current);}}catch(error){if(alive.current&&!aborted(error))setError((error as Error).message);}finally{if(alive.current)setBusy(false);}}
  async function upload(file:File){const form=new FormData();form.set('file',file);return (await call<{media:Media}>('/media',form)).media;}
  async function addFiles(selected:File[]){
    if(uploading||busy||recording||voicePending.current){setError('Дождитесь завершения текущей отправки или записи.');return;}
    if(filesRef.current.length+selected.length>6){setError('К сообщению можно прикрепить не более 6 файлов.');return;}
    if(!selected.length)return;setUploading(true);setError('');
    try{for(const file of selected){const media=await upload(file);if(!alive.current)return;setFiles(old=>[...old,media]);}}
    catch(error){if(alive.current&&!aborted(error))setError((error as Error).message);}
    finally{if(alive.current)setUploading(false);}
  }
  function paste(event:ClipboardEvent<HTMLTextAreaElement>){const selected=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));if(selected.length){event.preventDefault();void addFiles(selected);}}
  async function startVoice(){
    if(busy||uploading||recording||voicePending.current)return;
    if(files.length>=6){setError('К сообщению можно прикрепить не более 6 файлов.');return;}
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setError('Для записи нужен HTTPS или localhost и доступ к микрофону. Можно прикрепить готовую аудиозапись.');return;}
    setError('');cancelVoice.current=false;voicePending.current=true;setVoicePreparing(true);
    try{
      const tracks=await navigator.mediaDevices.getUserMedia({audio:true});if(!alive.current||!activeRef.current||cancelVoice.current){tracks.getTracks().forEach(track=>track.stop());return;}stream.current=tracks;
      const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(value=>MediaRecorder.isTypeSupported(value));
      const value=new MediaRecorder(tracks,mime?{mimeType:mime}:undefined),chunks:BlobPart[]=[];recorder.current=value;
      value.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      value.onstop=async()=>{
        tracks.getTracks().forEach(track=>track.stop());if(recordTimer.current){clearInterval(recordTimer.current);recordTimer.current=null;}if(!alive.current)return;setRecording(false);
        if(cancelVoice.current)return;const type=value.mimeType||'audio/webm',blob=new Blob(chunks,{type});if(!blob.size){setError('Запись пустая. Попробуйте записать сообщение ещё раз.');return;}
        setUploading(true);try{const extension=type.includes('ogg')?'ogg':type.includes('mp4')?'m4a':'webm',media=await upload(new File([blob],`Голосовое-${Date.now()}.${extension}`,{type}));if(alive.current)setFiles(old=>[...old,media]);}catch(error){if(alive.current&&!aborted(error))setError((error as Error).message);}finally{if(alive.current)setUploading(false);}
      };
      value.onerror=()=>{cancelVoice.current=true;tracks.getTracks().forEach(track=>track.stop());if(recordTimer.current)clearInterval(recordTimer.current);if(alive.current){setRecording(false);setError('Не удалось записать голосовое сообщение. Проверьте микрофон.');}};
      value.start();setRecording(true);setRecordSeconds(0);let seconds=0;recordTimer.current=setInterval(()=>{seconds++;if(alive.current)setRecordSeconds(seconds);if(seconds>=180&&value.state==='recording')value.stop();},1000);
    }catch(error){stream.current?.getTracks().forEach(track=>track.stop());if(alive.current)setError('Микрофон: '+(error as Error).message);}finally{voicePending.current=false;if(alive.current)setVoicePreparing(false);}
  }
  function stopVoice(cancel=false){cancelVoice.current=cancel;try{if(recorder.current?.state==='recording')recorder.current.stop();}catch{}stream.current?.getTracks().forEach(track=>track.stop());}
  const pinned=items.filter(message=>message.pinned),unavailable=peer!=='general'&&(!person||!person.active);
  return <div className="ms-conversation">
    <header className="ms-conversation-header"><button type="button" className="ms-back ms-icon" aria-label="Вернуться к разговорам" onClick={onBack}><ArrowLeft size={20}/></button><Avatar person={person} group={peer==='general'}/><div className="ms-recipient"><strong>{person?.name||'Общий чат'}</strong><span>{person?person.online?'Сейчас в сети':person.lastSeen?'Был(а) '+dayLabel(new Date(person.lastSeen).toISOString())+' в '+clock(new Date(person.lastSeen).toISOString()):'Не в сети':`${team.profiles.filter(item=>item.online).length} сотрудников в сети`}</span></div><button type="button" className={'ms-icon'+(searchOpen?' selected':'')} aria-label="Найти сообщение" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(!searchOpen);if(searchOpen){setSearch('');setQuery('');}}}><Search size={20}/></button><button type="button" className={'ms-icon'+(pinsOnly?' selected':'')} aria-label={pinsOnly?'Показать все сообщения':'Показать закреплённые сообщения'} title="Закреплённые сообщения" aria-pressed={pinsOnly} onClick={()=>setPinsOnly(!pinsOnly)}><Pin size={19}/></button></header>
    {searchOpen&&<div className="ms-message-search"><Search size={16}/><input ref={searchInput} aria-label="Поиск по сообщениям" placeholder="Найти в этом разговоре" maxLength={200} value={search} onChange={event=>{setSearch(event.target.value);setMatch(0);}}/><span aria-live="polite">{query?(loading?'Ищем…':items.length?`${Math.min(match+1,items.length)} / ${items.length}`:'Нет совпадений'):''}</span><button type="button" className="ms-icon" aria-label="Предыдущее совпадение" disabled={!items.length||!query} onClick={()=>setMatch(index=>(index-1+items.length)%items.length)}><ChevronLeft size={17}/></button><button type="button" className="ms-icon" aria-label="Следующее совпадение" disabled={!items.length||!query} onClick={()=>setMatch(index=>(index+1)%items.length)}><ChevronRight size={17}/></button><button type="button" className="ms-icon" aria-label="Закрыть поиск сообщений" onClick={()=>{setSearchOpen(false);setSearch('');setQuery('');}}><X size={17}/></button></div>}
    {pinsOnly&&<div className="ms-filter-info"><Pin size={14}/>Закреплённые сообщения<button type="button" onClick={()=>setPinsOnly(false)}>Показать весь разговор</button></div>}
    {!pinsOnly&&!query&&pinned.length>0&&<button type="button" className="ms-pinned-preview" onClick={()=>setPinsOnly(true)}><Pin size={14}/><span><strong>Закреплено</strong>{pinned.at(-1)!.body||'Вложение'}</span><ChevronRight size={16}/></button>}
    <div className="ms-timeline-wrap"><div ref={scroll} className="ms-timeline" role="log" aria-label="Переписка" aria-busy={loading} onScroll={event=>{const element=event.currentTarget;stickBottom.current=element.scrollHeight-element.scrollTop-element.clientHeight<90;if(stickBottom.current){setNewMessages(0);void markRead(itemsRef.current.at(-1)?.id||0);}}}>
      {more&&!query&&!pinsOnly&&<button type="button" className="ms-load-more" disabled={historyBusy} onClick={()=>void previous()}>{historyBusy?<LoaderCircle size={15} className="spin"/>:<ArrowUp size={15}/>}Предыдущие сообщения</button>}
      {loading&&!items.length?<div className="ms-empty"><LoaderCircle size={28} className="spin"/><strong>Загружаем разговор…</strong></div>:!items.length&&<div className="ms-empty"><span><MessageCircle size={32}/></span><strong>{query?'Сообщения не найдены':pinsOnly?'Закреплённых сообщений нет':'Хороший разговор начинается с вопроса'}</strong><p>{query?'Попробуйте другое слово или сбросьте поиск.':pinsOnly?'Полезное сообщение можно закрепить через меню рядом с ним.':'Напишите коллеге, приложите скриншот или запишите голосовое сообщение.'}</p></div>}
      {items.map((message,index)=>{const mine=message.senderId===user.id,author=team.profiles.find(item=>item.id===message.senderId),selected=query&&match===index;return <div key={message.id} className="ms-message-entry">
        {(index===0||dayKey(message.createdAt)!==dayKey(items[index-1].createdAt))&&<div className="ms-day"><span>{dayLabel(message.createdAt)}</span></div>}
        <div id={'ms-message-'+message.id} className={'ms-message-row'+(mine?' mine':'')+(selected?' ms-current-match':'')}>
          {!mine&&<Avatar person={author} name={message.senderName}/>}
          <article className="ms-bubble"><div className="ms-bubble-head">{!mine&&<strong>{message.senderName}</strong>}{message.pinned&&<span className="ms-pin-label"><Pin size={11}/>Закреплено</span>}<button type="button" className="ms-menu-trigger ms-icon" aria-label={`Действия с сообщением ${message.id}`} disabled={busy} aria-expanded={menu===message.id} onClick={()=>setMenu(menu===message.id?null:message.id)}><MoreHorizontal size={17}/></button></div>
            {message.reply&&<button type="button" className="ms-quoted" onClick={()=>document.getElementById('ms-message-'+message.reply!.id)?.scrollIntoView?.({block:'center',behavior:'smooth'})}><strong>{message.reply.senderName}</strong><span>{message.reply.body||'Вложение'}</span></button>}
            {message.candidate&&<button type="button" className="ms-candidate" onClick={()=>onCandidate(message.candidate!.id)}><UserRound size={15}/>{message.candidate.name||'Карточка кандидата'}<ChevronRight size={13}/></button>}
            {message.sticker&&<span className="ms-sticker" aria-label="Стикер">{message.sticker}</span>}{message.body&&<p className="ms-message-text"><Highlight text={message.body} query={query}/></p>}
            <MessageMedia files={message.media}/>
            {!!message.reactions?.length&&<div className="ms-reactions">{message.reactions.map(reaction=><button type="button" disabled={busy} key={reaction.sticker} className={reaction.mine?'mine':''} aria-label={`Реакция ${reaction.sticker}`} aria-pressed={reaction.mine} onClick={()=>void action({action:'react',id:message.id,sticker:reaction.sticker})}>{reaction.sticker}<span>{reaction.count}</span></button>)}</div>}
            <footer>{message.editedAt&&<span>изменено</span>}<time dateTime={message.createdAt}>{clock(message.createdAt)}</time>{mine&&<Check size={13} aria-label="Отправлено"/>}</footer>
            {menu===message.id&&<div id={'ms-tools-'+message.id} className="ms-popover ms-message-menu"><button type="button" disabled={busy} onClick={()=>{setReply(message);setMenu(null);composer.current?.focus();}}><Reply size={15}/>Ответить</button>{mine&&<button type="button" disabled={busy} onClick={()=>{setEditing(message);setEditText(message.body);setMenu(null);}}>Изменить текст</button>}{(mine||user.role!=='recruiter')&&<button type="button" disabled={busy} onClick={()=>void action({action:'pin',id:message.id,version:message.version})}><Pin size={15}/>{message.pinned?'Открепить':'Закрепить'}</button>}<div className="ms-reaction-picker" aria-label="Выбрать реакцию">{STICKERS.map(value=><button type="button" disabled={busy} key={value} aria-label={`Поставить реакцию ${value}`} onClick={()=>void action({action:'react',id:message.id,sticker:value})}>{value}</button>)}</div></div>}
          </article>
        </div>
      </div>;})}
    </div>{newMessages>0&&<button type="button" className="ms-new-messages" onClick={bottom}><ArrowDown size={16}/>Новые сообщения · {newMessages}</button>}</div>
    <div className="ms-composer">
      {unavailable&&<div className="ms-error" role="alert">Собеседник недоступен. Выберите активного коллегу.</div>}
      {(error||connectionError)&&<div className="ms-error" role="alert">{error||connectionError}<button type="button" aria-label="Закрыть ошибку чата" onClick={()=>{setError('');setConnectionError('');}}><X size={14}/></button></div>}
      {reply&&<div className="ms-context"><Reply size={17}/><div><strong>Ответ: {reply.senderName}</strong><span>{reply.body.slice(0,160)||'Вложение'}</span></div><button type="button" className="ms-icon" aria-label="Отменить ответ" disabled={busy} onClick={()=>setReply(null)}><X size={17}/></button></div>}
      {candidateContext&&<div className="ms-context"><UserRound size={17}/><div><strong>Вопрос о кандидате</strong><span>{candidateContext.name||'Без имени'}</span></div><button type="button" className="ms-icon" aria-label="Убрать ссылку на кандидата" disabled={busy} onClick={()=>{setCandidateContext(undefined);onTarget({peer});}}><X size={17}/></button></div>}
      {editing&&<form className="ms-edit" onSubmit={event=>{event.preventDefault();void action({action:'edit',id:editing.id,version:editing.version,body:editText});}}><label>Изменить своё сообщение<textarea aria-label="Редактирование сообщения" maxLength={5000} value={editText} onChange={event=>setEditText(event.target.value)}/></label><div><button type="button" onClick={()=>setEditing(null)}>Отмена</button><button type="submit" disabled={busy}>Сохранить изменения</button></div></form>}
      {(files.length>0||symbol)&&<div className="ms-attachments" aria-label="Вложения к сообщению">{files.map(file=><div className={'ms-attachment'+(file.mime.startsWith('audio/')?' ms-audio-attachment':'')} key={file.id}>{file.mime.startsWith('image/')?<img src={mediaUrl(file.id)} alt=""/>:file.mime.startsWith('video/')?<FileVideo size={24}/>:<FileAudio size={24}/>}<span><strong>{file.name}</strong><small>{readableSize(file.size)}</small></span><button type="button" aria-label={`Убрать вложение ${file.name}`} disabled={busy||uploading} onClick={()=>setFiles(old=>old.filter(item=>item.id!==file.id))}><X size={15}/></button>{file.mime.startsWith('audio/')&&<audio className="ms-audio-preview" controls preload="metadata" aria-label={`Прослушать ${file.name}`} src={mediaUrl(file.id)}/>}</div>)}{symbol&&<div className="ms-chosen-sticker"><span>{symbol}</span><button type="button" aria-label="Убрать стикер" disabled={busy} onClick={()=>setSymbol('')}><X size={14}/></button></div>}</div>}
      {recording?<div className="ms-recording"><span/><strong>Запись голосового · {Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,'0')}</strong><button type="button" aria-label="Отменить запись" onClick={()=>stopVoice(true)}>Отмена</button><button type="button" aria-label="Завершить запись" onClick={()=>stopVoice()}><Square size={15}/>Готово</button></div>:<div className="ms-write"><textarea ref={composer} rows={1} aria-label="Сообщение" placeholder="Написать сообщение…" maxLength={5000} disabled={unavailable||busy} value={body} onChange={event=>setBody(event.target.value)} onPaste={paste} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void send();}}}/></div>}
      <div className="ms-composer-tools"><input ref={fileInput} className="ms-file-input" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,audio/*" aria-label="Прикрепить файлы" disabled={busy||uploading||recording||voicePreparing||unavailable} onChange={event=>{const selected=Array.from(event.target.files||[]);event.target.value='';void addFiles(selected);}}/>
        <button type="button" className="ms-icon" title="Фото, видео или аудио" aria-label="Прикрепить фото, видео или аудио" disabled={busy||uploading||recording||voicePreparing||unavailable} onClick={()=>fileInput.current?.click()}><Paperclip size={20}/></button>
        <div className="ms-picker-wrap"><button type="button" className={'ms-icon ms-sticker-toggle'+(picker?' selected':'')} aria-label="Стикеры" aria-expanded={picker} disabled={busy||recording||voicePreparing||unavailable} onClick={()=>setPicker(!picker)}><Smile size={20}/></button>{picker&&<div className="ms-popover ms-sticker-picker"><strong>Добавить стикер</strong><div>{STICKERS.map(value=><button type="button" key={value} aria-label={`Стикер ${value}`} aria-pressed={symbol===value} onClick={()=>{setSymbol(symbol===value?'':value);setPicker(false);composer.current?.focus();}}>{value}</button>)}</div></div>}</div>
        <span className="ms-compose-help">{voicePreparing?<><LoaderCircle size={14} className="spin"/>Доступ к микрофону…</>:uploading?<><LoaderCircle size={14} className="spin"/>Загружаем вложение…</>:body.length>4500?`${body.length} / 5000`:'Enter — отправить · Shift+Enter — новая строка'}</span>
        {!recording&&<button type="button" className="ms-icon ms-microphone" aria-label="Записать голосовое" disabled={busy||uploading||voicePreparing||unavailable} onClick={()=>void startVoice()}><Mic size={20}/></button>}
        <button type="button" className="ms-send" aria-label="Отправить сообщение" disabled={busy||uploading||recording||voicePreparing||unavailable||!body.trim()&&!files.length&&!symbol} onClick={()=>void send()}>{busy?<LoaderCircle size={18} className="spin"/>:<Send size={18}/>}<span>Отправить</span></button>
      </div>
    </div>
  </div>;
}
