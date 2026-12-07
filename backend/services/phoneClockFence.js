'use strict'
// Unwired closed-pilot candidate. A verified start-time anchor and independent
// restore/restart authorization are operational prerequisites, not supplied here.
const {hrtime}=require('node:process')
const MAX_SKEW_MS=1000
const MAX_TIME=8640000000000000-3*86400000
const unavailable=()=>Object.assign(Error('PHONE_CLOCK_UNAVAILABLE'),{status:503})
function createPhoneClockFence({wall=Date.now,monotonic=()=>hrtime.bigint()}={}){
 if(typeof wall!=='function'||typeof monotonic!=='function')throw unavailable()
 const valid=t=>Number.isSafeInteger(t)&&t>0&&t<=MAX_TIME
 let initialWall,initialMono
 try{
   initialMono=monotonic();initialWall=wall()
   if(typeof initialMono!=='bigint'||initialMono<0n||!valid(initialWall))throw unavailable()
 }catch{throw unavailable()}
 let lastWall=initialWall,lastMono=initialMono,latched=false
 return function clock(){
   if(latched)throw unavailable()
   try{
     const m=monotonic(),w=wall()
     if(typeof m!=='bigint'||m<lastMono||!valid(w)||w<lastWall)throw unavailable()
     const expected=BigInt(initialWall)+(m-initialMono)/1000000n
     const difference=BigInt(w)-expected
     if(difference>BigInt(MAX_SKEW_MS)||difference< -BigInt(MAX_SKEW_MS))throw unavailable()
     lastMono=m;lastWall=w
     return w
   }catch{latched=true;throw unavailable()}
 }
}
module.exports={MAX_SKEW_MS,createPhoneClockFence}
