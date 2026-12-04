import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RegisterPage from './RegisterPage';
import { LanguageProvider } from '../../i18n/LanguageContext';
import { apiRequest } from '../../api/config';
import BuyerContactGate from './BuyerContactGate';
import { setSession } from '../../api/session';
jest.mock('../../api/config', () => ({ apiRequest: jest.fn() }));
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });
test('minimal buyer registration checks confirmation and offers browsing without contact details', async () => {
  const done = jest.fn();
  render(<LanguageProvider><RegisterPage onRegister={done} onBack={jest.fn()} /></LanguageProvider>);
  expect(screen.queryByLabelText('الاسم')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('الهاتف')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), { target: { value: 'minimal@example.test' } });
  fireEvent.change(screen.getByLabelText('كلمة المرور (8 أحرف على الأقل)'), { target: { value: 'Synthetic-Only123!' } });
  fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), { target: { value: 'Different123!' } });
  fireEvent.submit(screen.getByRole('button', { name: 'إنشاء الحساب' }).closest('form'));
  expect(apiRequest).not.toHaveBeenCalled(); expect(screen.getByRole('alert')).toHaveTextContent('غير متطابقتين');
  apiRequest.mockResolvedValue({ token: 'synthetic', supplier: { id: 'test-buyer', role: 'buyer', profilePending: true } });
  fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), { target: { value: 'Synthetic-Only123!' } });
  fireEvent.submit(screen.getByRole('button', { name: 'إنشاء الحساب' }).closest('form'));
  await screen.findByRole('button', { name: /استمر للتصفح/ });
  expect(done).not.toHaveBeenCalled();
  expect(apiRequest.mock.calls[0][1].body).not.toHaveProperty('name');
  fireEvent.click(screen.getByRole('button', { name: /استمر للتصفح/ }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(expect.objectContaining({ profilePending: true }), { browse: true }));
});
test('first-quote contact gate keeps the request blocked on save failure and releases after persisted completion', async () => {
  setSession('synthetic-contact-session');
  const user = { id: 'contact-buyer', role: 'buyer', name: 'مشتري جديد', profilePending: true };
  apiRequest.mockResolvedValueOnce(user).mockRejectedValueOnce(new Error('Synthetic save failure')).mockResolvedValueOnce({ supplier: { ...user, name: 'Test buyer', city: 'Rabat', phone: '+212600000001', profilePending: false } });
  render(<LanguageProvider><BuyerContactGate user={user} token="synthetic-contact-session" onClose={jest.fn()}>{() => <p>Quote form ready</p>}</BuyerContactGate></LanguageProvider>);
  await screen.findByLabelText('الاسم'); expect(screen.queryByText('Quote form ready')).not.toBeInTheDocument();
  for (const [label, value] of [['الاسم', 'Test buyer'], ['المدينة', 'Rabat'], ['هاتف التواصل', '+212600000001']]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.submit(screen.getByLabelText('الاسم').closest('form'));
  await screen.findByText('Synthetic save failure'); expect(screen.queryByText('Quote form ready')).not.toBeInTheDocument();
  fireEvent.submit(screen.getByLabelText('الاسم').closest('form'));
  await screen.findByText('Quote form ready');
  expect(apiRequest.mock.calls[2][1].body).toEqual({ name: 'Test buyer', city: 'Rabat', phone: '+212600000001' });
});

function fillRegistration() {
  fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), { target: { value: 'minimal@example.test' } });
  for (const name of ['كلمة المرور (8 أحرف على الأقل)', 'تأكيد كلمة المرور']) {
    fireEvent.change(screen.getByLabelText(name), { target: { value: 'Synthetic-Only123!' } });
  }
  return screen.getByRole('button', { name: 'إنشاء الحساب' }).closest('form');
}

test('registration is single-flight and a response after leaving does not replace the current session', async () => {
  let finish;
  const done = jest.fn();
  apiRequest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<LanguageProvider><RegisterPage onRegister={done} onBack={jest.fn()} /></LanguageProvider>);
  const form = fillRegistration();
  fireEvent.submit(form); fireEvent.submit(form);
  expect(apiRequest).toHaveBeenCalledTimes(1);
  const signal = apiRequest.mock.calls[0][1].signal;
  view.unmount();
  setSession('replacement-session');
  await act(async () => finish({ token:'old-registration', supplier:{id:'old',role:'buyer',profilePending:true} }));
  expect(signal.aborted).toBe(true);
  expect(localStorage.getItem('supplierToken')).toBe('replacement-session');
  expect(done).not.toHaveBeenCalled();
});

test('registration confirmation cannot open a previous account after the session changes', async () => {
  apiRequest.mockResolvedValueOnce({token:'created-session',supplier:{id:'created',role:'buyer',profilePending:true}});
  const done=jest.fn();
  render(<LanguageProvider><RegisterPage onRegister={done} onBack={jest.fn()} /></LanguageProvider>);
  fireEvent.submit(fillRegistration());
  await screen.findByRole('button',{name:/استمر للتصفح/});
  act(()=>setSession('replacement-session'));
  expect(await screen.findByRole('heading',{name:'تغيرت الجلسة'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/استمر للتصفح/})).not.toBeInTheDocument();
  expect(done).not.toHaveBeenCalled();
});

const pendingBuyer={id:'contact-buyer',role:'buyer',name:'New buyer',profilePending:true};
test('contact lookup failure is retryable and a different profile never unlocks the request', async () => {
  setSession('contact-session');
  apiRequest.mockRejectedValueOnce(new Error('Synthetic lookup failure'))
    .mockResolvedValueOnce({...pendingBuyer,id:'different',profilePending:false})
    .mockResolvedValueOnce(pendingBuyer);
  render(<LanguageProvider><BuyerContactGate user={pendingBuyer} token="contact-session" onClose={jest.fn()}>{()=> <p>Quote form ready</p>}</BuyerContactGate></LanguageProvider>);
  await screen.findByText('Synthetic lookup failure');
  fireEvent.click(screen.getByRole('button',{name:'إعادة تحميل الحساب'}));
  await screen.findByText('تعذر التحقق من الحساب الحالي.');
  expect(screen.queryByText('Quote form ready')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'إعادة تحميل الحساب'}));
  await screen.findByLabelText('الاسم');
  expect(screen.queryByText('Quote form ready')).not.toBeInTheDocument();
});

test('contact submission stays blocked for incomplete server result and ignores a late save after closing', async () => {
  setSession('contact-session');
  let finish;
  apiRequest.mockResolvedValueOnce(pendingBuyer)
    .mockResolvedValueOnce({supplier:pendingBuyer})
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const content=jest.fn(()=> <p>Quote form ready</p>);
  const view=render(<LanguageProvider><BuyerContactGate user={pendingBuyer} token="contact-session" onClose={jest.fn()}>{content}</BuyerContactGate></LanguageProvider>);
  await screen.findByLabelText('الاسم');
  for(const [label,value] of [['الاسم','Test buyer'],['المدينة','Rabat'],['هاتف التواصل','+212600000001']]) fireEvent.change(screen.getByLabelText(label),{target:{value}});
  const form=screen.getByLabelText('الاسم').closest('form');
  fireEvent.submit(form);
  await screen.findByText('لم يكتمل حفظ معلومات التواصل. تحقق منها وأعد المحاولة.');
  expect(content).not.toHaveBeenCalled();
  fireEvent.submit(form);fireEvent.submit(form);
  expect(apiRequest).toHaveBeenCalledTimes(3);
  const signal=apiRequest.mock.calls[2][1].signal;
  view.unmount();
  await act(async()=>finish({supplier:{...pendingBuyer,profilePending:false}}));
  expect(signal.aborted).toBe(true);
  expect(content).not.toHaveBeenCalled();
});

test('supplier stages retain account and business data on back without submitting',()=>{
  localStorage.setItem('jomla_lang','en');
  const done=jest.fn();
  render(<LanguageProvider><RegisterPage initialRole="supplier" onRegister={done} onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form');
  const fill=(name,value)=>fireEvent.change(form.elements[name],{target:{value}});
  for(const [name,value] of Object.entries({name:'Synthetic owner',organization:'Fixture store',email:'fixture@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'}))fill(name,value);
  expect(form.elements.organization).not.toBeRequired();
  expect(form.querySelector('.auth-role-picker').compareDocumentPosition(form.querySelector('.auth-registration-steps'))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.submit(form);
  expect(apiRequest).not.toHaveBeenCalled();
  expect(screen.getByRole('heading',{name:'Business details'})).toHaveFocus();
  expect(form.elements.organization).toBeUndefined();
  expect(form.querySelector('.auth-registration-actions').querySelectorAll('button')).toHaveLength(2);
  fill('city','Fes');fill('phone','0611111111');
  fireEvent.click(screen.getByRole('checkbox',{name:'Manufacturer'}));
  fireEvent.click(screen.getByRole('button',{name:'Back',exact:true}));
  expect(screen.getByRole('heading',{name:'Open a supplier store'})).toHaveFocus();
  expect(form.elements.organization).toHaveValue('Fixture store');
  expect(form.elements.confirmPassword).toHaveValue('SyntheticOnly123!');
  fireEvent.submit(form);
  expect(form.elements.city).toHaveValue('Fes');
  expect(form.elements.phone).toHaveValue('0611111111');
  expect(screen.getByRole('checkbox',{name:'Manufacturer'})).toBeChecked();
  expect(apiRequest).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
});

test.each(['buyer','supplier'])('registration shows reference provider buttons without creating accounts via %s SSO',role=>{
  localStorage.setItem('jomla_lang','en');
  const seller=jest.fn();
  render(<LanguageProvider><RegisterPage initialRole={role} onBack={jest.fn()} onBecomeSupplier={seller}/></LanguageProvider>);
  for(const name of ['Google','Apple','Microsoft']){
    const button=screen.getByRole('button',{name});
    expect(button).toBeDisabled();
    fireEvent.click(button);
  }
  expect(screen.getByText('External sign-up unavailable. Use your email.')).toBeVisible();
  expect(apiRequest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Seller Portal'}));
  expect(seller).toHaveBeenCalledTimes(1);
  expect(apiRequest).not.toHaveBeenCalled();
});

test('compact native language selector preserves entered registration data',()=>{
  localStorage.setItem('jomla_lang','en');
  render(<LanguageProvider><RegisterPage initialRole="supplier" onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form');
  fireEvent.change(form.elements.email,{target:{value:'fixture@example.test'}});
  const language=screen.getByRole('combobox',{name:'Interface language'});
  expect(language.tagName).toBe('SELECT');
  fireEvent.change(language,{target:{value:'fr'}});
  expect(document.querySelector('.auth-header .atlas-lang-code')).toHaveTextContent('FR');
  expect(form.elements.email).toHaveValue('fixture@example.test');
  expect(apiRequest).not.toHaveBeenCalled();
});

test.each(['buyer','supplier'])('public %s signup has exactly the two reference account options',role=>{
  localStorage.setItem('jomla_lang','en');
  render(<LanguageProvider><RegisterPage initialRole={role} onBack={jest.fn()}/></LanguageProvider>);
  expect(screen.getAllByRole('radio').map(x=>x.value)).toEqual(['buyer','supplier']);
  expect(screen.queryByText(/staff|team member/i)).not.toBeInTheDocument();
});
test('dedicated team registration retains staff role and explains invitation acceptance',async()=>{
  localStorage.setItem('jomla_lang','en');
  const done=jest.fn();
  apiRequest.mockResolvedValueOnce({token:'synthetic-staff',supplier:{id:'staff-fixture',role:'staff'}});
  render(<LanguageProvider><RegisterPage initialRole="staff" onRegister={done} onBack={jest.fn()}/></LanguageProvider>);
  expect(screen.getByRole('heading',{name:'Create team member account'})).toBeVisible();
  expect(screen.getByText(/No company access before acceptance/)).toBeVisible();
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  const form=document.querySelector('form');
  for(const [name,value] of Object.entries({name:'Fixture employee',email:'staff@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!',phone:'0611111111',city:'Rabat'}))fireEvent.change(form.elements[name],{target:{value}});
  fireEvent.submit(form);
  await waitFor(()=>expect(done).toHaveBeenCalledWith(expect.objectContaining({role:'staff'}),{browse:false}));
  expect(apiRequest.mock.calls[0][1].body).toMatchObject({role:'staff',email:'staff@example.test'});
  expect(apiRequest.mock.calls[0][1].body).not.toHaveProperty('permissions');
});

test.each(['buyer','supplier','staff'])('%s password visibility never unmasks confirmation or submits the form',role=>{
  localStorage.setItem('jomla_lang','en');
  render(<LanguageProvider><RegisterPage initialRole={role} onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form'),password=form.elements.password,confirmation=form.elements.confirmPassword;
  fireEvent.change(password,{target:{value:'SyntheticOnly123!'}});
  fireEvent.change(confirmation,{target:{value:'Different123!'}});
  expect(password).toHaveAttribute('type','password');
  expect(confirmation).toHaveAttribute('type','password');
  fireEvent.click(screen.getByRole('button',{name:'Show password'}));
  expect(password).toHaveAttribute('type','text');
  expect(confirmation).toHaveAttribute('type','password');
  expect(screen.getByRole('button',{name:'Hide password'})).toHaveAttribute('aria-pressed','true');
  expect(password).toHaveValue('SyntheticOnly123!');
  expect(apiRequest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Hide password'}));
  expect(password).toHaveAttribute('type','password');
  fireEvent.click(screen.getByRole('button',{name:'Show password'}));
  fireEvent.submit(form);
  expect(password).toHaveAttribute('type','password');
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match');
  expect(apiRequest).not.toHaveBeenCalled();
});
test('supplier password is hidden when returning to account stage',()=>{
  localStorage.setItem('jomla_lang','en');
  render(<LanguageProvider><RegisterPage initialRole="supplier" onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form');
  for(const [name,value] of Object.entries({name:'Fixture owner',email:'fixture@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'}))fireEvent.change(form.elements[name],{target:{value}});
  fireEvent.click(screen.getByRole('button',{name:'Show password'}));
  fireEvent.submit(form);
  expect(screen.getByRole('heading',{name:'Business details'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Back',exact:true}));
  expect(form.elements.password).toHaveAttribute('type','password');
  expect(form.elements.password).toHaveValue('SyntheticOnly123!');
  expect(apiRequest).not.toHaveBeenCalled();
});

test('A03 buyer registration collects only email and password fields before optional profile completion',async()=>{
  localStorage.setItem('jomla_lang','en');
  const done=jest.fn();
  apiRequest.mockResolvedValueOnce({token:'synthetic-a03',supplier:{id:'fixture-buyer',role:'buyer',profilePending:true}});
  render(<LanguageProvider><RegisterPage onRegister={done} onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form');
  expect([...form.querySelectorAll('input:not([type=radio]),select,textarea')].map(e=>e.name)).toEqual(['email','password','confirmPassword']);
  expect(screen.queryByText('Gender (optional)')).not.toBeInTheDocument();
  for(const [name,value] of Object.entries({email:'fixture@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'}))fireEvent.change(form.elements[name],{target:{value}});
  fireEvent.submit(form);
  await screen.findByRole('heading',{name:'Your account is ready'});
  expect(apiRequest.mock.calls[0][1].body).toEqual({role:'buyer',email:'fixture@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'});
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:/Continue browsing/}));
  expect(done).toHaveBeenCalledWith(expect.objectContaining({role:'buyer',profilePending:true}),{browse:true});
});

test('A04 supplier signup keeps two stages, optional declared activities and separate verification',async()=>{
  localStorage.setItem('jomla_lang','en');
  const done=jest.fn();
  apiRequest.mockResolvedValueOnce({token:'synthetic-a04',supplier:{id:'fixture-supplier',role:'supplier',isVerified:false}});
  render(<LanguageProvider><RegisterPage initialRole="supplier" onRegister={done} onBack={jest.fn()}/></LanguageProvider>);
  const form=document.querySelector('form');
  expect(screen.getByLabelText('Account holder name')).toBeRequired();
  expect(screen.getByLabelText('Store or factory name (optional)')).not.toBeRequired();
  expect([...form.querySelectorAll('input:not([type=radio])')].map(x=>x.name)).toEqual(['name','organization','email','password','confirmPassword']);
  const fill=(name,value)=>fireEvent.change(form.elements[name],{target:{value}});
  for(const [name,value] of Object.entries({name:'Fixture owner',organization:'Fixture workshop',email:'owner@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'}))fill(name,value);
  fireEvent.submit(form);
  expect(apiRequest).not.toHaveBeenCalled();
  expect(form.querySelector('[aria-current="step"]')).toHaveTextContent('Business');
  expect(screen.getByLabelText('Business phone')).toBeRequired();
  expect(screen.getAllByRole('checkbox')).toHaveLength(6);
  expect(screen.getAllByRole('checkbox').every(x=>!x.checked)).toBe(true);
  expect(screen.getByText(/Verification is separate from registration/)).toBeVisible();
  expect(form.querySelector('input[name=iceNumber],input[name=tradeRegistry],input[name=verificationDoc]')).toBeNull();
  fill('city','Small fixture town');fill('phone','0611111111');
  fireEvent.click(screen.getByRole('checkbox',{name:'Manufacturer'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'Artisan or co-op'}));
  fireEvent.submit(form);
  await waitFor(()=>expect(done).toHaveBeenCalledWith(expect.objectContaining({role:'supplier',isVerified:false}),{browse:false}));
  expect(apiRequest).toHaveBeenCalledTimes(1);
  expect(apiRequest.mock.calls[0][1].body).toMatchObject({role:'supplier',organization:'Fixture workshop',city:'Small fixture town',phone:'0611111111',businessTypes:['manufacturer','artisan']});
  for(const key of ['iceNumber','tradeRegistry','verificationDoc','isVerified','permissions'])expect(apiRequest.mock.calls[0][1].body).not.toHaveProperty(key);
});

test('integrated reference correction keeps account choice accessible and sign-in available through stage one',()=>{
  localStorage.setItem('jomla_lang','en');
  const login=jest.fn();
  render(<LanguageProvider><RegisterPage initialRole="supplier" onGoLogin={login} onBack={jest.fn()}/></LanguageProvider>);
  expect(screen.getByRole('group',{name:'Account type'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Sign in'})).toBeInTheDocument();
  const form=document.querySelector('form');
  for(const [name,value] of Object.entries({name:'Fixture owner',email:'fixture@example.test',password:'SyntheticOnly123!',confirmPassword:'SyntheticOnly123!'}))fireEvent.change(form.elements[name],{target:{value}});
  fireEvent.submit(form);
  expect(screen.queryByRole('button',{name:'Sign in'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Back',exact:true}));
  fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
  expect(login).toHaveBeenCalledTimes(1);
  expect(apiRequest).not.toHaveBeenCalled();
});
