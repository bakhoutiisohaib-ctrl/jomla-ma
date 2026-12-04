import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setSession } from '../../api/session';
import ProductEditor from './ProductEditor';
import { LanguageProvider } from '../../i18n/LanguageContext';
import { apiRequest } from '../../api/config';
import { waitForJob } from '../../api/jobs';
jest.mock('../../api/jobs', () => ({ waitForJob: jest.fn() }));
jest.mock('../../api/config', () => ({
  apiRequest: jest.fn(),
  assetUrl: () => ''
}));
const originalFetch = global.fetch;
const originalCrypto = globalThis.crypto;
beforeAll(() => {
  // jsdom in react-scripts does not expose the browser's Web Crypto API.
  // Exercise the secure fallback with Node's real random generator.
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {
    getRandomValues: array => require('crypto').randomFillSync(array)
  } });
});
afterAll(() => Object.defineProperty(globalThis, 'crypto', { configurable: true, value: originalCrypto }));
const stores = [{ _id: 'store-a', name: 'متجر معتمد دون توثيق تجاري', reviewStatus: 'approved', isActive: true }];
const completeProduct = { _id: 'product-a', editRevision:2, name: 'منتج صحيح للمراجعة', category: 'منزل', city: 'الرباط', description: 'وصف واضح ومكتمل للاختبار فقط', imageUrl: '/uploads/example.png', storeId: 'store-a', price: 20, currency: 'MAD', unit: 'صندوق', moq: 10, pricingMode: 'fixed', availability: 'in_stock' };
const editAck=(isDraft,status='queued')=>({product:{...completeProduct,editRevision:3,isDraft},update:{version:1,baseRevision:2,revision:3,replayed:false},visualIndex:{status}});
const editStatus=(phase='saved',currentRevision=3)=>({version:1,productId:'product-a',actorId:'actor-a',baseRevision:2,currentRevision,phase});
function next() { fireEvent.click(screen.getByRole('button', { name: 'التالي', exact: true })); }
function stepOne() { fireEvent.click(screen.getByRole('button', { name: /^1 الصورة/ })); }
function nameStep(){fireEvent.click(screen.getByRole('button',{name:/^2 الاسم/}));}
function titleField(){if(!screen.queryByLabelText('عنوان المنتج'))nameStep();return screen.getByLabelText('عنوان المنتج');}
beforeEach(() => {
  localStorage.clear();sessionStorage.clear();
  jest.clearAllMocks();
  // Media now also revalidates without a session. Keep this editor suite fully
  // isolated; byte rendering/authorization has its own dedicated tests.
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });
});
afterEach(() => { global.fetch = originalFetch; });
test('failed draft save preserves supplier input and does not signal success', async () => {
  apiRequest.mockRejectedValue(new Error('تعذر الحفظ'));
  const saved = jest.fn();
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={saved} onCancel={() => {}} /></LanguageProvider>);
  fireEvent.change(titleField(), {
    target: {
      value: 'منتج لمراجعة المورد'
    }
  });
  fireEvent.click(screen.getByRole('button', {
    name: 'حفظ مسودة خاصة'
  }));
  expect(await screen.findByRole('alert')).toHaveTextContent('تعذر الحفظ');
  expect(titleField()).toHaveValue('منتج لمراجعة المورد');
  expect(saved).not.toHaveBeenCalled();
});
test('publication starts without preselected rights or approval and changing rights resets approval', () => {
  render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={() => {}} onCancel={() => {}} /></LanguageProvider>);
  expect(screen.queryByRole('button', { name: 'اعتماد ونشر' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('checkbox').every(box => !box.checked)).toBe(true);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  next(); next(); next();
  const publish = screen.getByRole('button', { name: 'اعتماد ونشر' });
  expect(publish).toBeDisabled();
  fireEvent.click(screen.getByLabelText('راجعت الصورة والوصف والسعر والكمية والتوفر وأعتمد نشر هذه البيانات.'));
  expect(publish).toBeEnabled();
  stepOne();
  fireEvent.change(screen.getByLabelText('مصدر حق الصورة'), {
    target: {
      value: 'licensed'
    }
  });
  next(); next(); next();
  expect(screen.getByRole('button', { name: 'اعتماد ونشر' })).toBeDisabled();
});

test('queued image analysis waits for its result and requires a fresh publication approval', async () => {
  let complete;
  waitForJob.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  apiRequest.mockResolvedValue({ imageUrl: '/uploads/example.png', job: { id: 'job1', status: 'pending' } });
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={() => {}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'), { target: { files: [new File(['png'], 'owned.png', { type: 'image/png' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'اقتراح وصف من الصورة' }));
  expect(await screen.findByText('الصورة محفوظة، والتحليل جارٍ في الخلفية…')).toBeInTheDocument();
  complete({ imageUrl: '/uploads/example.png', draft: { title: 'حذاء ظاهر', category: 'أحذية', description: 'وصف مرئي يحتاج المراجعة' } });
  nameStep();expect(await screen.findByDisplayValue('حذاء ظاهر')).toBeInTheDocument();
  next();
  expect(screen.getByLabelText('سعر الوحدة')).toHaveValue(null);
  next();
  expect(screen.getByRole('button', { name: 'اعتماد ونشر' })).toBeDisabled();
  expect(apiRequest).toHaveBeenCalledTimes(1);
});

test('a delayed AI result preserves fields the supplier edited while waiting', async () => {
  let complete;
  waitForJob.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  apiRequest.mockResolvedValue({ imageUrl: '/uploads/example.png', job: { id: 'job2', status: 'pending' } });
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={() => {}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'), { target: { files: [new File(['png'], 'owned.png', { type: 'image/png' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'اقتراح وصف من الصورة' }));
  await screen.findByText('الصورة محفوظة، والتحليل جارٍ في الخلفية…');
  fireEvent.change(titleField(), { target: { value: 'عنوان المورد الذي راجعه' } });
  complete({ imageUrl: '/uploads/example.png', draft: { title: 'اقتراح متأخر', category: 'فئة', description: 'وصف' } });
  await screen.findByText('راجع الوصف المرئي، وأدخل الأسعار والتوفر والمواصفات بنفسك.');
  expect(titleField()).toHaveValue('عنوان المورد الذي راجعه');
});

test('legacy external product images must be replaced instead of saved as managed media', async () => {
  render(<LanguageProvider><ProductEditor product={{ _id: 'legacy', imageUrl: 'https://external.invalid/private.png' }} stores={[]} onSaved={jest.fn()} onCancel={() => {}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  expect(await screen.findByText(/ارفع الصورة داخل المنصة قبل حفظ المنتج/)).toBeInTheDocument();
  expect(apiRequest).not.toHaveBeenCalled();
});

test('an upload response from the prior account is discarded after a session switch', async () => {
  let complete;
  setSession('synthetic-owner-a');
  apiRequest.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={() => {}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'), { target: { files: [new File(['png'], 'owned.png', { type: 'image/png' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'رفع الصورة' }));
  const signal = apiRequest.mock.calls[0][1].signal;
  act(() => setSession('synthetic-owner-b'));
  await act(async () => complete({ imageUrl: '/uploads/old-account.png' }));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(screen.queryByText('تم رفع الصورة. راجع البيانات قبل النشر.')).not.toBeInTheDocument();
});

test('back and next preserve all pricing inputs, tiers and private draft payload', async () => {
  apiRequest.mockResolvedValue({product:{_id:'new-draft',isDraft:true}}); const saved=jest.fn();
  render(<LanguageProvider><ProductEditor stores={stores} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.change(titleField(),{target:{value:'مسودة بخطوات'}});
  next();
  fireEvent.change(screen.getByLabelText('سعر الوحدة'),{target:{value:'45'}});
  fireEvent.change(screen.getByLabelText('الحد الأدنى للطلب MOQ'),{target:{value:'12'}});
  fireEvent.click(screen.getByRole('button',{name:'إضافة شريحة'}));
  fireEvent.change(screen.getByLabelText('سعر الوحدة في الشريحة'),{target:{value:'40'}});
  next();
  fireEvent.click(screen.getByRole('button',{name:'السابق'}));
  expect(screen.getByLabelText('سعر الوحدة')).toHaveValue(45);
  expect(screen.getByLabelText('سعر الوحدة في الشريحة')).toHaveValue(40);
  fireEvent.click(screen.getByRole('button',{name:'السابق'}));
  expect(titleField()).toHaveValue('مسودة بخطوات');
  fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
  await screen.findByLabelText('عنوان المنتج');
  expect(apiRequest).toHaveBeenCalledWith('/products',expect.objectContaining({method:'POST',body:expect.objectContaining({isDraft:true,publishApproved:false,hasImageRights:false,price:45,moq:12,priceTiers:[{minQty:12,maxQty:null,price:40}]})}));
  await act(async()=>{}); expect(saved).toHaveBeenCalledWith(true);
});

test('a late save cannot complete the previous account or retain its text', async () => {
  let complete; setSession('synthetic-a'); apiRequest.mockImplementation(()=>new Promise(resolve=>{complete=resolve;})); const saved=jest.fn();
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.change(titleField(),{target:{value:'PRIVATE ACCOUNT A'}});
  fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
  const signal=apiRequest.mock.calls[0][1].signal;
  act(()=>setSession('synthetic-b')); await act(async()=>complete({}));
  expect(signal.aborted).toBe(true); expect(saved).not.toHaveBeenCalled();
  expect(titleField()).toHaveValue('');
});

test('explicit review publishes exactly once using existing contract; Enter never publishes', async () => {
  apiRequest.mockResolvedValueOnce(editAck(false)).mockResolvedValueOnce(editStatus()); const saved=jest.fn();
  render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.submit(titleField().closest('form'));
  expect(apiRequest).not.toHaveBeenCalled(); next(); next();
  fireEvent.click(screen.getByLabelText('راجعت الصورة والوصف والسعر والكمية والتوفر وأعتمد نشر هذه البيانات.'));
  const publish=screen.getByRole('button',{name:'اعتماد ونشر'});
  fireEvent.submit(publish.closest('form')); expect(apiRequest).not.toHaveBeenCalled();
  fireEvent.click(publish); fireEvent.click(publish); await act(async()=>{});
  expect(apiRequest).toHaveBeenCalledTimes(2);
  expect(apiRequest).toHaveBeenCalledWith('/products/product-a',expect.objectContaining({method:'PUT',body:expect.objectContaining({isDraft:false,publishApproved:true,hasImageRights:true,availabilityConfirmed:true,currency:'MAD',moq:10})}));
  expect(saved).toHaveBeenCalledWith(false);
});

test('unapproved store and missing license block publication without blocking drafts', async () => {
  apiRequest.mockResolvedValue({product:{_id:'product-a',isDraft:true}});
  render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={[{...stores[0],reviewStatus:'pending'}]} onSaved={()=>{}} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.change(screen.getByLabelText('مصدر حق الصورة'),{target:{value:'licensed'}}); next(); next(); next();
  fireEvent.click(screen.getByLabelText('راجعت الصورة والوصف والسعر والكمية والتوفر وأعتمد نشر هذه البيانات.'));
  expect(screen.getByRole('button',{name:'اعتماد ونشر'})).toBeDisabled();
  expect(screen.getByText('أدخل مرجع الترخيص.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));await act(async()=>{});
  expect(apiRequest.mock.calls[0][1].body.isDraft).toBe(true);
});

test('failed upload keeps inputs and allows a manual retry for a secondary managed image', async () => {
  apiRequest.mockRejectedValueOnce(new Error('network failure')).mockResolvedValue({imageUrl:'/uploads/secondary.png'});
  render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={()=>{}} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  fireEvent.change(screen.getByLabelText('نوع الصورة'),{target:{value:'secondary'}});
  fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'),{target:{files:[new File(['png'],'extra.png',{type:'image/png'})]}});
  fireEvent.click(screen.getByRole('button',{name:'رفع الصورة'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('network failure');
  expect(titleField()).toHaveValue(completeProduct.name);stepOne();
  fireEvent.click(screen.getByRole('button',{name:'رفع الصورة'})); await screen.findByText('تم رفع الصورة. راجع البيانات قبل النشر.');
  expect(screen.getByRole('button',{name:'إزالة الصورة 1'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));await act(async()=>{});
  expect(apiRequest.mock.calls.at(-1)[1].body).toEqual(expect.objectContaining({imageUrl:'/uploads/example.png',images:['/uploads/secondary.png'],isDraft:true}));
});

test('failed publication preserves review data, clears approval and needs an explicit retry', async () => {
  apiRequest.mockRejectedValue(new Error('save unavailable'));
  render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));next(); next(); next();
  const consent=screen.getByLabelText('راجعت الصورة والوصف والسعر والكمية والتوفر وأعتمد نشر هذه البيانات.');
  fireEvent.click(consent);fireEvent.click(screen.getByRole('button',{name:'اعتماد ونشر'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('save unavailable');
  expect(consent).not.toBeChecked();expect(screen.getByText(completeProduct.name)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'اعتماد ونشر'})).toBeDisabled();
});

test('lost creation acknowledgement recovers the exact frozen payload and key without an ordinary second save', async () => {
  const lost = Object.assign(new Error('response lost after write'), { status: 0 });
  const unavailable = Object.assign(new Error('restart in progress'), { status: 503 });
  apiRequest.mockRejectedValueOnce(lost).mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ product: { _id: 'one-product', isDraft: true }, creation: { replayed: true } });
  const saved = jest.fn();
  render(<LanguageProvider><ProductEditor stores={stores} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.change(titleField(), { target: { value: 'مسودة واحدة فقط' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  const recovery = await screen.findByRole('button', { name: 'استكمال محاولة الحفظ' });
  const first = apiRequest.mock.calls[0][1];
  expect(first.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(screen.getByRole('button', { name: 'حفظ مسودة خاصة' })).toBeDisabled();
  expect(titleField()).toBeDisabled();
  expect(screen.getByRole('button', { name: 'إلغاء', exact: true })).toBeDisabled();
  // Even a queued input event cannot change the payload already submitted.
  fireEvent.change(titleField(), { target: { value: 'تعديل لم يرسل' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  expect(apiRequest).toHaveBeenCalledTimes(1);
  fireEvent.click(recovery);
  await screen.findByText('restart in progress');
  fireEvent.click(screen.getByRole('button', { name: 'استكمال محاولة الحفظ' }));
  await act(async()=>{});
  expect(apiRequest).toHaveBeenCalledTimes(3);
  for (const [, options] of apiRequest.mock.calls) {
    expect(options.headers).toEqual(first.headers);
    expect(options.body).toEqual(first.body);
    expect(options.body.name).toBe('مسودة واحدة فقط');
  }
  expect(saved).toHaveBeenCalledTimes(1);
  expect(saved).toHaveBeenCalledWith(true);
  expect(Object.keys(localStorage)).toEqual(['jomla_lang']);
});

test('publication recovery reuses the explicit original consent without preselecting a fresh approval', async () => {
  const { _id, ...initialDraft } = completeProduct;
  apiRequest.mockRejectedValueOnce(Object.assign(new Error('published response lost'), { status: 0 })).mockResolvedValueOnce({ product: { _id: 'published-once', isDraft: false }, creation: { replayed: true } });
  const saved = jest.fn();
  render(<LanguageProvider><ProductEditor initialDraft={initialDraft} stores={stores} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
  next(); next(); next();
  const approval = screen.getByLabelText('راجعت الصورة والوصف والسعر والكمية والتوفر وأعتمد نشر هذه البيانات.');
  expect(approval).not.toBeChecked();
  fireEvent.click(approval);
  fireEvent.click(screen.getByRole('button', { name: 'اعتماد ونشر' }));
  const recovery = await screen.findByRole('button', { name: 'استكمال محاولة الحفظ' });
  expect(approval).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'اعتماد ونشر' })).toBeDisabled();
  expect(screen.getByText(/استكمال محاولة الحفظ يستخدم البيانات وإقرار النشر/)).toBeInTheDocument();
  fireEvent.click(recovery);
  await act(async()=>{});
  const first = apiRequest.mock.calls[0][1], replay = apiRequest.mock.calls[1][1];
  expect(replay.body).toEqual(first.body);
  expect(replay.headers).toEqual(first.headers);
  expect(replay.body).toEqual(expect.objectContaining({ isDraft: false, publishApproved: true, hasImageRights: true }));
  expect(saved).toHaveBeenCalledWith(false);
});

test('double clicking creation or recovery sends only one request at a time', async () => {
  let rejectFirst, resolveReplay;
  apiRequest.mockImplementationOnce(()=>new Promise((resolve,reject)=>{rejectFirst=reject;})).mockImplementationOnce(()=>new Promise(resolve=>{resolveReplay=resolve;}));
  const saved=jest.fn();
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  const save=screen.getByRole('button',{name:'حفظ مسودة خاصة'});
  fireEvent.click(save); fireEvent.click(save);
  expect(apiRequest).toHaveBeenCalledTimes(1);
  await act(async()=>rejectFirst(Object.assign(new Error('lost'),{status:0})));
  const recover=screen.getByRole('button',{name:'استكمال محاولة الحفظ'});
  fireEvent.click(recover); fireEvent.click(recover);
  expect(apiRequest).toHaveBeenCalledTimes(2);
  await act(async()=>resolveReplay({product:{_id:'one',isDraft:true}}));
  expect(saved).toHaveBeenCalledTimes(1);
});

test('a conflict keeps the unresolved key and cannot silently create another operation', async () => {
  apiRequest.mockRejectedValue(Object.assign(new Error('key payload conflict'), { status: 409 }));
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  const recovery=await screen.findByRole('button', { name: 'استكمال محاولة الحفظ' });
  fireEvent.click(recovery); await act(async()=>{});
  expect(apiRequest).toHaveBeenCalledTimes(2);
  expect(apiRequest.mock.calls[1][1].headers).toEqual(apiRequest.mock.calls[0][1].headers);
  expect(apiRequest.mock.calls[1][1].body).toEqual(apiRequest.mock.calls[0][1].body);
  expect(screen.getByRole('button', { name: 'حفظ مسودة خاصة' })).toBeDisabled();
});

test('a definitive validation rejection permits corrected data with a fresh creation key', async () => {
  apiRequest.mockRejectedValueOnce(Object.assign(new Error('invalid data'), { status: 400 })).mockResolvedValueOnce({ product: { _id: 'corrected', isDraft: true } });
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await screen.findByText('invalid data');
  expect(screen.queryByRole('button', { name: 'استكمال محاولة الحفظ' })).not.toBeInTheDocument();
  fireEvent.change(titleField(), { target: { value: 'بيانات مصححة' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await act(async()=>{});
  expect(apiRequest.mock.calls[1][1].headers['Idempotency-Key']).not.toBe(apiRequest.mock.calls[0][1].headers['Idempotency-Key']);
  expect(apiRequest.mock.calls[1][1].body.name).toBe('بيانات مصححة');
});

test('account switching discards unresolved creation data and never reuses its key or token', async () => {
  setSession('supplier-r1-a');
  apiRequest.mockRejectedValueOnce(Object.assign(new Error('lost for A'), { status: 0 })).mockResolvedValueOnce({ product: { _id: 'b-product', isDraft: true } });
  const saved=jest.fn();
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.change(titleField(), { target: { value: 'PRIVATE R1 A' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await screen.findByRole('button', { name: 'استكمال محاولة الحفظ' });
  const original=apiRequest.mock.calls[0][1];
  act(()=>setSession('supplier-r1-b'));
  expect(screen.queryByRole('button', { name: 'استكمال محاولة الحفظ' })).not.toBeInTheDocument();
  expect(titleField()).toHaveValue('');
  expect(original.signal.aborted).toBe(true);
  fireEvent.change(titleField(), { target: { value: 'PRODUCT B' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await act(async()=>{});
  const current=apiRequest.mock.calls[1][1];
  expect(current.token).toBe('supplier-r1-b');
  expect(current.body.name).toBe('PRODUCT B');
  expect(current.headers['Idempotency-Key']).not.toBe(original.headers['Idempotency-Key']);
  expect(saved).toHaveBeenCalledTimes(1);
});

test('a fresh editor creates a distinct operation after a completed product', async () => {
  apiRequest.mockResolvedValue({ product: { _id: 'created', isDraft: true } });
  const first=render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await act(async()=>{}); first.unmount();
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'حفظ مسودة خاصة' }));
  await act(async()=>{});
  expect(apiRequest.mock.calls[1][1].headers['Idempotency-Key']).not.toBe(apiRequest.mock.calls[0][1].headers['Idempotency-Key']);
});

test('existing product edits freeze the original PUT body and key until confirmed', async () => {
 const saved=jest.fn();apiRequest.mockRejectedValueOnce(Object.assign(new Error('edit unavailable'),{status:503})).mockResolvedValueOnce(editAck(true)).mockResolvedValueOnce(editStatus());
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));await screen.findByText('edit unavailable');
 expect(titleField()).toBeDisabled();
 expect(screen.getByRole('button',{name:'حفظ مسودة خاصة'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'استكمال محاولة الحفظ'}));await act(async()=>{});
 const first=apiRequest.mock.calls[0][1],second=apiRequest.mock.calls[1][1];
 expect(first.method).toBe('PUT');expect(first.headers['X-Product-Revision']).toBe('2');expect(first.headers['Idempotency-Key']).toBeTruthy();
 expect(second.headers).toEqual(first.headers);expect(second.body).toEqual(first.body);
 expect(saved).toHaveBeenCalledWith(true);expect(sessionStorage.length).toBe(0);
});

test('French suppliers receive an explicit recovery action and explanation', async () => {
  localStorage.setItem('jomla_lang','fr');
  apiRequest.mockRejectedValue(Object.assign(new Error('Connexion interrompue'), { status: 0 }));
  render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer un brouillon privé' }));
  expect(await screen.findByRole('button', { name: 'Reprendre l’enregistrement' })).toBeEnabled();
  expect(screen.getByText(/Le résultat du brouillon est incertain/)).toBeInTheDocument();
  expect(document.documentElement.dir).toBe('ltr');
});

test('creation never falls back to an unsafe or missing request key', async () => {
  const secureCrypto=globalThis.crypto;
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:undefined});
  try {
    render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
    fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تأمين معرف الحفظ');
    expect(apiRequest).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(globalThis,'crypto',{configurable:true,value:secureCrypto});
  }
});

test('camera and gallery select local images and reject unsupported files before upload',()=>{
 render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
 const camera=screen.getByLabelText('التقاط صورة بالكاميرا');
 expect(camera).toHaveAttribute('capture','environment');
 fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
 fireEvent.change(camera,{target:{files:[new File(['invalid'],'invalid.svg',{type:'image/svg+xml'})]}});
 expect(screen.getByRole('alert')).toHaveTextContent('PNG');
 expect(screen.getByRole('button',{name:'رفع الصورة'})).toBeDisabled();
 expect(apiRequest).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'),{target:{files:[new File(['png'],'owned.png',{type:'image/png'})]}});
 expect(screen.getByRole('button',{name:'رفع الصورة'})).toBeEnabled();
});
test('duplicate upload is single flight and changing rights discards a late upload response',async()=>{
 let finish;apiRequest.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
 const rights=screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.');
 fireEvent.click(rights);
 fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'),{target:{files:[new File(['png'],'owned.png',{type:'image/png'})]}});
 const upload=screen.getByRole('button',{name:'رفع الصورة'});
 fireEvent.click(upload);fireEvent.click(upload);
 expect(apiRequest).toHaveBeenCalledTimes(1);
 fireEvent.click(rights);
 await act(async()=>finish({imageUrl:'/uploads/late.png'}));
 expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(true);
 expect(screen.queryByRole('button',{name:'إزالة الرئيسية'})).not.toBeInTheDocument();
});
test('removing an image during analysis cancels the result and cannot restore it',async()=>{
 let finish;apiRequest.mockResolvedValue({imageUrl:'/uploads/example.png',job:{id:'job3',status:'pending'}});
 waitForJob.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
 fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
 fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'),{target:{files:[new File(['png'],'owned.png',{type:'image/png'})]}});
 fireEvent.click(screen.getByRole('button',{name:'اقتراح وصف من الصورة'}));
 fireEvent.click(await screen.findByRole('button',{name:'إزالة الرئيسية'}));
 await act(async()=>finish({imageUrl:'/uploads/example.png',draft:{title:'Late suggestion'}}));
 expect(waitForJob.mock.calls[0][1].signal.aborted).toBe(true);
 expect(screen.queryByRole('button',{name:'إزالة الرئيسية'})).not.toBeInTheDocument();
 expect(titleField()).toHaveValue('');
});
test('an external upload result never becomes a managed product image',async()=>{
 apiRequest.mockResolvedValue({imageUrl:'https://example.invalid/not-owned.png'});
 render(<LanguageProvider><ProductEditor stores={[]} onSaved={jest.fn()} onCancel={()=>{}} /></LanguageProvider>);
 fireEvent.click(screen.getByLabelText('أقر بأنني أملك حق استخدام هذه الصورة لهذا المنتج.'));
 fireEvent.change(screen.getByLabelText('ملف الصورة (حتى 10MB)'),{target:{files:[new File(['png'],'owned.png',{type:'image/png'})]}});
 fireEvent.click(screen.getByRole('button',{name:'رفع الصورة'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تأكيد الصورة المرفوعة');
 expect(screen.queryByRole('button',{name:'إزالة الرئيسية'})).not.toBeInTheDocument();
});

test('missing creation acknowledgement retains the original key and cannot signal success',async()=>{
 const saved=jest.fn();
 apiRequest.mockResolvedValueOnce({}).mockResolvedValueOnce({product:{_id:'confirmed-on-replay',isDraft:true}});
 render(<LanguageProvider><ProductEditor stores={[]} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
 fireEvent.change(titleField(),{target:{value:'One draft'}});
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 const retry=await screen.findByRole('button',{name:'استكمال محاولة الحفظ'});
 expect(saved).not.toHaveBeenCalled();
 fireEvent.click(retry);await act(async()=>{});
 expect(apiRequest.mock.calls[1][1].headers).toEqual(apiRequest.mock.calls[0][1].headers);
 expect(apiRequest.mock.calls[1][1].body).toEqual(apiRequest.mock.calls[0][1].body);
 expect(saved).toHaveBeenCalledTimes(1);
});
test.each([{_id:'other',isDraft:true},{_id:'product-a',isDraft:false}])('an inconsistent edit acknowledgement retains inputs: %j',async result=>{
 const saved=jest.fn();apiRequest.mockResolvedValue({product:result});
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}} /></LanguageProvider>);
 fireEvent.change(titleField(),{target:{value:'Edited but unconfirmed'}});
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تأكيد نتيجة حفظ المنتج.');
 expect(saved).not.toHaveBeenCalled();
 expect(titleField()).toHaveValue('Edited but unconfirmed');
 expect(screen.getByText(/قد يكون التعديل محفوظاً بالفعل/)).toBeInTheDocument();
});

test('stale editor stays frozen and reloads the authorized current revision before any new write',async()=>{
 const saved=jest.fn();
 apiRequest.mockRejectedValueOnce(Object.assign(Error('stale'),{status:409}))
 .mockResolvedValueOnce(editStatus('superseded',3)).mockResolvedValueOnce(editStatus('superseded',3))
 .mockResolvedValueOnce({product:{...completeProduct,name:'Newer name',editRevision:3,isDraft:true}});
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.change(titleField(),{target:{value:'Stale title'}});
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 await screen.findByRole('alert');
 expect(titleField()).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'التحقق من محاولة التعديل'}));
 fireEvent.click(await screen.findByRole('button',{name:'مراجعة النسخة الحالية دون إعادة الإرسال'}));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'التحقق من محاولة التعديل'})).toBeNull());nameStep();await screen.findByDisplayValue('Newer name');
 expect(titleField()).toBeEnabled();
 expect(saved).not.toHaveBeenCalled();
 expect(apiRequest.mock.calls.filter(([,o])=>o.method==='PUT')).toHaveLength(1);
 expect(sessionStorage.length).toBe(0);
});
test('lost edit acknowledgement after remount checks stored key and returns with indexing warning without resending',async()=>{
 const saved=jest.fn();apiRequest.mockRejectedValueOnce(Object.assign(Error('lost'),{status:0}));
 const view=render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.change(titleField(),{target:{value:'Synthetic private edit'}});
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));await screen.findByRole('alert');
 const raw=sessionStorage.getItem('jomla:product-edit:v1:actor-a:product-a');
 expect(raw).not.toContain('Synthetic private edit');const meta=JSON.parse(raw);
 expect(meta.baseRevision).toBe(2);
 view.unmount();
 apiRequest.mockResolvedValueOnce(editStatus()).mockResolvedValueOnce({product:{...completeProduct,editRevision:3,isDraft:true}})
 .mockResolvedValueOnce(editStatus()).mockResolvedValueOnce({product:{...completeProduct,editRevision:3,isDraft:true}});
 render(<LanguageProvider><ProductEditor product={{...completeProduct,editRevision:3,isDraft:true}} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 expect(screen.queryByRole('button',{name:'استكمال محاولة الحفظ'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'التحقق من محاولة التعديل'}));
 fireEvent.click(await screen.findByRole('button',{name:'العودة إلى المنتجات مع تنبيه الفهرسة'}));
 await act(async()=>{});
 expect(saved).toHaveBeenCalledWith(true,{indexUnavailable:true});
 expect(apiRequest.mock.calls.filter(([,o])=>o.method==='PUT')).toHaveLength(1);
 expect(apiRequest.mock.calls[1][1].headers).toEqual({'Idempotency-Key':meta.key,'X-Product-Revision':'2'});
 expect(sessionStorage.length).toBe(0);
});
test('saved edit with unavailable index can retry the exact request and close only after confirmation',async()=>{
 const saved=jest.fn();
 apiRequest.mockResolvedValueOnce(editAck(true,'unavailable')).mockResolvedValueOnce(editStatus())
 .mockResolvedValueOnce(editAck(true)).mockResolvedValueOnce(editStatus());
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 await screen.findByText(/تعذر جدولة فهرسة الصورة/);expect(saved).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'استكمال محاولة الحفظ'}));await act(async()=>{});
 expect(apiRequest.mock.calls[2][1].headers).toEqual(apiRequest.mock.calls[0][1].headers);
 expect(apiRequest.mock.calls[2][1].body).toEqual(apiRequest.mock.calls[0][1].body);
 expect(saved).toHaveBeenCalledWith(true);expect(sessionStorage.length).toBe(0);
});
test('missing revision refuses unkeyed update; foreign status cannot confirm an edit',async()=>{
 const saved=jest.fn();
 const view=render(<LanguageProvider><ProductEditor product={{...completeProduct,editRevision:undefined}} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(/رقم مراجعة المنتج غير مؤكد/);expect(apiRequest).not.toHaveBeenCalled();view.unmount();
 apiRequest.mockResolvedValueOnce(editAck(true)).mockResolvedValueOnce({...editStatus(),actorId:'foreign'});
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));await screen.findByRole('alert');
 expect(saved).not.toHaveBeenCalled();expect(sessionStorage.length).toBe(1);
});

test('storage failure prevents an existing product PUT and preserves editable inputs',async()=>{
 const saved=jest.fn();
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 fireEvent.change(titleField(),{target:{value:'Unsaved change'}});
 const spy=jest.spyOn(Storage.prototype,'setItem').mockImplementationOnce(()=>{throw Error('storage denied')});
 try{fireEvent.click(screen.getByRole('button',{name:'حفظ مسودة خاصة'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(/لم يبدأ الحفظ/);expect(apiRequest).not.toHaveBeenCalled();expect(titleField()).toHaveValue('Unsaved change');}
 finally{spy.mockRestore();}
});
test('absent attempt after remount cannot resend unavailable original data; explicit current-version review replaces inputs',async()=>{
 const saved=jest.fn();
 sessionStorage.setItem('jomla:product-edit:v1:actor-a:product-a',JSON.stringify({key:'synthetic-key-123456',baseRevision:2,isDraft:true}));
 apiRequest.mockResolvedValueOnce(editStatus('absent',2)).mockResolvedValueOnce(editStatus('absent',2)).mockResolvedValueOnce({product:{...completeProduct,isDraft:true}});
 render(<LanguageProvider><ProductEditor product={completeProduct} actorId="actor-a" stores={stores} onSaved={saved} onCancel={()=>{}}/></LanguageProvider>);
 expect(titleField()).toBeDisabled();expect(screen.queryByRole('button',{name:'استكمال محاولة الحفظ'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'التحقق من محاولة التعديل'}));
 fireEvent.click(await screen.findByRole('button',{name:'مراجعة النسخة الحالية دون إعادة الإرسال'}));await act(async()=>{});
 expect(titleField()).toBeEnabled();expect(apiRequest.mock.calls.every(([,o])=>!o.method)).toBe(true);expect(saved).not.toHaveBeenCalled();expect(sessionStorage.length).toBe(0);
});


test('four-stage reference studio separates photo, name, price and review without writing',()=>{
 render(<LanguageProvider><ProductEditor stores={stores} onSaved={jest.fn()} onCancel={()=>{}}/></LanguageProvider>);
 expect(screen.getByRole('heading',{name:'صوّر السلعة ديالك'})).toBeVisible();
 expect(screen.queryByLabelText('عنوان المنتج')).toBeNull();
 next();expect(screen.getByRole('heading',{name:'شنو هي السلعة؟'})).toBeVisible();
 expect(screen.getByLabelText('عنوان المنتج')).toBeVisible();
 next();expect(screen.getByRole('heading',{name:'بشحال غادي تبيع؟'})).toBeVisible();
 expect(screen.getByLabelText('سعر الوحدة')).toBeVisible();
 next();expect(screen.getByRole('heading',{name:'راجع السلعة قبل النشر'})).toBeVisible();
 expect(screen.getByRole('button',{name:'اعتماد ونشر'})).toBeDisabled();
 expect(apiRequest).not.toHaveBeenCalled();
});
