import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {LanguageProvider} from '../../i18n/LanguageContext';
import {ExternalAuthPanel} from './ExternalAuthPanel';
import {externalRequest,externalProfile,loadGoogleIdentity} from './externalAuth';
import {setSession,getSessionToken} from '../../api/session';

jest.mock('./externalAuth',()=>({...jest.requireActual('./externalAuth'),externalRequest:jest.fn(),externalProfile:jest.fn(),loadGoogleIdentity:jest.fn()}));

const clientId='synthetic-security.apps.googleusercontent.com';
const accountId='a'.repeat(24),otherId='b'.repeat(24);
const credential='synthetic.header.signature',sessionA='session.old.signature',sessionB='session.new.signature';
const issued=()=>({id:'c'.repeat(43),nonce:'d'.repeat(43),expiresAt:new Date(Date.now()+60000).toISOString()});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const wrap=(props={})=>render(<LanguageProvider><ExternalAuthPanel method="google" googleClientId={clientId} {...props}/></LanguageProvider>);
let sdk,onLogin;
beforeEach(()=>{
 localStorage.clear();localStorage.setItem('jomla_lang','en');
 jest.resetAllMocks();onLogin=jest.fn();
 sdk={initialize:jest.fn(),renderButton:jest.fn(),cancel:jest.fn()};
 loadGoogleIdentity.mockResolvedValue(sdk);
});
async function begin(props={}){
 const challenge=issued();externalRequest.mockResolvedValueOnce(challenge);
 const view=wrap({onLogin,...props});
 if(props.intent==='link')fireEvent.change(screen.getByLabelText('Current password'),{target:{value:'Synthetic-only-password!'}});
 fireEvent.click(screen.getByRole('button',{name:'Continue to Google'}));
 await waitFor(()=>expect(sdk.renderButton).toHaveBeenCalledTimes(1));
 return {...view,challenge,callback:sdk.initialize.mock.calls[0][0].callback};
}
const prove=callback=>act(async()=>{callback({credential});await Promise.resolve()});

test('cancelled Google attempt cannot complete or create a session after delayed provider callback',async()=>{
 const {callback}=await begin();
 fireEvent.click(screen.getByRole('button',{name:'Cancel attempt'}));
 await prove(callback);
 expect(externalRequest).toHaveBeenCalledTimes(1);
 expect(sdk.cancel).toHaveBeenCalledTimes(1);
 expect(getSessionToken()).toBe('');expect(onLogin).not.toHaveBeenCalled();
 expect(screen.getByRole('button',{name:'Continue to Google'})).toBeEnabled();
});
test('account replacement fences late link callback and clears current password',async()=>{
 setSession(sessionA);
 const onLinked=jest.fn(),{callback}=await begin({intent:'link',accountId,onLinked});
 act(()=>setSession(sessionB));
 await prove(callback);
 expect(externalRequest).toHaveBeenCalledTimes(1);
 expect(onLinked).not.toHaveBeenCalled();
 expect(getSessionToken()).toBe(sessionB);
 expect(screen.getByLabelText('Current password')).toHaveValue('');
});
test('late successful login completion cannot replace a newer session',async()=>{
 const pending=deferred(),{callback}=await begin();
 externalRequest.mockReturnValueOnce(pending.promise);
 await prove(callback);
 expect(externalRequest).toHaveBeenCalledTimes(2);
 act(()=>setSession(sessionB));
 await act(async()=>{pending.resolve({account:{id:accountId,role:'buyer'},token:sessionA});await pending.promise});
 expect(externalProfile).not.toHaveBeenCalled();
 expect(getSessionToken()).toBe(sessionB);expect(onLogin).not.toHaveBeenCalled();
});
test('late profile response cannot replace a newer session',async()=>{
 const pending=deferred(),{callback}=await begin();
 externalRequest.mockResolvedValueOnce({account:{id:accountId,role:'buyer'},token:sessionA});
 externalProfile.mockReturnValueOnce(pending.promise);
 await prove(callback);
 await waitFor(()=>expect(externalProfile).toHaveBeenCalledTimes(1));
 act(()=>setSession(sessionB));
 await act(async()=>{pending.resolve({id:accountId,role:'buyer'});await pending.promise});
 expect(getSessionToken()).toBe(sessionB);expect(onLogin).not.toHaveBeenCalled();
});
test('mismatched account profile cannot establish a session',async()=>{
 const {callback}=await begin();
 externalRequest.mockResolvedValueOnce({account:{id:accountId,role:'buyer'},token:sessionA});
 externalProfile.mockResolvedValueOnce({id:otherId,role:'buyer'});
 await prove(callback);
 await screen.findByRole('alert');
 expect(getSessionToken()).toBe('');expect(onLogin).not.toHaveBeenCalled();
});
test('duplicate callbacks in flight send exactly one completion and establish only verified profile',async()=>{
 const pending=deferred(),{callback,challenge}=await begin();
 externalRequest.mockReturnValueOnce(pending.promise);
 externalProfile.mockResolvedValueOnce({id:accountId,role:'buyer'});
 await act(async()=>{callback({credential});callback({credential});await Promise.resolve()});
 expect(externalRequest).toHaveBeenCalledTimes(2);
 expect(externalRequest.mock.calls[1].slice(0,4)).toEqual(['google','login','complete',{id:challenge.id,token:credential}]);
 await act(async()=>{pending.resolve({account:{id:accountId,role:'buyer'},token:sessionA});await pending.promise});
 await waitFor(()=>expect(onLogin).toHaveBeenCalledTimes(1));
 expect(getSessionToken()).toBe(sessionA);
 expect(onLogin.mock.calls[0][0]).toMatchObject({_id:accountId,role:'buyer'});
});
test('late callback after unmount cannot complete login',async()=>{
 const {callback,unmount}=await begin();
 unmount();await prove(callback);
 expect(externalRequest).toHaveBeenCalledTimes(1);
 expect(onLogin).not.toHaveBeenCalled();expect(getSessionToken()).toBe('');
});
test('provider rejection is sanitized and email fallback remains available',async()=>{
 const {callback}=await begin();
 externalRequest.mockRejectedValueOnce(Object.assign(Error('PRIVATE_PROVIDER_DETAIL'),{status:401}));
 await prove(callback);
 await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Verification failed'));
 expect(screen.queryByText('PRIVATE_PROVIDER_DETAIL')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Continue to Google'})).toBeEnabled();
 expect(getSessionToken()).toBe('');
});
