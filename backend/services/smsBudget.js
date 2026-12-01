'use strict'
// Operator-provisioned, non-expiring pilot send budget. No creation, reset,
// refund, retry, or provider network implementation in this module.
const COLLECTION='phone_sms_budget_v1'
const BUDGET_ID='closed-pilot-v1'
const unavailable=()=>Object.assign(Error('SMS_DELIVERY_UNAVAILABLE'),{status:503})
const validLimit=n=>Number.isInteger(n)&&n>=1&&n<=1000
function createBudgetedSmsDelivery({collection,maxMessages,deliver}={}){
 if(collection?.collectionName!==COLLECTION||typeof collection.updateOne!=='function'||!validLimit(maxMessages)||typeof deliver!=='function')throw unavailable()
 return async function send({phone,code,signal}={}){
   if(typeof phone!=='string'||!/^\+212[67][0-9]{8}(?![\s\S])/.test(phone)||
      typeof code!=='string'||!/^[0-9]{6}(?![\s\S])/.test(code)||
      !(signal instanceof AbortSignal)||signal.aborted)throw unavailable()
   try{
     // Exact provisioned cap; all processes share this single atomic counter.
     // No upsert: deleted/missing/disabled/mismatched budget fails closed.
     const r=await collection.updateOne({_id:BUDGET_ID,version:1,enabled:true,maxMessages,
       used:{$type:'int',$gte:0,$lt:maxMessages}},{$inc:{used:1}},
       {upsert:false,writeConcern:{w:'majority',j:true},maxTimeMS:5000,collation:{locale:'simple'}})
     if(!r.acknowledged||r.matchedCount!==1||r.modifiedCount!==1||signal.aborted)throw unavailable()
     // Reservation is irreversible even when delivery times out or is ambiguous.
     const result=await deliver({phone,code,signal})
     if(signal.aborted||result?.accepted!==true)throw unavailable()
     return {accepted:true}
   }catch{throw unavailable()}
 }
}
module.exports={COLLECTION,BUDGET_ID,createBudgetedSmsDelivery}
