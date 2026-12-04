const {generateKeyPairSync,randomBytes,sign:cryptoSign}=require('node:crypto')
const jwt=require('jsonwebtoken')
const {createGoogleVerifier}=require('../services/googleIdentityVerifier')
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'}
const clientId='synthetic-client.apps.googleusercontent.com',now=1780000000,nonce=randomBytes(32).toString('base64url')
const claims={iss:'https://accounts.google.com',aud:clientId,sub:'stable-subject',iat:now-10,exp:now+3600,nonce}
const sign=(extra={},options={})=>{
 // Sign JSON bytes directly for deliberately malformed/missing registered claims.
 // jsonwebtoken.sign otherwise rejects them or inserts iat before verifier runs.
 const header={alg:'RS256',typ:'JWT',kid:jwk.kid,...options.header}
 const input=Buffer.from(JSON.stringify(header)).toString('base64url')+'.'+Buffer.from(JSON.stringify({...claims,...extra})).toString('base64url')
 return input+'.'+cryptoSign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url')
}
const make=(resolveKey=async()=>jwk)=>createGoogleVerifier({clientId,resolveKey,clock:()=>now})
test('real RSA signature and exact stable subject, no trust in email or role',async()=>{
 const proof=await make()(sign({email:'person@example.test',email_verified:true,role:'admin'}),nonce)
 expect(proof).toEqual({provider:'google',subject:'stable-subject'})
 expect(Object.isFrozen(proof)).toBe(true)
})
test('alternate Google issuer is supported',async()=>expect(make()(sign({iss:'accounts.google.com'}),nonce)).resolves.toMatchObject({provider:'google'}))
test.each([
 {iss:'https://attacker.test'},{aud:'other.apps.googleusercontent.com'},{aud:[clientId,'other']},{azp:'other'},
 {exp:now},{exp:undefined},{exp:'1780003600'},{iat:undefined},{iat:'1780000000'},{iat:now+31},{iat:now-301},{exp:now+10000},{nbf:now+1},
 {sub:''},{sub:'x\n'},{sub:123},{nonce:undefined},{nonce:randomBytes(32).toString('base64url')}
])('invalid signed claims rejected %p',async extra=>expect(make()(sign(extra),nonce)).rejects.toMatchObject({status:401}))
test('wrong signature rejected',async()=>{
 const other=generateKeyPairSync('rsa',{modulusLength:2048})
 const token=jwt.sign(claims,other.privateKey,{algorithm:'RS256',keyid:jwk.kid})
 await expect(make()(token,nonce)).rejects.toMatchObject({status:401})
})
test('HS256, unsigned token and attacker-controlled key URL rejected before key lookup',async()=>{
 const lookup=jest.fn(async()=>jwk),verify=make(lookup)
 const tokens=[jwt.sign(claims,'secret',{algorithm:'HS256',keyid:jwk.kid}),jwt.sign(claims,null,{algorithm:'none'}),sign({},{header:{jku:'https://attacker.test/key'}})]
 for(const token of tokens)await expect(verify(token,nonce)).rejects.toMatchObject({status:401})
 expect(lookup).not.toHaveBeenCalled()
})
test('unknown key, unavailable source and wrong key metadata fail closed',async()=>{
 await expect(make(async()=>null)(sign(),nonce)).rejects.toMatchObject({status:401})
 await expect(make(async()=>{throw Error('private transport error')})(sign(),nonce)).rejects.toMatchObject({status:503,message:'GOOGLE_PROOF_UNAVAILABLE'})
 await expect(make(async()=>({...jwk,kid:'different'}))(sign(),nonce)).rejects.toMatchObject({status:503})
})
test('malformed token or nonce and absent configuration rejected',async()=>{
 for(const token of [null,'a.b.c','x'.repeat(17000)])await expect(make()(token,nonce)).rejects.toMatchObject({status:401})
 await expect(make()(sign(),'short')).rejects.toMatchObject({status:401})
 expect(()=>createGoogleVerifier()).toThrow('GOOGLE_PROOF_UNAVAILABLE')
})
