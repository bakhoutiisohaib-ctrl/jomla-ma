'use strict'
// Closed pilot assembly; never mounted by default server. Provider code is
// supplied only on broker side. The generic pilot factory remains a test seam.
const {timingSafeEqual}=require('node:crypto')
const {createSmsIpcDelivery}=require('./smsIpc')
const {createPhonePilotRouter}=require('./phonePilotAuth')
function createPhoneIpcPilotRouter(options={}){
 const {socketPath,ipcKey,otpKey,cookieKey,abuseKey}=options
 if(![ipcKey,otpKey,cookieKey,abuseKey].every(k=>Buffer.isBuffer(k)&&k.length===32)||
    [otpKey,cookieKey,abuseKey].some(k=>timingSafeEqual(ipcKey,k))||
    Object.hasOwn(options,'deliver'))throw Error('PHONE_IPC_PILOT_CONFIG_INVALID')
 const deliver=createSmsIpcDelivery({socketPath,key:ipcKey})
 return createPhonePilotRouter({...options,deliver})
}
module.exports={createPhoneIpcPilotRouter}
