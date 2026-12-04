// Read-only operator check. No dotenv, no writes, no provider activation.
const {MongoClient}=require('mongodb')
const {inspectGoogleReadiness}=require('../services/googleReadiness')
async function run({uri,database}={}){
 if(typeof uri!=='string'||!uri||typeof database!=='string'||! /^[A-Za-z0-9_-]{1,64}(?![\s\S])/.test(database))throw Error('EXPLICIT_TARGET_REQUIRED')
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000,readPreference:'primary'})
 try{
   if(client.db().databaseName!==database)throw Error('DATABASE_MISMATCH')
   await client.connect()
   return await inspectGoogleReadiness(client.db(database))
 }finally{await client.close()}
}
if(require.main===module){
 const args=process.argv.slice(2)
 if(args.length!==2||args[0]!=='--check'){
   console.error('Usage: GOOGLE_READINESS_URI set privately; node scripts/googleReadiness.js --check CONFIRMED_DATABASE')
   process.exitCode=1
 }else run({uri:process.env.GOOGLE_READINESS_URI,database:args[1]}).then(r=>{
   console.log(JSON.stringify(r));if(r.status!=='DATABASE_CHECK_PASS')process.exitCode=2
 }).catch(()=>{console.error('GOOGLE_READINESS_CHECK_FAILED');process.exitCode=1})
}
module.exports={run}
