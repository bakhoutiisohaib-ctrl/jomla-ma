'use strict'
// Evidence-only candidate, never installed in Caddy or application runtime.
// Exact policy previously exercised in E4B.5B.1; no automatic hash learning.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const csp="default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; style-src 'self' https://accounts.google.com/gsi/style; style-src-elem 'self' https://accounts.google.com/gsi/style https://fonts.googleapis.com/css2 'sha256-88QphsXJQwxKP9xXR175ZSMzpaq6Swzj9u3QQ+G2Wig=' 'sha256-go0tsiVkV6dJ/7yya/cL6eGC/iZB/r3VAiyXHaSCZzI='; style-src-attr 'unsafe-hashes' 'report-sample' 'sha256-mGh7ZQI8JMOCxHUgh6skANx5HsMr9wkj6yfOgmlKtPU=' 'sha256-0XbXxDziHuSSx+6TUE+FAaDsbSyh3wmRLaFKB5hZFbI=' 'sha256-dn7F3tuZ9QtRHlbQBa/waqaJ20gyD+/cJF4orS0FrXc=' 'sha256-qhuPdMIyitsie5l+rVqi1rLMM5kKX8GH2i6ece7IvkY='; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; manifest-src 'self'; media-src 'self' blob:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'"
const approved=Object.freeze({
  "asset-manifest.json": "BE5EB9084515CE205A189DECDC0261DB1CFDC14A478CB27A1C2A71D0AA2C0566",
  "atlas-category-craft.svg": "9CBCC2BF28BDC451010EC8056F86C88F94773E969C5C8D88B001B0DBA86BD5EF",
  "atlas-category-home.svg": "E6094C6FD03CE6FF6BEF5754E31CF88F267A3DAF07B59EC6F74786FA9062AE60",
  "atlas-category-textile.svg": "250FD4F8D18DC53D9D49C89B7A94C5ECC9A3E4FA60C0E9C18B02D77BA676D67F",
  "atlas-hero.svg": "C63A05C6687D5F214B7E7C54A7F7922BE1058DED406931AFDDEE6C6511B1DE90",
  "atlas-trade-home.webp": "FF24623D6EE052B78705A93149B075DF57A2C595DA889F18FFBD73AC46A75768",
  "favicon.ico": "3D10F7DA6C603178340081668C4AC5B3AE9743CA9A262AB0FCD312FBB9F48BDD",
  "index.html": "7393D9665C24D301C2AA03E6A5FB6195DE4C058D079DCC3368906CAAC7625F70",
  "logo192.png": "C386396EC70DB3608075B5FBFAAC4AB1CCAA86BA05A68AB393EC551EB66C3E00",
  "logo512.png": "9EA4F4DA7050C0CC408926F6A39C253624E9BABB1D43C7977CD821445A60B461",
  "manifest.json": "33FDB99CC2CD3AD8E1815B18B7005EB3F58048990D80EE7C73AED28AB69A4E19",
  "robots.txt": "E5AB0D231EEB01B4A982D1C79A6729CAC9797AD15A69247E4F28BA6AFC149B4C",
  "static/css/main.8ac26b65.css": "E199A00DF92AB3BC4291BBD8B1B1AC3AECF7EEEDC68BA11977058AC91F3BF1CE",
  "static/js/746.0ac66023.chunk.js": "EC6109BF3F2498FDC3AE68D7C6246930676E319EB30C09BFBF39A41438DE6374",
  "static/js/main.9fcf4fe4.js": "DA127EB18873A827B951FF747C0647A5A9B78936E9B1F4A65945D0E3866DFA1A",
  "static/js/main.9fcf4fe4.js.LICENSE.txt": "FCD44EAA24992E4F238A50DC8AB77D8B2052E6C8006C8AEF3187F764CF55406D"
})
function assertReviewedBuild(root){
  assert.equal(typeof root,'string')
  assert(fs.lstatSync(root).isDirectory()&&!fs.lstatSync(root).isSymbolicLink(),'build root must be a real directory')
  const found=[]
  function scan(dir,prefix=''){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const rel=prefix+entry.name,full=path.join(dir,entry.name)
      assert(!entry.isSymbolicLink(),'symbolic link refused: '+rel)
      if(entry.isDirectory()){assert(Object.keys(approved).some(key=>key.startsWith(rel+'/')),'unreviewed directory: '+rel);scan(full,rel+'/');continue}
      assert(entry.isFile()&&Object.hasOwn(approved,rel),'unreviewed asset: '+rel)
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').toUpperCase(),approved[rel],'asset digest mismatch: '+rel)
      found.push(rel)
    }
  }
  scan(root)
  assert.deepEqual(found.sort(),Object.keys(approved).sort(),'missing reviewed asset')
  return csp
}
module.exports={csp,assertReviewedBuild}
