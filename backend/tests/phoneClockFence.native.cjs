'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createPhoneClockFence,MAX_SKEW_MS}=require('../services/phoneClockFence')
function fixture(){
 let w=1700000000000,m=10000000000n
 const clock=createPhoneClockFence({wall:()=>w,monotonic:()=>m})
 return {clock,advance:(wall,mono=wall)=>{w+=wall;m+=BigInt(mono)*1000000n},wall:()=>w}
}
test('normal elapsed time and genuine day rollover',()=>{
 const f=fixture();assert.equal(f.clock(),f.wall());f.advance(86400000);assert.equal(f.clock(),f.wall())
})
test('equal millisecond samples and bounded positive drift',()=>{
 const f=fixture();f.clock();f.clock();f.advance(5000+MAX_SKEW_MS,5000);assert.equal(f.clock(),f.wall())
})
for(const [name,w,m] of [['backward 1 ms',-1,1],['day forward',86400000,1],['day backward',-86400000,1],['monotonic reversal',1,-1],['excess positive drift',2001,1000],['excess negative drift',1,1002]]){
 test(name+' latches until external recovery',()=>{
  const f=fixture();f.advance(w,m);assert.throws(f.clock,/PHONE_CLOCK_UNAVAILABLE/)
  f.advance(864000000);assert.throws(f.clock,/PHONE_CLOCK_UNAVAILABLE/)
 })
}
test('invalid startup inputs rejected',()=>{
 for(const wall of [()=>NaN,()=>0,()=>1.5,()=>{throw Error('private')}])assert.throws(()=>createPhoneClockFence({wall}),/PHONE_CLOCK_UNAVAILABLE/)
 assert.throws(()=>createPhoneClockFence({monotonic:()=>0}),/PHONE_CLOCK_UNAVAILABLE/)
})
test('source error sanitized and sticky',()=>{
 let good=true
 const clock=createPhoneClockFence({wall:()=>{if(!good)throw Error('private source error');return 1700000000000},monotonic:()=>0n})
 good=false;assert.throws(clock,{message:'PHONE_CLOCK_UNAVAILABLE',status:503});good=true;assert.throws(clock,/PHONE_CLOCK_UNAVAILABLE/)
})
test('cumulative drift cannot bypass anchor by small steps',()=>{
 const f=fixture()
 for(let i=0;i<10;i++){f.advance(1100,1000);f.clock()}
 f.advance(1100,1000);assert.throws(f.clock,/PHONE_CLOCK_UNAVAILABLE/)
})
