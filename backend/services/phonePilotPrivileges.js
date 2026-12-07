'use strict'
// Collection-scoped role definition for the isolated OTP service only.
// Provisioning is external. MongoDB roles do not restrict individual fields
// or enforce monotonic updates; keep the independent broker spending fence.
const {COLLECTION:C}=require('./phoneChallenges')
const {COLLECTION:A}=require('./phoneAbuseGuard')
const {COLLECTION:B}=require('./smsBudget')
function phonePilotPrivileges(database){
 if(typeof database!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}(?![\s\S])/.test(database)||['admin','local','config'].includes(database.toLowerCase()))throw Error('PHONE_ROLE_DATABASE_INVALID')
 const entry=(collection,actions)=>({resource:{db:database,collection},actions})
 return [entry('',['listCollections']),entry('suppliers',['find','update','listIndexes']),entry('auditlogs',['find','insert','update']),entry('organizations',['find']),entry('memberships',['find']),entry(C,['find','insert','update','listIndexes']),entry(A,['find','insert','update','listIndexes']),entry(B,['find','update'])]
}
module.exports={phonePilotPrivileges}
