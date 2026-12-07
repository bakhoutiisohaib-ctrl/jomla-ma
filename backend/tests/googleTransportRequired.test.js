require('./helpers/pilotIsolation')
jest.mock('../services/googleKeyResolver',()=>{throw Error('DIRECT_GOOGLE_TRANSPORT_IMPORT_REFUSED')})
const {createGoogleAccountFlow}=require('../services/googleAccountFlow')
const clientId='synthetic.apps.googleusercontent.com'
const collection={}
test.each([undefined,null,{},'https://www.googleapis.com/oauth2/v3/certs',true])('missing or invalid explicit resolver is refused',resolveKey=>{
 expect(()=>createGoogleAccountFlow({collection,clientId,resolveKey})).toThrow('GOOGLE_ACCOUNT_FLOW_UNAVAILABLE')
})
test('explicit resolver accepted without importing direct network transport or resolving a key at construction',()=>{
 const resolveKey=jest.fn(async()=>null)
 const flow=createGoogleAccountFlow({collection,clientId,resolveKey})
 expect(Object.keys(flow).sort()).toEqual(['beginLink','beginLogin','completeLink','completeLogin'])
 expect(resolveKey).not.toHaveBeenCalled()
})
