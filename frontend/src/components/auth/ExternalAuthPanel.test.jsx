import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {LanguageProvider} from '../../i18n/LanguageContext';
import LoginPage from './LoginPage';
import {ExternalAuthPanel,ExternalLinkPanel} from './ExternalAuthPanel';
import {externalRequest,useExternalMethods,loadGoogleIdentity} from './externalAuth';
jest.mock('./externalAuth',()=>({...jest.requireActual('./externalAuth'),externalRequest:jest.fn(),externalProfile:jest.fn(),loadGoogleIdentity:jest.fn(),useExternalMethods:jest.fn()}));
const methods={phone:true,google:true,googleClientId:'example.apps.googleusercontent.com'};
const renderLang=component=>render(<LanguageProvider>{component}</LanguageProvider>);
const click=name=>fireEvent.click(screen.getByRole('button',{name}));
beforeEach(()=>{localStorage.clear();localStorage.setItem('jomla_lang','en');jest.resetAllMocks();useExternalMethods.mockReturnValue(methods);});
test('disabled methods preserve original email form',()=>{
 useExternalMethods.mockReturnValue({phone:false,google:false});
 renderLang(<LoginPage onLogin={jest.fn()} onBack={jest.fn()}/>);
 for(const name of ['Google','Apple','Microsoft']){
   expect(screen.getByRole('button',{name})).toBeDisabled();
   click(name);
 }
 expect(externalRequest).not.toHaveBeenCalled();
 expect(screen.getByRole('textbox')).toHaveAttribute('type','email');
 expect(screen.queryByRole('button',{name:'Phone'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Email'})).not.toBeInTheDocument();
 expect(screen.getByText(/External sign-in and phone unavailable. Use your email./)).toBeVisible();
 expect(loadGoogleIdentity).not.toHaveBeenCalled();
});
test('reference provider row uses only reviewed available methods without initiating requests',()=>{
 renderLang(<LoginPage onLogin={jest.fn()} onBack={jest.fn()}/>);
 expect(screen.getByRole('button',{name:'Email'})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByRole('button',{name:'Apple'})).toBeDisabled();expect(screen.getByRole('button',{name:'Microsoft'})).toBeDisabled();expect(screen.getByRole('status')).toHaveTextContent('Unavailable: Apple');
 click('Phone');expect(screen.getByLabelText('Mobile number')).toBeInTheDocument();
 click('Google');expect(screen.getByRole('button',{name:'Continue to Google'})).toBeInTheDocument();
 click('Email');expect(screen.getByRole('textbox')).toHaveAttribute('type','email');
 expect(externalRequest).not.toHaveBeenCalled();expect(loadGoogleIdentity).not.toHaveBeenCalled();
});
test('phone request unavailable is safely reported with email fallback',async()=>{
 externalRequest.mockRejectedValueOnce(Object.assign(Error('test only'),{status:503}));
 renderLang(<ExternalAuthPanel method="phone" onLogin={jest.fn()}/>);
 fireEvent.change(screen.getByLabelText('Mobile number'),{target:{value:'0600000000'}});
 click('Send verification code');
 await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Service unavailable'));
 expect(screen.queryByText('test only')).not.toBeInTheDocument();
});
test('staff and admin never see link panel',()=>{
 const {rerender}=renderLang(<ExternalLinkPanel account={{_id:'a'.repeat(24),role:'staff'}}/>);
 expect(screen.queryByRole('button',{name:'Phone'})).not.toBeInTheDocument();
 rerender(<LanguageProvider><ExternalLinkPanel account={{_id:'a'.repeat(24),role:'admin'}}/></LanguageProvider>);
 expect(screen.queryByRole('button',{name:'Google'})).not.toBeInTheDocument();
});

test('phone challenge displays code form and cancel returns to the initial form',async()=>{
 const challenge={id:'a'.repeat(43),expiresAt:new Date(Date.now()+60000).toISOString()};
 externalRequest.mockResolvedValueOnce(challenge);
 renderLang(<ExternalAuthPanel method="phone" onLogin={jest.fn()}/>);
 fireEvent.change(screen.getByLabelText('Mobile number'),{target:{value:'0600000000'}});
 click('Send verification code');
 await screen.findByLabelText('Verification code');
 expect(screen.getByRole('button',{name:'Verify'})).toBeDisabled();
 click('Cancel attempt');
 expect(screen.getByLabelText('Mobile number')).toBeInTheDocument();
 expect(externalRequest.mock.calls[0][5].aborted).toBe(true);
});
test('Google SDK uses the server nonce and is cancelled when the screen unmounts',async()=>{
 const sdk={initialize:jest.fn(),renderButton:jest.fn(),cancel:jest.fn()};
 const challenge={id:'a'.repeat(43),nonce:'b'.repeat(43),expiresAt:new Date(Date.now()+60000).toISOString()};
 externalRequest.mockResolvedValueOnce(challenge);loadGoogleIdentity.mockResolvedValueOnce(sdk);
 const view=renderLang(<ExternalAuthPanel method="google" googleClientId={methods.googleClientId} onLogin={jest.fn()}/>);
 expect(loadGoogleIdentity).not.toHaveBeenCalled();
 click('Continue to Google');
 await waitFor(()=>expect(sdk.renderButton).toHaveBeenCalledTimes(1));
 expect(sdk.initialize.mock.calls[0][0]).toMatchObject({nonce:challenge.nonce,client_id:methods.googleClientId,auto_select:false});
 view.unmount();
 expect(sdk.cancel).toHaveBeenCalledTimes(1);
 expect(externalRequest.mock.calls[0][5].aborted).toBe(true);
});
test('malformed server challenge never advances to code form',async()=>{
 externalRequest.mockResolvedValueOnce({id:'invalid',expiresAt:new Date(Date.now()+60000).toISOString()});
 renderLang(<ExternalAuthPanel method="phone" onLogin={jest.fn()}/>);
 fireEvent.change(screen.getByLabelText('Mobile number'),{target:{value:'0600000000'}});
 click('Send verification code');
 await screen.findByRole('alert');
 expect(screen.queryByLabelText('Verification code')).not.toBeInTheDocument();
});


test('login password control toggles visibility without changing the entered value',()=>{
 renderLang(<LoginPage onLogin={jest.fn()} onBack={jest.fn()}/>);
 const password=screen.getByLabelText('Password',{selector:'input'});
 fireEvent.change(password,{target:{value:'SyntheticOnly123!'}});
 click('Show password');expect(password).toHaveAttribute('type','text');expect(password).toHaveValue('SyntheticOnly123!');
 click('Hide password');expect(password).toHaveAttribute('type','password');expect(password).toHaveValue('SyntheticOnly123!');
 expect(externalRequest).not.toHaveBeenCalled();
});

test('no redundant method row when phone is unavailable; email return remains usable for selected Google',()=>{
 useExternalMethods.mockReturnValue({phone:false,google:true,googleClientId:'example.apps.googleusercontent.com'});
 renderLang(<LoginPage onLogin={jest.fn()} onBack={jest.fn()}/>);
 expect(screen.queryByRole('button',{name:'Email'})).not.toBeInTheDocument();
 expect(screen.getByRole('status')).toHaveTextContent('Phone');
 click('Google');
 expect(screen.getByRole('button',{name:'Continue to Google'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Phone'})).toBeDisabled();
 click('Email');
 expect(screen.getByRole('textbox')).toHaveAttribute('type','email');
 expect(screen.queryByRole('button',{name:'Email'})).not.toBeInTheDocument();
 expect(externalRequest).not.toHaveBeenCalled();
});

test.each([false,true])('A05 provider order and partial availability stay truthful in supplierPortal=%s',supplierPortal=>{
 useExternalMethods.mockReturnValue({phone:false,google:true,googleClientId:'example.apps.googleusercontent.com',apple:false,microsoft:true});
 renderLang(<LoginPage supplierPortal={supplierPortal} onLogin={jest.fn()} onBack={jest.fn()}/>);
 const buttons=[...document.querySelectorAll('.auth-reference-sso button')];
 expect(buttons.map(b=>b.textContent)).toEqual(['Google','Apple','Microsoft']);
 expect(buttons.map(b=>b.disabled)).toEqual([false,true,false]);
 expect(screen.getByRole('status')).toHaveTextContent('Unavailable: Apple');
 expect(screen.getByRole('status')).toHaveTextContent('Available external methods are for previously linked accounts.');
 expect(document.querySelector('.auth-card form').compareDocumentPosition(buttons[0])&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(buttons[1]);
 expect(externalRequest).not.toHaveBeenCalled();
 expect(loadGoogleIdentity).not.toHaveBeenCalled();
});
