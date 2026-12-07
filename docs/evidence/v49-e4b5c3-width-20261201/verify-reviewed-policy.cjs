'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {csp,assertReviewedBuild}=require('./reviewed-policy.cjs')
const build=process.argv[2];assert(build)
const checks=[]
function check(name,f){f();checks.push(name);console.log('PASS '+name)}
check('reviewed 16-file build accepted',()=>assert.equal(assertReviewedBuild(build),csp))
check('no broad script/style exception',()=>{assert(!/unsafe-inline|unsafe-eval|strict-dynamic|\*/.test(csp));assert(csp.includes("default-src 'none'"));assert(csp.includes("object-src 'none'"));assert(csp.includes("base-uri 'none'"));assert(csp.includes("frame-ancestors 'none'"))})
check('only exact GIS endpoints in relevant directives',()=>{const directives=Object.fromEntries(csp.split('; ').map(s=>{const [name,...values]=s.split(' ');return [name,values]}));assert.deepEqual(directives['script-src'],["'self'",'https://accounts.google.com/gsi/client']);assert.deepEqual(directives['frame-src'],['https://accounts.google.com/gsi/']);assert.deepEqual(directives['connect-src'],["'self'",'https://accounts.google.com/gsi/']);assert(directives['style-src-attr'].every(x=>x==="\x27unsafe-hashes\x27"||x==="\x27report-sample\x27"||/^'sha256-[A-Za-z0-9+/]{43}='$/.test(x)))})
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jomla-e4b5c3-lock-'))
try{
 const copy=path.join(root,'build');fs.cpSync(build,copy,{recursive:true})
 check('same bytes in independent copy accepted',()=>assert.equal(assertReviewedBuild(copy),csp))
 const html=path.join(copy,'index.html'),original=fs.readFileSync(html)
 check('changed index refused',()=>{fs.appendFileSync(html,'<!-- drift -->');assert.throws(()=>assertReviewedBuild(copy),/digest mismatch/);fs.writeFileSync(html,original)})
 const js=path.join(copy,'static/js/main.d49efe85.js'),saved=fs.readFileSync(js)
 check('changed JS refused even with same name',()=>{fs.appendFileSync(js,';');assert.throws(()=>assertReviewedBuild(copy),/digest mismatch/);fs.writeFileSync(js,saved)})
 check('unexpected asset refused',()=>{const x=path.join(copy,'extra.js');fs.writeFileSync(x,'');assert.throws(()=>assertReviewedBuild(copy),/unreviewed asset/);fs.unlinkSync(x)})
 check('missing asset refused',()=>{fs.unlinkSync(js);assert.throws(()=>assertReviewedBuild(copy),/missing reviewed asset/);fs.writeFileSync(js,saved)})
 check('unexpected directory refused',()=>{const x=path.join(copy,'unexpected');fs.mkdirSync(x);assert.throws(()=>assertReviewedBuild(copy),/unreviewed directory/);fs.rmdirSync(x)})
 check('junction refused',()=>{const x=path.join(copy,'linked');fs.symlinkSync(root,x,'junction');try{assert.throws(()=>assertReviewedBuild(copy),/symbolic link refused/)}finally{fs.unlinkSync(x)}})
 check('restored independent build accepted',()=>assert.equal(assertReviewedBuild(copy),csp))
}finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
assert(!fs.existsSync(root))
console.log(JSON.stringify({passed:checks.length,failed:0,cleanup:true,status:'PASS'}))
