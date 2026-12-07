import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {webcrypto} from 'crypto';
import {TextEncoder} from 'util';
import {LanguageProvider} from '../../i18n/LanguageContext';
import {OidcStartPanel,OidcCompletePage} from './OidcAuthPanel';
import LoginPage from './LoginPage';
import {ExternalLinkPanel} from './ExternalAuthPanel';
import {externalRequest,externalProfile,useExternalMethods,parseExternalMethods} from './externalAuth';
import {validateOidcAuthorization,rememberOidcPending,readOidcPending,beginOidcAttempt,clearOidcPending,currentOidcAttempt} from './oidcNavigation';
import {getSessionToken,setSession,clearSession,OIDC_ATTEMPT_KEY} from '../../api/session';
jest.mock('./externalAuth',()=>({...jest.requireActual('./externalAuth'),externalRequest:jest.fn(),externalProfile:jest.fn(),useExternalMethods:jest.fn()}));
const id='a'.repeat(24),other='b'.repeat(24),token='fixture.header.signature';
const wrap=component=>render(<LanguageProvider>{component}</LanguageProvider>);
const click=name=>fireEvent.click(screen.getByRole('button',{name}));
function issued(provider='microsoft'){
 const u=new URL(provider==='apple'?'https://appleid.apple.com/auth/authorize':'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
 const fields={redirect_uri:location.origin+'/api/auth/oidc/'+provider+'/callback',response_type:'code',response_mode:provider==='apple'?'form_post':'query',state:'a'.repeat(43),nonce:'b'.repeat(43),...(provider==='microsoft'?{scope:'openid',code_challenge_method:'S256',code_challenge:'c'.repeat(43)}:{})};
 for(const [k,v] of Object.entries(fields))u.searchParams.set(k,v);
 return {authorizationUrl:u.href,expiresAt:new Date(Date.now()+60000).toISOString()};
}
beforeAll(()=>{Object.defineProperty(window.crypto,'subtle',{configurable:true,value:webcrypto.subtle});global.TextEncoder=TextEncoder});
beforeEach(()=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('jomla_lang','en');window.history.replaceState({},'','/login');jest.resetAllMocks();useExternalMethods.mockReturnValue({apple:true,microsoft:true})});
test('only boolean server capability enables new methods',()=>{
 expect(parseExternalMethods({apple:'true',microsoft:1})).toMatchObject({apple:false,microsoft:false});
 expect(parseExternalMethods({apple:true,microsoft:true})).toMatchObject({apple:true,microsoft:true});
 wrap(<LoginPage onBack={()=>{}}/>);click('Apple');expect(screen.getByRole('button',{name:'Continue to Apple'})).toBeVisible();click('Microsoft');expect(screen.getByRole('button',{name:'Continue to Microsoft'})).toBeVisible();expect(externalRequest).not.toHaveBeenCalled();
});
test.each(['apple','microsoft'])('begin %s validates destination and stores no credentials',async provider=>{
 const redirect=jest.fn();externalRequest.mockResolvedValueOnce(issued(provider));wrap(<OidcStartPanel method={provider} redirect={redirect}/>);
 click(provider==='apple'?'Continue to Apple':'Continue to Microsoft');await waitFor(()=>expect(redirect).toHaveBeenCalledTimes(1));
 expect(readOidcPending()).toMatchObject({provider,intent:'login',accountId:'',returnTo:''});
 expect(JSON.stringify(readOidcPending())).not.toContain('a'.repeat(43));
});
test.each(['https://evil.test/common/oauth2/v2.0/authorize','https://login.microsoftonline.com.evil.test/common/oauth2/v2.0/authorize','https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize'])('unapproved redirect refused %s',url=>{
 expect(()=>validateOidcAuthorization({...issued(),authorizationUrl:url},'microsoft',location.origin)).toThrow();
});
test('duplicate redirect and missing PKCE refused',()=>{
 let value=issued();const u=new URL(value.authorizationUrl);u.searchParams.append('redirect_uri','https://evil.test');expect(()=>validateOidcAuthorization({...value,authorizationUrl:u.href},'microsoft',location.origin)).toThrow();
 u.searchParams.delete('redirect_uri');u.searchParams.set('redirect_uri',location.origin+'/api/auth/oidc/microsoft/callback');u.searchParams.delete('code_challenge');expect(()=>validateOidcAuthorization({...value,authorizationUrl:u.href},'microsoft',location.origin)).toThrow();
});
async function prepare(intent='login',provider='microsoft'){
 await rememberOidcPending({provider,intent,accountId:intent==='link'?id:'',expiry:Date.now()+60000,token:getSessionToken(),search:'?returnTo=%2Fcart'});
 window.history.replaceState({},'','/auth/oidc/complete');
}
test('completion validates authoritative profile before adopting session and preserves safe return target',async()=>{
 await prepare();externalRequest.mockResolvedValueOnce({account:{id,role:'buyer'},token});externalProfile.mockResolvedValueOnce({_id:id,role:'buyer'});
 const onLogin=jest.fn();wrap(<OidcCompletePage onLogin={onLogin}/>);click('Continue Microsoft');
 await waitFor(()=>expect(onLogin).toHaveBeenCalledWith({_id:id,role:'buyer'},{returnSearch:'?returnTo=%2Fcart'}));
 expect(getSessionToken()).toBe(token);expect(readOidcPending()).toBeNull();
});
test('wrong profile cannot replace session',async()=>{
 await prepare();externalRequest.mockResolvedValueOnce({account:{id,role:'buyer'},token});externalProfile.mockResolvedValueOnce({_id:other,role:'buyer'});
 wrap(<OidcCompletePage/>);click('Continue Microsoft');await screen.findByText(/Cannot complete sign-in/);expect(getSessionToken()).toBe('');
});
test('changed session before completion refuses network',async()=>{
 await prepare();setSession(token);wrap(<OidcCompletePage/>);await screen.findByText(/Cannot complete sign-in/);expect(screen.queryByRole('button',{name:'Continue Microsoft'})).toBeNull();expect(externalRequest).not.toHaveBeenCalled();expect(getSessionToken()).toBe(token);
});
test('late profile after session replacement cannot overwrite it',async()=>{
 await prepare();let resolve;externalRequest.mockResolvedValueOnce({account:{id,role:'buyer'},token});externalProfile.mockReturnValueOnce(new Promise(r=>{resolve=r}));
 const onLogin=jest.fn();wrap(<OidcCompletePage onLogin={onLogin}/>);click('Continue Microsoft');await waitFor(()=>expect(externalProfile).toHaveBeenCalled());
 await act(async()=>{setSession('new.session.token');resolve({_id:id,role:'buyer'})});expect(onLogin).not.toHaveBeenCalled();expect(getSessionToken()).toBe('new.session.token');
});
test('link requires current account and password and does not replace session',async()=>{
 setSession(token);await prepare('link','apple');externalProfile.mockResolvedValueOnce({_id:id,role:'supplier'});externalRequest.mockResolvedValueOnce({id,provider:'apple',linked:true});
 wrap(<OidcCompletePage/>);fireEvent.change(screen.getByLabelText('Current password'),{target:{value:'fixture-password'}});click('Continue Apple');
 await waitFor(()=>expect(location.pathname).toBe('/supplier'));expect(externalRequest).toHaveBeenCalledWith('apple','link','complete',{password:'fixture-password'},token,expect.anything());expect(getSessionToken()).toBe(token);expect(readOidcPending()).toBeNull();
});
test('disabled capability denies completion even with valid pending metadata',async()=>{
 await prepare();useExternalMethods.mockReturnValue({microsoft:false});wrap(<OidcCompletePage/>);expect(screen.queryByRole('button',{name:'Continue Microsoft'})).toBeNull();expect(externalRequest).not.toHaveBeenCalled();
});
test('staff cannot access new link options',()=>{
 wrap(<ExternalLinkPanel account={{_id:id,role:'staff'}}/>);expect(screen.queryByRole('button',{name:'Apple'})).toBeNull();
});

test('superseded async begin cannot overwrite or clear a newer pending record',async()=>{
 let resolve;externalRequest.mockReturnValueOnce(new Promise(r=>{resolve=r}));
 const redirect=jest.fn(),view=wrap(<OidcStartPanel method="microsoft" redirect={redirect}/>);
 click('Continue to Microsoft');await waitFor(()=>expect(externalRequest).toHaveBeenCalledTimes(1));
 const old=localStorage.getItem(OIDC_ATTEMPT_KEY);view.unmount();
 const fresh=await rememberOidcPending({provider:'apple',intent:'login',expiry:Date.now()+60000,token:''});
 await act(async()=>resolve(issued('microsoft')));
 expect(readOidcPending()).toEqual(fresh);expect(redirect).not.toHaveBeenCalled();
 clearOidcPending(old,{invalidate:true});expect(readOidcPending()).toEqual(fresh);
});
test('superseded digest cannot publish stale metadata',async()=>{
 const old=beginOidcAttempt();
 const work=rememberOidcPending({provider:'microsoft',intent:'login',expiry:Date.now()+60000,token:'',attempt:old});
 const newer=beginOidcAttempt();
 await expect(work).rejects.toThrow('OIDC_SESSION_CHANGED');
 expect(currentOidcAttempt(newer)).toBe(true);expect(readOidcPending()).toBeNull();
});
test('same token restored after logout does not revive pending link',async()=>{
 setSession(token);await prepare('link','apple');clearSession();setSession(token);
 expect(readOidcPending()).toBeNull();wrap(<OidcCompletePage/>);
 expect(screen.queryByRole('button',{name:'Continue Apple'})).toBeNull();
});
test('another tab attempt invalidates visible complete form and late response',async()=>{
 await prepare();let resolve;externalRequest.mockReturnValueOnce(new Promise(r=>{resolve=r}));
 const onLogin=jest.fn();wrap(<OidcCompletePage onLogin={onLogin}/>);click('Continue Microsoft');
 await waitFor(()=>expect(externalRequest).toHaveBeenCalledTimes(1));
 let fresh;await act(async()=>{fresh=beginOidcAttempt();window.dispatchEvent(new Event('storage'));resolve({account:{id,role:'buyer'},token})});
 expect(currentOidcAttempt(fresh)).toBe(true);expect(onLogin).not.toHaveBeenCalled();expect(externalProfile).not.toHaveBeenCalled();
 expect(screen.queryByRole('button',{name:'Continue Microsoft'})).toBeNull();
});
test('cancel invalidates only its own pending attempt without network',async()=>{
 await prepare();const attempt=readOidcPending().attempt,onBack=jest.fn();wrap(<OidcCompletePage onBack={onBack}/>);
 click('Cancel');expect(onBack).toHaveBeenCalledTimes(1);expect(currentOidcAttempt(attempt)).toBe(false);expect(readOidcPending()).toBeNull();expect(externalRequest).not.toHaveBeenCalled();
});
