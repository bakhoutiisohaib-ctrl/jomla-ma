'use strict'
// Explicit closed-pilot assembly. Never mounted by the default server.
// Operator must establish trusted reference freshness, time and quiescence.
const mongoose=require('mongoose')
const {consumePhoneStartupPermitReceipt}=require('./phoneStartupPermit')
const {requireStartupReference}=require('./phoneStartupReference')
const {createPhoneIpcPilotRouter}=require('./phoneIpcPilotAuth')
const {COLLECTION:C}=require('./phoneChallenges')
const {COLLECTION:A}=require('./phoneAbuseGuard')
const {COLLECTION:B}=require('./smsBudget')
const KEYS=['startupDirectory','referenceDirectory','socketPath','ipcKey','otpKey','cookieKey','abuseKey','maxMessages','origin']
async function createAuthorizedPhoneIpcPilotRouter(options={}){
 if(!options||Object.keys(options).length!==KEYS.length||!KEYS.every(k=>Object.hasOwn(options,k)))throw Error('PHONE_AUTHORIZED_PILOT_CONFIG_INVALID')
 const {startupDirectory,referenceDirectory,...config}=options
 if(startupDirectory===referenceDirectory||mongoose.connection.readyState!==1||!mongoose.connection.db)throw Error('PHONE_AUTHORIZED_PILOT_CONFIG_INVALID')
 const db=mongoose.connection.db
 const receipt=await consumePhoneStartupPermitReceipt({directory:startupDirectory})
 await requireStartupReference({directory:referenceDirectory,db,permitId:receipt.permitId})
 await receipt.assertFresh()
 if(mongoose.connection.readyState!==1||mongoose.connection.db!==db)throw Error('PHONE_AUTHORIZED_PILOT_CONFIG_INVALID')
 return createPhoneIpcPilotRouter({...config,collection:db.collection(C),budgetCollection:db.collection(B),abuseCollection:db.collection(A),clock:receipt.clock})
}
module.exports={createAuthorizedPhoneIpcPilotRouter}
