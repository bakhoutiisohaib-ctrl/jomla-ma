'use strict'
// Child process: actual application authentication with explicit synthetic keys.
process.once('message',async ({uri,secret,token,issue})=>{
 let mongoose
 try{
  if(!/^mongodb:\/\/127\.0\.0\.1:[0-9]+\/jomla_otp_restore_(source|unsafe|safe)$/.test(uri)||typeof secret!=='string'||!/^[a-f0-9]{96}$/.test(secret))throw Error('INVALID_FIXTURE')
  process.env.NODE_ENV='test';process.env.JWT_SECRET=secret
  mongoose=require('mongoose')
  const express=require('express'),request=require('supertest'),{authenticate}=require('../middleware/auth')
  await mongoose.connect(uri,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:3000})
  const app=express()
  app.set('trust proxy','loopback')
  app.get('/private',authenticate,(req,res)=>res.json({id:req.supplier.id}))
  let deliveries=0
  if(issue){
   if(!uri.endsWith('/jomla_otp_restore_safe')||issue.phone!=='+212600000002')throw Error('INVALID_FIXTURE')
   const {createPhonePilotRouter}=require('../services/phonePilotAuth'),{COLLECTION:C}=require('../services/phoneChallenges'),{COLLECTION:A}=require('../services/phoneAbuseGuard'),{COLLECTION:B}=require('../services/smsBudget'),{HEADER,headerValue}=require('../routes/phoneAuth')
   const db=mongoose.connection.db,origin='https://synthetic.example.test'
   let code
   app.use('/api/auth/phone',createPhonePilotRouter({collection:db.collection(C),abuseCollection:db.collection(A),budgetCollection:db.collection(B),maxMessages:5,deliver:async p=>{deliveries++;code=p.code;return {accepted:true}},otpKey:Buffer.from(issue.otpKey,'hex'),cookieKey:Buffer.from(issue.cookieKey,'hex'),abuseKey:Buffer.from(issue.abuseKey,'hex'),origin}))
   const post=(p,body)=>request(app).post('/api/auth/phone'+p).set('X-Forwarded-Proto','https').set('Origin',origin).set(HEADER,headerValue).send(body)
   const r=await post('/login/challenge',{phone:issue.phone})
   if(r.status!==200)throw Error('ISSUE_FAILED')
   const done=await post('/login/complete',{phone:issue.phone,id:r.body.id,code}).set('Cookie',r.headers['set-cookie'][0].split(';')[0])
   if(done.status!==200)throw Error('COMPLETE_FAILED')
   token=done.body.token
  }
  app.use((_e,_req,res,_next)=>res.status(503).json({code:'TEST_UNAVAILABLE'}))
  const r=await request(app).get('/private').set('Authorization','Bearer '+token)
  await mongoose.disconnect()
  const result={status:r.status,id:r.status===200?r.body.id:null}
  if(issue)result.deliveries=deliveries
  process.send(result,()=>process.disconnect())
 }catch{if(mongoose)await mongoose.disconnect().catch(()=>{});process.send({status:503,id:null},()=>process.disconnect())}
})
