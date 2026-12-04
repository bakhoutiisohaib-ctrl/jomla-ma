'use strict'
const {consumePhoneStartupPermit}=require('../services/phoneStartupPermit')
async function main(){
 if(!(process.argv.length===3||process.argv.length===4&&process.argv[3]==='--hold')||!/^\/opt\/jomla-startup-lab-[A-Za-z0-9]+\/[a-z0-9-]+$/.test(process.argv[2]))throw Error('INVALID_LAB_PATH')
 const clock=await consumePhoneStartupPermit({directory:process.argv[2]})
 if(!Number.isSafeInteger(clock()))throw Error('CLOCK_FAILED')
 console.log('STARTUP_PERMIT_ACCEPTED')
 if(process.argv[3]==='--hold')setInterval(()=>{},1000)
}
main().catch(()=>{console.log('STARTUP_PERMIT_REFUSED');process.exitCode=1})
