'use strict'
// Explicit closed-pilot assembly. Never mounted by the default server.
// Operator must independently qualify restore lineage, time and quiescence.
const {consumePhoneStartupPermit}=require('./phoneStartupPermit')
const {createPhoneIpcPilotRouter}=require('./phoneIpcPilotAuth')
const KEYS=['startupDirectory','socketPath','ipcKey','otpKey','cookieKey','abuseKey','collection','budgetCollection','abuseCollection','maxMessages','origin']
async function createAuthorizedPhoneIpcPilotRouter(options={}){
 if(!options||Object.keys(options).length!==KEYS.length||!KEYS.every(k=>Object.hasOwn(options,k)))throw Error('PHONE_AUTHORIZED_PILOT_CONFIG_INVALID')
 const {startupDirectory,...config}=options
 const clock=await consumePhoneStartupPermit({directory:startupDirectory})
 return createPhoneIpcPilotRouter({...config,clock})
}
module.exports={createAuthorizedPhoneIpcPilotRouter}
