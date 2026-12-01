'use strict'
// Explicit isolated pilot assembly. Never mounted by the default server.
// Delivery is supplied by a separately reviewed transport; no SDK or fallback.
const {timingSafeEqual}=require('node:crypto')
const {COLLECTION:CHALLENGES}=require('./phoneChallenges')
const {createBudgetedSmsDelivery}=require('./smsBudget')
const {createPhoneAccountFlow}=require('./phoneAccountFlow')
const {createPhoneAuthRouter}=require('../routes/phoneAuth')
function createPhonePilotRouter({collection,budgetCollection,maxMessages,deliver,otpKey,cookieKey,origin,clock=Date.now}={}){
 if(collection?.collectionName!==CHALLENGES||
    !Buffer.isBuffer(otpKey)||otpKey.length!==32||!Buffer.isBuffer(cookieKey)||cookieKey.length!==32||
    timingSafeEqual(otpKey,cookieKey))throw Error('PHONE_PILOT_CONFIG_INVALID')
 const send=createBudgetedSmsDelivery({collection:budgetCollection,maxMessages,deliver})
 const flow=createPhoneAccountFlow({collection,key:otpKey,deliver:send,clock})
 return createPhoneAuthRouter({enabled:true,origin,flow,cookieKey,clock})
}
module.exports={createPhonePilotRouter}
