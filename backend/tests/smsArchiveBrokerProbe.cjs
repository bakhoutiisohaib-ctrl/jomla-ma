'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const {consumePhoneStartupPermit}=require('./phoneStartupPermit')
const {createSmsIpcBroker}=require('./smsIpc')
const {createSmsBrokerBudget}=require('./smsBrokerBudget')
async function main(){
 const root=__dirname,socketPath=process.argv[2]
 assert.equal(process.getuid(),61171)
 assert.match(root,/^\/opt\/jomla-restore-lab-[A-Za-z0-9]+$/)
 assert.match(socketPath,/^\/run\/jomla-restore-[a-z0-9]+\/sms.sock$/)
 const clock=await consumePhoneStartupPermit({directory:root+'/startup'})
 const spend=createSmsBrokerBudget({directory:root+'/ledger',deliver:async()=>{console.log('SYNTHETIC_PROVIDER_CALL');return {accepted:true}}})
 const broker=createSmsIpcBroker({socketPath,key:fs.readFileSync(root+'/ipc.key'),deliver:async p=>{clock();return spend(p)}})
 await broker.start()
 console.log('BROKER_READY')
 process.once('SIGTERM',async()=>{await broker.close();process.exit(0)})
}
main().catch(()=>{console.log('BROKER_REFUSED');process.exitCode=1})
