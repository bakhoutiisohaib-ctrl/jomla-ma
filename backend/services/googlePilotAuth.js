// Explicit assembly for an isolated Google pilot only. Not imported by server.js.
const {timingSafeEqual}=require('node:crypto')
const {createGoogleKeyIpcResolver}=require('./googleKeyIpc')
const {createGoogleAccountFlow}=require('./googleAccountFlow')
const {createGoogleAuthRouter}=require('../routes/googleAuth')
function createGooglePilotRouter({collection,clientId,origin,socketPath,ipcKey,cookieKey,clock=Date.now}={}){
 if(!Buffer.isBuffer(ipcKey)||ipcKey.length!==32||!Buffer.isBuffer(cookieKey)||cookieKey.length!==32||timingSafeEqual(ipcKey,cookieKey))throw Error('GOOGLE_PILOT_CONFIG_INVALID')
 // No caller-supplied key resolver, default transport or direct-network fallback.
 const resolveKey=createGoogleKeyIpcResolver({socketPath,key:ipcKey})
 const flow=createGoogleAccountFlow({collection,clientId,resolveKey,clock})
 return createGoogleAuthRouter({enabled:true,origin,flow,cookieKey,clock})
}
module.exports={createGooglePilotRouter}
