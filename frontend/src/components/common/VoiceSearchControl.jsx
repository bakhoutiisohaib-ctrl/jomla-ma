import {useEffect,useRef,useState} from 'react';
import AtlasDialog from './AtlasDialog';
import {MarketIcon} from './MarketLayout';
import {useTranslation} from '../../i18n/LanguageContext';
import {useLabels} from '../../i18n/useLabels';
import '../../styles/atlas-voice-search.css';

const MAX=120;
const locales={ar:'ar-MA',fr:'fr-MA',en:'en-US'};
const recognitionType=()=>window.SpeechRecognition||window.webkitSpeechRecognition;
const supported=()=>window.isSecureContext!==false&&typeof recognitionType()==='function';

export default function VoiceSearchControl({onUse}){
 const l=useLabels(),{lang}=useTranslation();
 const [open,setOpen]=useState(false),[draft,setDraft]=useState(''),[listening,setListening]=useState(false),[error,setError]=useState('');
 const current=useRef(null);
 function cancel(){
   const s=current.current;current.current=null;
   if(!s)return;
   clearTimeout(s.timer);
   s.r.onresult=s.r.onerror=s.r.onend=null;
   try{s.r.abort()}catch{}
 }
 useEffect(()=>{
   function hidden(){if(document.visibilityState==='hidden'){cancel();setListening(false);setOpen(false);setDraft('');}}
   document.addEventListener('visibilitychange',hidden);
   window.addEventListener('pagehide',hiddenPage);
   function hiddenPage(){cancel();setListening(false);setOpen(false);setDraft('');}
   return ()=>{cancel();document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',hiddenPage);};
 },[]);
 function close(){cancel();setListening(false);setOpen(false);setDraft('');setError('');}
 function start(){
   if(current.current||!supported())return;
   setError('');
   let r;
   try{const Recognition=recognitionType();r=new Recognition();}
   catch{setError('unavailable');return;}
   const s={r,timer:null};current.current=s;
   const finish=(code,text)=>{
     if(current.current!==s)return;
     cancel();setListening(false);
     if(text!==undefined)setDraft(text);
     if(code)setError(code);
   };
   try{
     r.lang=locales[lang]||locales.ar;r.continuous=false;r.interimResults=false;r.maxAlternatives=1;
     r.onresult=e=>{
       if(current.current!==s)return;
       const parts=[];
       for(let i=e.resultIndex||0;i<(e.results?.length||0);i++){
         const result=e.results[i];if(result?.isFinal&&typeof result[0]?.transcript==='string')parts.push(result[0].transcript);
       }
       if(parts.length){const text=parts.join(' ').trim().slice(0,MAX).trim();finish(text?'':'no-speech',text||undefined);}
     };
     r.onerror=e=>finish(['not-allowed','service-not-allowed'].includes(e.error)?'permission':e.error==='no-speech'?'no-speech':'unavailable');
     r.onend=()=>finish('no-speech');
     s.timer=setTimeout(()=>finish('timeout'),20000);
     setListening(true);r.start();
   }catch{finish('unavailable');}
 }
 const title=l('\u0627\u0644\u0628\u062d\u062b \u0627\u0644\u0635\u0648\u062a\u064a','Recherche vocale','Voice search');
 const messages={
   permission:l('\u0644\u0645 \u064a\u064f\u0633\u0645\u062d \u0628\u0627\u0644\u0645\u064a\u0643\u0631\u0648\u0641\u0648\u0646. \u064a\u0645\u0643\u0646\u0643 \u0627\u0644\u0628\u062d\u062b \u0628\u0627\u0644\u0643\u062a\u0627\u0628\u0629.','Microphone non autoris\u00e9. Vous pouvez saisir votre recherche.','Microphone permission denied. You can type your search.'),
   'no-speech':l('\u0644\u0645 \u0646\u062a\u0644\u0642 \u0646\u0635\u0627\u064b \u0648\u0627\u0636\u062d\u0627\u064b. \u062d\u0627\u0648\u0644 \u0645\u062c\u062f\u062f\u0627\u064b \u0623\u0648 \u0627\u0643\u062a\u0628.','Aucun texte reconnu. R\u00e9essayez ou saisissez votre recherche.','No speech recognized. Retry or type your search.'),
   timeout:l('\u0627\u0646\u062a\u0647\u062a \u0645\u0647\u0644\u0629 \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639. \u062d\u0627\u0648\u0644 \u0645\u062c\u062f\u062f\u0627\u064b \u0623\u0648 \u0627\u0643\u062a\u0628.','Temps d\u2019\u00e9coute \u00e9coul\u00e9. R\u00e9essayez ou saisissez votre recherche.','Listening timed out. Retry or type your search.'),
   unavailable:l('\u0627\u0644\u062a\u0639\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0635\u0648\u062a \u063a\u064a\u0631 \u0645\u062a\u0627\u062d \u062d\u0627\u0644\u064a\u0627\u064b. \u064a\u0645\u0643\u0646\u0643 \u0627\u0644\u0643\u062a\u0627\u0628\u0629.','Reconnaissance vocale indisponible. Vous pouvez saisir votre recherche.','Speech recognition unavailable. You can type your search.')
 };
 return <><button type="button" className="atlas-image-search atlas-voice-search" aria-label={title} title={title} onClick={()=>{setDraft('');setError('');setOpen(true)}}><MarketIcon name="mic"/></button>
 {open&&<AtlasDialog title={title} subtitle="Jomla.ma" onClose={close}>
   <div className="atlas-voice-dialog">
     <p>{l('\u0639\u0646\u062f \u0628\u062f\u0621 \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639 \u0642\u062f \u064a\u0639\u0627\u0644\u062c \u0627\u0644\u0645\u062a\u0635\u0641\u062d \u0635\u0648\u062a\u0643 \u0639\u0628\u0631 \u062e\u062f\u0645\u0629 \u062e\u0627\u0631\u062c\u064a\u0629. \u0644\u0627 \u062a\u0631\u0633\u0644 \u0627\u0644\u0645\u0646\u0635\u0629 \u062a\u0633\u062c\u064a\u0644\u0627\u064b \u0635\u0648\u062a\u064a\u0627\u064b \u0625\u0644\u0649 \u062e\u0627\u062f\u0645\u0647\u0627. \u0631\u0627\u062c\u0639 \u0627\u0644\u0646\u0635 \u0642\u0628\u0644 \u0627\u0644\u0628\u062d\u062b.','Au d\u00e9marrage, le navigateur peut traiter votre voix via un service externe. Jomla ne transmet pas d\u2019enregistrement audio \u00e0 son serveur. Relisez le texte avant la recherche.','When listening starts, your browser may process audio using an external service. Jomla does not send audio recordings to its server. Review the text before searching.')}</p>
     {!supported()&&<p role="status">{messages.unavailable}</p>}
     {supported()&&<button type="button" onClick={listening?()=>{cancel();setListening(false);}:start}>{listening?l('\u0625\u064a\u0642\u0627\u0641 \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639','Arr\u00eater l\u2019\u00e9coute','Stop listening'):l('\u0628\u062f\u0621 \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639','D\u00e9marrer l\u2019\u00e9coute','Start listening')}</button>}
     {listening&&<p role="status">{l('\u062c\u0627\u0631\u064a \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639\u2026','\u00c9coute en cours\u2026','Listening\u2026')}</p>}
     {error&&<p role="alert">{messages[error]}</p>}
     <label>{l('\u0646\u0635 \u0627\u0644\u0628\u062d\u062b','Texte de recherche','Search text')}<input value={draft} maxLength={MAX} disabled={listening} onChange={e=>setDraft(e.target.value.slice(0,MAX))} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/></label>
     <button type="button" className="primary" disabled={listening||!draft.trim()} onClick={()=>{const text=draft.trim();close();onUse(text);}}>{l('\u0627\u0633\u062a\u062e\u062f\u0627\u0645 \u0627\u0644\u0646\u0635','Utiliser le texte','Use text')}</button>
   </div>
 </AtlasDialog>}</>;
}
