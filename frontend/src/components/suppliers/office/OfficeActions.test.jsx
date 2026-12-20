import { render, screen, fireEvent, within } from '@testing-library/react';
import { LanguageProvider } from '../../../i18n/LanguageContext';
import { age, compare, nowLocal, productActivity, remaining, prioritise } from './officeInsights';
import { low } from './useOfficeBook';
import { quoteStock } from './quoteCheck';
import OfficeHome from './OfficeHome';
import ActivityReport from './ActivityReport';
import { ReminderForm, OrderForm, ReturnForm } from './FlowForms';
import MerchantPanels from './MerchantPanels';
import { Checkout } from './RegisterForms';

const product = { _id:'p', name:'قميص',unit:'قطعة', price:25, views:180, isDraft:false, currency:'MAD',
  stock:{quantity:12,available:2,reserved:10,min:2,cost:1500} };
const line = {productId:'p',name:'قميص',quantity:2,price:2500,cost:1500,unit:'قطعة'};
const client = {id:'c',name:'عميل',spent:5000,credit:2500,lastPurchase:'2023-01-01T10:00:00Z'};
const doc = {id:'s',date:'2026-12-06T18:00:00Z',kind:'sale',source:'counter',total:5000,paid:2500,credit:2500,net:5000,
  number:5,client,lines:[line]};
const book = { products:[product], clients:[client], documents:[doc], journal:[], reminders:[], shipments:[],
  totals:{credit:2500,profit:2000,sales:5000,counter:5000,site:0,cost:3000,expenses:0} };
const props = {book,scope:'fixture',stores:[],requests:[],notices:[],onTab:jest.fn(),onRequest:jest.fn(),onNotice:jest.fn(),
  loaded:{notifications:true,rfq:true},open:jest.fn()};
const show = node => render(<LanguageProvider>{node}</LanguageProvider>);
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); });

test('a due collection wins over newer inquiries, and show all never redirects to unrelated notifications', () => {
  const requests = Array.from({length:8},(_,i) => ({_id:String(i),buyerName:'تاجر '+i,status:'pending',quantity:5,
    createdAt:'2025-01-0'+(i+1)+'T13:00:00Z'})).reverse();
  const due = {id:'rem', target:'credit',targetId:'s',name:'الزبون المدين',due:'2001-02-03'};
  const {container} = show(<OfficeHome {...props} requests={requests} book={{...book,reminders:[due]}}/>);
  const focus = container.querySelector('.mo-camera + .mo-focus');
  expect(focus).toHaveTextContent('الزبون المدين');
  fireEvent.click(within(focus).getByText(/الزبون المدين/));
  expect(props.open).toHaveBeenCalledWith('payment',doc);
  expect(container.querySelectorAll('.mo-task-row')).toHaveLength(6);
  fireEvent.click(within(focus).getByText(/المهام/));
  expect(container.querySelectorAll('.mo-task-row')).toHaveLength(10);
  fireEvent.click(within(container.querySelector('.mo-attention')).getByRole('button',{name:'طلبات'}));
  expect(container.querySelector('.mo-task-row')).toHaveTextContent('تاجر 0');
  fireEvent.click(screen.getByText(/عرض الكل \(8\)/));
  fireEvent.click(screen.getByText(/تاجر 7/));
  expect(props.onRequest).toHaveBeenCalledWith(requests[0]);
  expect(props.onTab).not.toHaveBeenCalled();
});

test('preference cannot bury a higher priority or mix a future date with overdue tasks', () => {
  const ranks = [{rank:2,type:'orders',when:'A',id:'a'},{rank:2,type:'messages',when:'B',id:'b'},
    {rank:0,type:'credit',when:'D',id:'c'},{rank:4,type:'follow',when:'A',id:'d'}];
  expect(prioritise(ranks,'messages').map(r => r.id)).toEqual(['c','b','a','d']);
});

test('a private reminder uses a Morocco date and time without sending to the customer', () => {
  const save = jest.fn();
  show(<ReminderForm target={{target:'client',targetId:client.id,name:client.name}} save={save}/>);
  fireEvent.change(screen.getByLabelText('تاريخ المتابعة'),{target:{value:'2026-12-14'}});
  fireEvent.change(screen.getByLabelText('الوقت بتوقيت المغرب'),{target:{value:'09:00'}});
  fireEvent.change(screen.getByLabelText('ملاحظة خاصة'),{target:{value:'لون القميص'}});
  fireEvent.click(screen.getByText('حفظ الموعد'));
  expect(save).toHaveBeenCalledWith({kind:'reminder',target:'client',targetId:'c',note:'لون القميص',due:'2026-12-14',time:'09:00'});
});

test('the inactivity filter uses last real sale, not the outstanding balance or new contacts', () => {
  const clients = [client,{id:'2',name:'زبون جديد',credit:0,spent:0},{id:'3',name:'زبون حالي',credit:0,spent:50,lastPurchase:new Date().toISOString()}];
  show(<MerchantPanels {...props} profile={{id:'u'}} tabs={[]} tab="clients" office={{book:{...book, clients}}}/>);
  fireEvent.click(screen.getByText('بلا شراء منذ 30 يوم'));
  expect(screen.getByText('عميل')).toBeInTheDocument();
  expect(screen.queryByText('زبون جديد')).not.toBeInTheDocument();
  expect(screen.queryByText('زبون حالي')).not.toBeInTheDocument();
});

test('stock screens and checkout use availability not physical stock', () => {
  expect(low(product)).toBe(true);
  expect(remaining(product)).toBe(2);
  show(<Checkout kind="pos" book={book} save={jest.fn()}/>);
  fireEvent.click(screen.getByText('قميص'));
  fireEvent.change(screen.getByLabelText(/الكمية ·/),{target:{value:'3'}});
  expect(screen.getByText('تأكيد البيع')).toBeDisabled();
});

test('recording an already reserved delivery uses its own hold and not remaining free stock', () => {
  const save = jest.fn();
  const held = {...book,shipments:[{rfqId:'r',quantity:10,stage:'delivered'}]};
  show(<Checkout kind="sale" book={held} target={{rfqId:'r',client,lines:[{...line,quantity:10}]}} save={save}/>);
  fireEvent.click(screen.getByText('تأكيد البيع'));
  expect(save).toHaveBeenCalledWith({kind:'sale',rfqId:'r',paid:25000});
});

test('manual dispatch keeps a tracking reference and needs a separate confirmation', () => {
  const save = jest.fn();
  const r = {_id:'q',buyerName:'عميل',decision:{agreement:{unit:product.unit,quantity:10,totalPrice:250,currency:'MAD',product:{id:'p',name:'قميص'}}}};
  show(<OrderForm book={{...book,shipments:[{rfqId:'q',stage:'prepared'}]}} target={r} save={save}/>);
  fireEvent.click(screen.getByText('تسجيل الإرسال'));
  fireEvent.change(screen.getByLabelText(/رقم التتبع/),{target:{value:'T123'}});
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('تأكيد · تسجيل الإرسال'));
  expect(save).toHaveBeenCalledWith({kind:'shipment',rfqId:'q',stage:'shipped',tracking:'T123'});
});

test('return form credits the debt first; confirms any actual refund explicitly', () => {
  const save = jest.fn();
  show(<ReturnForm target={doc} save={save}/>);
  fireEvent.change(screen.getByLabelText('السبب'),{target:{value:'مقاس'}});
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/الكمية الراجعة/),{target:{value:'2'}});
  fireEvent.click(screen.getByText('تأكيد الإرجاع'));
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('تأكيد الإرجاع'));
  expect(save).toHaveBeenCalledWith({kind:'return',saleId:'s',productId:'p',quantity:2,reason:'مقاس',restock:true,confirmRefund:2500});
});

test('Casablanca date boundaries, refunds on return day and collections never inflate sales', () => {
  expect(nowLocal(new Date('2026-12-12T23:15:00Z')).day).toBe('2026-12-12');
  expect(age('2026-12-06T23:15:00Z','2026-12-13')).toBe(7);
  const journal = [{kind:'return',date:'2026-12-12T17:00:00Z',saleId:'s',productId:'p',quantity:1,value:2500,restock:true},
    {kind:'payment',date:'2026-12-12T17:00:00Z',value:1000},{kind:'expense',date:'2026-12-11T12:00:00Z',value:500}];
  const [current,previous] = compare({...book,journal},7,new Date('2026-12-13T23:00:00Z'));
  expect(current).toMatchObject({sales:-2500,profit:-1500,cost:-1500,expenses:500});
  expect(previous).toMatchObject({sales:5000,profit:2000});
});

test('product insights separate interest from ordered units and do not forecast on an empty week', () => {
  const requests = [{productId:{_id:'p'},status:'accepted'},{productId:'p',status:'pending'}];
  const [info] = productActivity(book,requests,'2026-12-13');
  expect(info).toMatchObject({inquiries:2,accepted:1,units:2,week:0});
  expect(info.cover).toBeUndefined();
});

const inventoryItem = { ...product, stock:{...product.stock,unit:product.unit} };
const inquiry = { _id:'pending-1', buyerName:'تاجر', quantity:12, currency:'MAD', status:'pending',
  productId:{_id:'p',name:product.name,unit:product.unit} };

test('a shortage is shown inside the existing shortcut, with the correct product and action in the queue', () => {
  const {container} = show(<OfficeHome {...props} requests={[inquiry]} book={{...book,products:[inventoryItem]}}/>);
  const focus = container.querySelector('.mo-camera + .mo-focus');
  expect(focus).toHaveTextContent('ناقص 10 · المتاح 2 من 12');
  expect(container.querySelector('.mo-task-row')).toHaveTextContent('قميص · ناقص 10 · المتاح 2 من 12 قطعة');
  fireEvent.click(within(focus).getByText(/ناقص 10/));
  expect(props.onRequest).toHaveBeenCalledWith(inquiry);
  expect(props.open).not.toHaveBeenCalled();
});

test('stock coverage excludes holds and distinguishes an empty count from an unknown count', () => {
  expect(quoteStock(inquiry,inventoryItem)).toMatchObject({missing:10,available:2,unitCost:1500});
  expect(quoteStock({...inquiry,quantity:2},inventoryItem).missing).toBe(0);
  expect(quoteStock(inquiry,{...inventoryItem,stock:{...inventoryItem.stock,available:0,reserved:12}}).missing).toBe(12);
  expect(quoteStock({...inquiry,currency:'EUR'},inventoryItem).unitCost).toBeNull();
  for (const item of [null, {...inventoryItem,_id:'other'}, {...inventoryItem,stock:null},
    {...inventoryItem,unitChanged:true}, {...inventoryItem,stock:{...inventoryItem.stock,unit:'صندوق'}},
    {...inventoryItem,stock:{...inventoryItem.stock,available:12}}, {...inventoryItem,stock:{...inventoryItem.stock,reserved:-1}}]) {
    expect(quoteStock(inquiry,item)).toBeNull();
  }
  expect(quoteStock({...inquiry,offer:{productSnapshot:{id:'p',unit:'صندوق'}}},inventoryItem)).toBeNull();
  expect(quoteStock({...inquiry,quantity:0},inventoryItem)).toBeNull();
});

test('French shortcut keeps both figures compact while the task list preserves product details', () => {
  localStorage.setItem('jomla_lang','fr');
  const {container} = show(<OfficeHome {...props} requests={[inquiry]} book={{...book,products:[inventoryItem]}}/>);
  expect(container.querySelector('.mo-focus')).toHaveTextContent('Proposer un prix');
  expect(container.querySelector('.mo-focus small')).toHaveTextContent('Manque 10 · Dispo 2/12');
  expect(container.querySelector('.mo-task-row')).toHaveTextContent('قميص · Manque 10 · Dispo : 2 sur 12 قطعة');
});

test('a forecast can precede the minimum threshold, and never duplicates a stock task', () => {
  const today = new Date().toISOString();
  const documents = [{...doc,date:today,lines:[{...line,quantity:7}]}];
  const journal = [{kind:'count',unit:'قطعة',productId:'p',date:'2020-01-01T12:00:00Z'}];
  const above = {...inventoryItem,stock:{...inventoryItem.stock,min:1}};
  const {container,rerender} = show(<OfficeHome {...props} book={{...book,products:[above],documents,journal}}/>);
  expect(container.querySelector('.mo-focus small').textContent).toBe('يكفي يومين تقريباً');
  expect(container.querySelector('.mo-task-row')).toHaveTextContent('المتاح: 2 قطعة · مبيعات آخر 7 أيام · 7 قطعة');
  fireEvent.click(container.querySelector('.mo-task-row button'));
  expect(props.open).toHaveBeenCalledWith('count',above);
  rerender(<LanguageProvider><OfficeHome {...props} book={{...book,products:[inventoryItem],documents,journal}}/></LanguageProvider>);
  expect(container.querySelectorAll('.mo-task-row')).toHaveLength(1);
});

test('the advice identifies the amount of the sales decline and switches with the reporting period', () => {
  const ago = days => new Date(Date.now() - 86400000 * days).toISOString();
  const documents = [{...doc,id:'a',date:ago(0),total:70000,lines:[{...line,quantity:28}]},
    {...doc,id:'b',date:ago(10),total:100000,lines:[{...line,quantity:40}]}];
  show(<ActivityReport {...props} book={{...book,documents}}/>);
  expect(screen.getByText(/نقصت المبيعات الصافية/)).toHaveTextContent('300');
  fireEvent.click(screen.getByRole('button',{name:'30 يوم'}));
  expect(screen.queryByText(/نقصت المبيعات الصافية/)).not.toBeInTheDocument();
});

test('an inactive customer opens an editable private reminder, without an automatic write', () => {
  const inactive = {...client,credit:0};
  const registers = {...book,products:[],clients:[inactive],documents:[{...doc,client:inactive,date:inactive.lastPurchase}]};
  const {container} = show(<OfficeHome {...props} book={registers}/>);
  expect(container.querySelector('.mo-focus')).toHaveTextContent('اقتراح متابعة');
  expect(props.open).not.toHaveBeenCalled();
  fireEvent.click(container.querySelector('.mo-task-row button'));
  expect(props.open).toHaveBeenCalledWith('reminder',{target:'client',targetId:'c',name:'عميل',note:expect.stringContaining('قميص')});
});

test('direct requests keep priority and only three sourcing suggestions enter the home queue', () => {
  const opportunities = new Map(Array.from({length:8},(_,i) => [i,{score:i,product,free:10,
    request:{_id:'r'+i,quantity:1,unit:product.unit,productName:'طلب '+i}}]));
  const onOpportunity = jest.fn();
  const {container} = show(<OfficeHome {...props} requests={[inquiry]} opportunities={opportunities} onOpportunity={onOpportunity}/>);
  expect(container.querySelector('.mo-focus')).toHaveTextContent('جاوب على طلب الثمن');
  expect(container.querySelectorAll('.mo-task-row')).toHaveLength(5);
  expect(screen.queryByText(/فرصة توريد · طلب 4/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText(/فرصة توريد · طلب 7/));
  expect(onOpportunity).toHaveBeenCalledWith(opportunities.get(7).request);
});

test('the greeting opens the oldest unanswered request without hiding an urgent collection', () => {
  const earlier = {...inquiry, _id:'early', createdAt:'2026-03-01T08:00:00Z'};
  const recent = {...inquiry, _id:'recent', createdAt:'2026-03-02T08:00:00Z'};
  const due = {id:'rem', target:'credit',targetId:'s',name:'الزبون المدين',due:'2001-02-03'};
  const {container} = show(<OfficeHome {...props} requests={[recent, {...earlier,_id:'done',status:'accepted'}, earlier]}
    book={{...book,reminders:[due]}}/>);
  const reply = within(container.querySelector('.mo-greeting')).getByRole('button',{name:/طلبات خاصها جواب.*2/});
  fireEvent.click(reply);
  expect(props.onRequest).toHaveBeenCalledWith(earlier);
  expect(container.querySelector('.mo-camera + .mo-focus')).toHaveTextContent('الزبون المدين');
});
