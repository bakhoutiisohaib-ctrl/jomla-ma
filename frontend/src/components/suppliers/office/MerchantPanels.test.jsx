import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../../i18n/LanguageContext';
import { setSession } from '../../../api/session';
import { apiRequest } from '../../../api/config';
import SupplierDashboard from '../SupplierDashboard';
import { cents, low } from './useOfficeBook';

jest.mock('../../../api/config', () => ({ apiRequest: jest.fn(), assetUrl: () => '' }));
const owner = { _id:'synthetic',role:'supplier',name:'المورد',city:'الرباط',merchantOffice:true };
const product = { _id:'item', name:'منتج الاختبار', isDraft:false, price:25, views:8, currency:'MAD', unit:'قطعة',
  stock:{quantity:10,min:2,cost:1500} };
const initial = { revision:1, clients:[],journal:[],documents:[],products:[product],
  totals:{credit:0,sales:0,profit:0,counter:0,site:0,cost:0,expenses:0} };
const uuid = window.crypto.randomUUID;
beforeEach(() => {
  window.crypto.randomUUID = () => '00000000-0000-4000-8000-000000000001';
  localStorage.clear();
  sessionStorage.clear();
  setSession('supplier-office-synthetic');
  apiRequest.mockReset();
});
afterEach(() => { window.crypto.randomUUID = uuid; });
function mount(save, lang = 'ar', loadSourcing) {
  localStorage.setItem('jomla_lang',lang);
  let data = initial;
  apiRequest.mockImplementation(async (path, options) => {
    if (path === '/suppliers/me/profile') return owner;
    if (loadSourcing && (path.startsWith('/sourcing?') || path.startsWith('/sourcing/'))) return loadSourcing(path);
    if (path === '/merchant-office') {
      if (options.method === 'POST') {
        const result = await save(options.body);
        data = result;
        return {id:options.body.key};
      }
      return data;
    }
    return {data:[],pagination:{pages:1,total:0},unreadCount:0};
  });
  return render(<LanguageProvider><SupplierDashboard supplier={owner} onBack={() => {}} onLogout={() => {}}/></LanguageProvider>);
}
const change = (label, value) => fireEvent.change(screen.getByLabelText(label),{target:{value}});


test.each([
  ['ar', 'فرص التوريد', 'طلبات توريد مفتوحة', 'الرسائل وطلبات الثمن'],
  ['fr', 'Demandes d’achat', 'Demandes de sourcing ouvertes', 'Messages et demandes de prix'],
  ['en', 'Buying requests', 'Open sourcing requests', 'Messages and quote requests']
])('one click to buying requests, with a confirmed total and plain labels (%s)', async (lang, label, title, messages) => {
  const { container } = mount(null, lang, async () => ({
    data: [{ _id:'r1', productName:'Synthetic boxes', quantity:25, unit:'kg' }],
    pagination: { total:21, pages:2 }
  }));
  const button = container.querySelector('.mo-quick [data-action=sourcing]');
  await waitFor(() => expect(button).toHaveTextContent('21'));
  expect(button).toHaveTextContent(label);
  expect(container.querySelector('aside.mo-side')).toHaveTextContent(messages);
  expect(container.querySelector('.mo-quick')).not.toHaveTextContent(/\b(POS|RFQs?)\b/i);
  expect(container.querySelector('aside.mo-side')).not.toHaveTextContent(/\b(POS|RFQs?)\b/i);
  fireEvent.click(button);
  expect(await screen.findByRole('heading', {name:title})).toBeVisible();
  expect(await screen.findByText('Synthetic boxes')).toBeVisible();
  expect(container.querySelector('[data-office-tab=sourcing]')).toBeTruthy();
  expect(apiRequest.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
});

test('sourcing shows the next page, then a confirmed empty state on refresh', async () => {
  let empty = false;
  const {container} = mount(null, 'ar', async path => ({
    data: empty ? [] : [{ _id:'r', productName:path.endsWith('&page=2') ? 'Second request' : 'First request' }],
    pagination:{total:empty ? 0 : 2, pages:empty ? 0 : 2}
  }));
  fireEvent.click(container.querySelector('.mo-quick [data-action=sourcing]'));
  expect(await screen.findByText('First request')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'التالي'}));
  expect(await screen.findByText('Second request')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'السابق'}));
  expect(await screen.findByText('First request')).toBeVisible();
  empty = true;
  fireEvent.click(screen.getByRole('button',{name:'تحديث الطلبات'}));
  expect(await screen.findByText(/ما كاين حتى طلب شراء/)).toBeVisible();
  expect(screen.queryByText('First request')).not.toBeInTheDocument();
});

test('a failed sourcing read is never displayed as zero or an empty list', async () => {
  let failed = true;
  const {container} = mount(null,'ar',async () => {
    if (failed) throw Error('Unable to read test opportunities');
    return {data:[],pagination:{total:0,pages:0}};
  });
  await screen.findByText('Unable to read test opportunities');
  const button = container.querySelector('.mo-quick [data-action=sourcing]');
  expect(button).not.toHaveTextContent('0');
  fireEvent.click(button);
  await screen.findByText('تعذر تحميل الطلبات.');
  expect(screen.queryByText(/ما كاين حتى طلب شراء/)).not.toBeInTheDocument();
  failed = false;
  fireEvent.click(screen.getByRole('button',{name:'تحديث الطلبات'}));
  expect(await screen.findByText(/ما كاين حتى طلب شراء/)).toBeVisible();
});

test.each([['POS','pos'], ['rfq','rfq'], ['طلبات الشراء','sourcing']])(
  'quick search still understands %s',async (query,tab) => {
    const {container} = mount();
    const input = screen.getByRole('searchbox',{name:'بحث عن منتج أو قسم'});
    fireEvent.change(input,{target:{value:query}});
    fireEvent.keyDown(input,{key:'Enter'});
    expect(container.querySelector('[data-office-tab='+tab+']')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('تحميل السجل…')).not.toBeInTheDocument());
  });

test('an untouched editor closes silently, but a real change stays protected until undone', async () => {
  const {container} = mount();
  const leave = () => fireEvent.click(container.querySelector('aside.mo-side nav button'));
  const camera = () => fireEvent.click(container.querySelector('.mo-camera'));
  camera();
  fireEvent.click(await screen.findByRole('button',{name:'إغلاق'}));
  leave();
  expect(container.querySelector('.mo-camera')).toBeVisible();
  expect(screen.queryByText('احفظ مسودتك قبل المغادرة')).not.toBeInTheDocument();
  camera();
  fireEvent.click(await screen.findByText('إضافة يدوية كمسودة'));
  change('عنوان المنتج','عينة');
  leave();
  expect(screen.getByText('احفظ مسودتك قبل المغادرة')).toBeVisible();
  fireEvent.click(screen.getByText('البقاء في المحرر'));
  expect(screen.getByLabelText('عنوان المنتج')).toHaveValue('عينة');
  change('عنوان المنتج','');
  leave();
  expect(await screen.findByText('منتج الاختبار')).toBeVisible();
  expect(screen.queryByText('احفظ مسودتك قبل المغادرة')).not.toBeInTheDocument();
  expect(apiRequest.mock.calls.some(([, options]) => ['POST','PUT'].includes(options?.method))).toBe(false);
});

test('centimes and low stock are exact, never inferred from an absent count', () => {
  expect(cents('13,09')).toBe(1309);
  expect(cents('0.001')).toBeNaN();
  expect(low({stock:null})).toBe(false);
  expect(low({stock:{quantity:2,min:2}})).toBe(true);
});
test.each([['ar','صوّر وأضف سلعتك'],['fr','Photographier et ajouter'],['en','Take a photo and add a product']])(
  'camera precedes store summary and actions (%s)', async (lang, label) => {
    const {container} = mount(null,lang);
    expect(await screen.findByText(label)).toBeVisible();
    expect(container.querySelector('.mo-camera + .mo-summary + .mo-quick')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('.mo-quick button')).not.toBeDisabled());
    fireEvent.click(screen.getByText(label));
    expect(container.querySelector('[data-office-tab="add"]')).toBeTruthy();
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('input[type=file][capture=environment]')).toBeTruthy();
    expect(dialog.querySelectorAll('input[type=file]')).toHaveLength(2);
  });
test('counter checkout requires a client for credit, posts integer amounts, then opens the confirmed receipt', async () => {
  const save = jest.fn(async row => ({...initial,revision:2,documents:[{
    ...row,id:row.key,number:2,date:'2026-12-13',client:{name:row.clientName},total:5000,credit:2500
  }]}));
  const {container} = mount(save);
  await waitFor(() => expect(container.querySelector('.mo-quick button')).not.toBeDisabled());
  fireEvent.click(container.querySelector('.mo-quick button'));
  fireEvent.click(await screen.findByText('منتج الاختبار'));
  change(/الكمية ·/, '2');
  fireEvent.click(screen.getByText('جزء من الثمن'));
  change(/المبلغ المدفوع/, '25');
  expect(screen.getByText('تأكيد البيع')).toBeDisabled();
  change('الزبون','new');
  change('اسم الزبون','زبون الاختبار');
  fireEvent.click(screen.getByText('تأكيد البيع'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('زبون الاختبار');
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    kind:'sale',paid:2500,revision:1,clientName:'زبون الاختبار',lines:[{productId:'item',price:2500,quantity:2}]
  }));
});
test('lost acknowledgement sends the original operation key, never an edited duplicate', async () => {
  const save = jest.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce({...initial,revision:2});
  const {container} = mount(save);
  await waitFor(() => expect(container.querySelector('.mo-quick button')).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button',{name:'تسجيل مصروف'}));
  change('نوع المصروف','النقل');
  change('المبلغ (درهم)','10.50');
  fireEvent.submit(container.ownerDocument.querySelector('.mo-form'));
  fireEvent.click(await screen.findByText('التحقق من العملية'));
  expect(await screen.findByText('تسجّلت العملية')).toBeVisible();
  expect(save.mock.calls[0][0]).toEqual(save.mock.calls[1][0]);
  expect(save.mock.calls[0][0].value).toBe(1050);
});

test('opening a negotiation refreshes the owner count; a failed focus refresh hides stale stock without losing the draft', async () => {
  const request = {_id:'r-15',buyerName:'تاجر',status:'pending',quantity:12,currency:'MAD',
    productId:{_id:product._id,name:product.name,unit:product.unit}};
  let available = 2;
  apiRequest.mockImplementation(async path => {
    if (path === '/suppliers/me/profile') return owner;
    if (path === '/rfq/supplier') return {data:[request]};
    if (path === '/rfq/r-15/thread') return {rfq:request,thread:{rfqId:request._id,status:'open',messages:[]},offers:[]};
    if (path === '/merchant-office') {
      if (available == null) throw Error('unavailable');
      return {...initial,products:[{...product,stock:{...product.stock,unit:product.unit,quantity:15,reserved:15-available,available}}]};
    }
    return {data:[],pagination:{pages:1,total:0},unreadCount:0};
  });
  const {container} = render(<LanguageProvider><SupplierDashboard supplier={owner} onBack={()=>{}} onLogout={()=>{}}/></LanguageProvider>);
  await waitFor(()=>expect(container.querySelector('.mo-focus')).toHaveTextContent('ناقص 10'));
  available = 7;
  fireEvent.click(container.querySelector('.mo-focus button'));
  expect(await screen.findByText('ناقص 5 · المتاح 7 من 12 قطعة')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/سعر الوحدة/),{target:{value:'25'}});
  expect(screen.getByText(/مجموع العرض/).textContent).toContain('300');
  available = null;
  fireEvent.focus(window);
  expect(await screen.findByText(/المخزون غير مؤكد/)).toBeInTheDocument();
  expect(screen.getByLabelText(/سعر الوحدة/)).toHaveValue(25);
  available = 15;
  fireEvent.focus(window);
  expect(await screen.findByText('المطلوب 12 قطعة · المتاح 15')).toBeInTheDocument();
  expect(screen.getByLabelText(/سعر الوحدة/)).toHaveValue(25);
  expect(apiRequest.mock.calls.some(([path])=>path.endsWith('/respond'))).toBe(false);
});

const opportunity = { _id:'buy-1',status:'open',quotes:[],productName:product.name,quantity:12,unit:product.unit,
  buyerCity:'طنجة',createdAt:'2026-12-10T10:00:00Z',notes:'تسليم صباحا' };
const buyingPage = {data:[opportunity],pagination:{total:1,pages:1}};

test.each([['ar','فرصة توريد','تأكد من المخزون'],['fr','Demande d’achat','Vérifier le stock'],
  ['en','Buying request','Check stock']])('an owner can review a matched request without posting an offer (%s)', async (lang,title,hint) => {
  const {container} = mount(null,lang,async path => path === '/sourcing/buy-1' ? {...opportunity} : buyingPage);
  await waitFor(() => expect(container.querySelector('.mo-focus')).toHaveTextContent(title));
  expect(container.querySelector('.mo-task-row')).toHaveTextContent(hint);
  expect(apiRequest.mock.calls.some(([path]) => path === '/sourcing?status=open&limit=100')).toBe(true);
  fireEvent.click(container.querySelector('.mo-focus button'));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog).toHaveTextContent(hint));
  expect(dialog).toHaveTextContent('12 قطعة');
  expect(dialog).toHaveTextContent('تسليم صباحا');
  expect(apiRequest.mock.calls.some(([path,opt]) => path === '/sourcing/buy-1' && opt.cache === 'no-store')).toBe(true);
  expect(apiRequest.mock.calls.some(([,opt]) => opt?.method === 'POST')).toBe(false);
});

test('changed buyer terms are rechecked before opening the offer form', async () => {
  const {container} = mount(null,'ar',async path => path === '/sourcing/buy-1' ? {...opportunity,quantity:35} : buyingPage);
  await waitFor(() => expect(container.querySelector('.mo-focus')).toHaveTextContent('فرصة توريد'));
  fireEvent.click(container.querySelector('.mo-focus button'));
  expect(await screen.findByText(/تبدّل الطلب/)).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(apiRequest.mock.calls.some(([,opt]) => opt?.method === 'POST')).toBe(false);
});
