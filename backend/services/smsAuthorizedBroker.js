'use strict'
// Explicit isolated broker assembly. No default transport or live provider.
const {consumePhoneStartupPermit}=require('./phoneStartupPermit')
const {createSmsBrokerBudget}=require('./smsBrokerBudget')
const {createSmsIpcBroker}=require('./smsIpc')
const KEYS=['startupDirectory','ledgerDirectory','socketPath','ipcKey','deliver']
async function createAuthorizedSmsBroker(options={}){
 if(!options||Object.keys(options).length!==KEYS.length||!KEYS.every(k=>Object.hasOwn(options,k))||typeof options.deliver!=='function')throw Error('SMS_AUTHORIZED_BROKER_CONFIG_INVALID')
 const {startupDirectory,ledgerDirectory,socketPath,ipcKey,deliver}=options
 const clock=await consumePhoneStartupPermit({directory:startupDirectory})
 const spend=createSmsBrokerBudget({directory:ledgerDirectory,deliver:async p=>{clock();return deliver(p)}})
 return createSmsIpcBroker({socketPath,key:ipcKey,deliver:async p=>{clock();return spend(p)}})
}
module.exports={createAuthorizedSmsBroker}
