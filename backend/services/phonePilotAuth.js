'use strict'
// Explicit isolated pilot assembly. Never mounted by the default server.
// Delivery is supplied by a separately reviewed transport; no SDK or fallback.
const {timingSafeEqual}=require('node:crypto')
const {COLLECTION:CHALLENGES}=require('./phoneChallenges')
const {createBudgetedSmsDelivery}=require('./smsBudget')
const {createPhoneAbuseGuard}=require('./phoneAbuseGuard')
const {createPhoneAccountFlow}=require('./phoneAccountFlow')
const {createPhoneAuthRouter}=require('../routes/phoneAuth')
function createPhonePilotRouter({collection,budgetCollection,abuseCollection,maxMessages,deliver,otpKey,cookieKey,abuseKey,origin,clock=Date.now}={}){
 if(collection?.collectionName!==CHALLENGES||
    !Buffer.isBuffer(otpKey)||otpKey.length!==32||!Buffer.isBuffer(cookieKey)||cookieKey.length!==32||
    !Buffer.isBuffer(abuseKey)||abuseKey.length!==32||timingSafeEqual(otpKey,cookieKey)||timingSafeEqual(otpKey,abuseKey)||timingSafeEqual(cookieKey,abuseKey))throw Error('PHONE_PILOT_CONFIG_INVALID')
 const guard=createPhoneAbuseGuard({collection:abuseCollection,key:abuseKey,clock})
 const send=createBudgetedSmsDelivery({collection:budgetCollection,maxMessages,deliver})
 const flow=createPhoneAccountFlow({collection,key:otpKey,deliver:send,clock})
 return createPhoneAuthRouter({enabled:true,origin,flow,cookieKey,guard,clock})
}
module.exports={createPhonePilotRouter}
