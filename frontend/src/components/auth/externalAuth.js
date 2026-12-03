import {useEffect,useState} from 'react';

const disabled=Object.freeze({phone:false,google:false,apple:false,microsoft:false});
const clientPattern=/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com(?![\s\S])/;
export function parseExternalMethods(value){
 const google=value?.google===true&&typeof value.googleClientId==='string'&&clientPattern.test(value.googleClientId);
 return {phone:value?.phone===true,apple:value?.apple===true,microsoft:value?.microsoft===true,google,googleClientId:google?value.googleClientId:undefined};
}
async function jsonRequest(path,{body,token,signal}={}){
 if(window.location.protocol!=='https:')throw Object.assign(new Error('AUTH_UNAVAILABLE'),{status:503});
 const response=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal,
 headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(path.startsWith('/api/auth/oidc/')?{'X-Jomla-Auth-Intent':'oidc-v1'}:path.startsWith('/api/auth/phone/')?{'X-Jomla-Auth-Intent':'phone-v1'}:path.startsWith('/api/auth/google/')?{'X-Jomla-Auth-Intent':'google-v1'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!response.ok)throw Object.assign(new Error('AUTH_REQUEST_FAILED'),{status:response.status});
 return response.json();
}
export function externalRequest(method,intent,step,body,token,signal){
 if(['apple','microsoft'].includes(method)){
  if(!['login','link'].includes(intent)||!['begin','complete'].includes(step)||(intent==='link'&&!token))throw new Error('AUTH_REQUEST_INVALID');
  return jsonRequest('/api/auth/oidc/'+method+'/'+intent+'/'+step,{body,token:intent==='link'?token:undefined,signal});
 }
 if(!['phone','google'].includes(method)||!['login','link'].includes(intent)||!['challenge','complete'].includes(step)||(intent==='link'&&!token))throw new Error('AUTH_REQUEST_INVALID');
 return jsonRequest('/api/auth/'+method+'/'+intent+'/'+step,{body,token:intent==='link'?token:undefined,signal});
}
export function externalProfile(token,signal){return jsonRequest('/api/suppliers/me/profile',{token,signal});}
export function useExternalMethods(){
 const [methods,setMethods]=useState(disabled);
 useEffect(()=>{
   if(window.location.protocol!=='https:')return;
   const controller=new AbortController();
   jsonRequest('/api/auth/methods',{signal:controller.signal}).then(value=>{if(!controller.signal.aborted)setMethods(parseExternalMethods(value));}).catch(()=>{});
   return ()=>controller.abort();
 },[]);
 return methods;
}
let loading;
function sdk(){const id=window.google?.accounts?.id;return typeof id?.initialize==='function'&&typeof id?.renderButton==='function'?id:null;}
export function loadGoogleIdentity(){
 if(sdk())return Promise.resolve(sdk());
 if(loading)return loading;
 loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   let timer;
   function finish(ok){clearTimeout(timer);script.onload=null;script.onerror=null;if(ok&&sdk())resolve(sdk());else{script.remove();reject(new Error('GOOGLE_SDK_UNAVAILABLE'));}}
   script.src='https://accounts.google.com/gsi/client';script.async=true;script.referrerPolicy='no-referrer';
   script.onload=()=>finish(true);script.onerror=()=>finish(false);timer=setTimeout(()=>finish(false),12000);
   document.head.appendChild(script);
 }).catch(error=>{loading=undefined;throw error;});
 return loading;
}
