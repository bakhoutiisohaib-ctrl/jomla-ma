'use strict'
// Explicit read-only operator tool; use separately authorized read-only credentials.
const {MongoClient}=require('mongodb')
const {inspectPhoneReadiness}=require('../services/phoneReadiness')
async function run({uri,database,maxMessages}={}){
 if(typeof uri!=='string'||!uri||typeof database!=='string'||!/^[A-Za-z0-9_-]{1,64}(?![\s\S])/.test(database)||!Number.isInteger(maxMessages)||maxMessages<1||maxMessages>1000)throw Error('EXPLICIT_TARGET_REQUIRED')
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000,readPreference:'primary'})
 try{
   if(client.db().databaseName!==database)throw Error('DATABASE_MISMATCH')
   await client.connect()
   return await inspectPhoneReadiness(client.db(database),{maxMessages})
 }finally{await client.close()}
}
if(require.main===module){
 const [flag,database,cap,...extra]=process.argv.slice(2)
 if(flag!=='--check'||extra.length||!cap||!/^[1-9][0-9]{0,3}$/.test(cap)){
   console.error('Usage: PHONE_READINESS_URI set privately; node scripts/phoneReadiness.js --check CONFIRMED_DATABASE CAP')
   process.exitCode=1
 }else run({uri:process.env.PHONE_READINESS_URI,database,maxMessages:Number(cap)}).then(r=>{
   console.log(JSON.stringify(r));if(r.status!=='DATABASE_CHECK_PASS')process.exitCode=2
 }).catch(()=>{console.error('PHONE_READINESS_CHECK_FAILED');process.exitCode=1})
}
module.exports={run}
