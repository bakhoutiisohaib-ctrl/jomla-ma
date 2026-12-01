'use strict'
// Synthetic mailbox is for isolated test codes only and inaccessible to API.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const {createAuthorizedSmsBroker}=require('./services/smsAuthorizedBroker')
async function main(){
 const root=__dirname,socketPath=process.argv[2]
 assert.equal(process.getuid(),61171)
 assert.match(root,/^\/opt\/jomla-otp-lab-[A-Za-z0-9]+$/)
 assert.match(socketPath,/^\/run\/jomla-otp-[a-f0-9]+-broker\/sms.sock$/)
 assert.throws(()=>fs.readdirSync(root+'/api-secrets'),e=>e.code==='EACCES'||e.code==='EPERM')
 const deliver=async({phone,code})=>{
  assert.match(phone,/^\+21260000000[1-5]$/);assert.match(code,/^[0-9]{6}$/)
  fs.writeFileSync(path.join(root,'mailbox','last.json'),JSON.stringify({phone,code}),{mode:0o600})
  console.log('SYNTHETIC_PROVIDER_CALL')
  return {accepted:true}
 }
 const broker=await createAuthorizedSmsBroker({startupDirectory:root+'/broker-startup',ledgerDirectory:root+'/ledger',socketPath,ipcKey:fs.readFileSync(root+'/ipc.key'),deliver})
 await broker.start()
 console.log('BROKER_READY')
 process.once('SIGTERM',async()=>{await broker.close();process.exit(0)})
}
main().catch(()=>{console.log('BROKER_REFUSED');process.exitCode=1})
