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
function mount(save, lang = 'ar') {
  localStorage.setItem('jomla_lang',lang);
  let data = initial;
  apiRequest.mockImplementation(async (path, options) => {
    if (path === '/suppliers/me/profile') return owner;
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
  fireEvent.click(container.querySelector('.mo-quick button:last-child'));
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
