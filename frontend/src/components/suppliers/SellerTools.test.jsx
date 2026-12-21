import { apiRequest } from '../../api/config';
import { setSession, clearSession } from '../../api/session';
import { readCatalogue, priceChange, commitPrices } from './sellerData';
import { forecast, demandRows, marketComparison } from './marketSignals';
import { matchRequests } from './office/opportunities';
import { profitability, idleStock } from './office/profitability';

jest.mock('../../api/config',()=>({apiRequest:jest.fn()}));
beforeEach(()=>{apiRequest.mockReset();setSession('seller');});
afterEach(()=>clearSession());

const p={_id:'a'.repeat(24),name:'قميص قطني XL',city:'طنجة',currency:'MAD',unit:'قطعة',
  price:25,priceTiers:[{minQty:50,price:20.1}],isDraft:false,editRevision:4,pricingMode:'fixed',moq:10,
  createdAt:'2026-09-01T12:00:00Z'};
const now=new Date('2026-12-21T12:00:00Z');
const ago=days=>new Date(now.getTime()-days*86400000).toISOString();

test('forecast abstains for short, sparse and untrustworthy histories',()=>{
  expect(forecast(Array(10).fill(3))).toBe(3);
  expect(forecast(Array(9).fill(3))).toBeNull();
  expect(forecast([0,0,0,0,0,0,1,1,1,1])).toBeNull();
  expect(forecast([3,3,3,3,3,3,3,3,3,60])).toBeNull();
});

test('quotes use separate rolling weeks, no future or in-progress quotes and no fabricated history',()=>{
  const rows=demandRows([{...p,_id:'new',createdAt:ago(2)},p],
    [0,1,7,14,-1].map(n=>({createdAt:ago(n),productId:{_id:p._id},status:n===0?'accepted':n===1?'creating':'pending'})),now.getTime());
  expect(rows[0]).toMatchObject({current:1,accepted:1,previous:1,estimate:null});
  expect(rows[1]).toMatchObject({current:0,previous:null,estimate:null});
});

test('one comparable price per outside seller at the same quantity, currency, unit, material and size',()=>{
  const offer=(id,unitPrice,patch={})=>({...p,supplierId:{_id:id},quote:{total:unitPrice*10,unitPrice,kind:'fixed'},...patch});
  const offers=[offer('us',25),offer('us',2,{_id:'other'}),offer('a',21,{name:'Cotton shirt XL'}),
    offer('a',24),offer('b',23),offer('c',90,{unit:'kg'}),offer('d',90,{currency:'USD'}),
    offer('e',1,{moq:11}),offer('f',2,{name:'قميص قطني M'}),offer('g',3,{name:'قميص حرير XL'})];
  const data={anchorId:p._id,total:offers.length,familyKnown:true,quantity:10,offers,currency:'MAD',unit:p.unit};
  expect(marketComparison(data,p,'us',10)).toEqual({ours:25,count:2,median:22});
  for(const patch of [{familyKnown:false},{quantity:20},{total:100},{offers:[],total:0}]){
    expect(marketComparison({...data,...patch},p,'us',10)).toBeNull();
  }
});

test('multilingual leads respect quantity, inventory, size, replies and sales unit',()=>{
  const row={_id:'1',productName:'Chemise coton XL',quantity:12,unit:'pcs',status:'open',quotes:[]};
  const rows=[row,{...row,_id:'2',buyerCity:p.city},{...row,_id:'3',productName:'قميجة قطنية M'},
    {...row,_id:'4',unit:'kg'},{...row,_id:'5',quantity:9},{...row,_id:'6',quotes:[{}]}];
  expect([...matchRequests(rows,[p]).keys()]).toEqual(['2','1']);
  expect(matchRequests(rows,[{...p,availability:'out_of_stock'}]).size).toBe(0);
  const counted={...p,_id:'counted',stock:{unit:p.unit,quantity:14,reserved:2,available:12}};
  expect(matchRequests(rows,[p,counted]).get('1').product._id).toBe('counted');
});

const line={productId:p._id,name:p.name,unit:p.unit,price:2500,cost:1200,quantity:3};
const sale={id:'s',date:ago(1),kind:'sale',client:{id:'c',name:'تاجر'},lines:[line],paid:0,shipping:500};
const back={kind:'return',saleId:'s',productId:p._id,quantity:1,value:2500,date:ago(0)};
test('profit excludes shipping/overhead, includes credit, and restores cost only for restocked returns',()=>{
  const book={documents:[sale],journal:[{kind:'expense',date:ago(1),value:2400}]};
  expect(profitability(book,7,now).products[0]).toMatchObject({profit:3900,margin:52,units:3});
  book.journal.push(back);
  expect(profitability(book,7,now).customers[0]).toMatchObject({profit:1400,orders:1});
  book.journal=[{...back,restock:true}];
  expect(profitability(book,7,now).products[0]).toMatchObject({profit:2600,units:2});
  book.documents=[{...sale,date:ago(10)}];
  expect(profitability(book,7,now).products[0]).toMatchObject({profit:-1300,margin:null});
  expect(profitability({...book,documents:[]},7,now)).toBeNull();
});

test('idle capital requires an old count and excludes reservations and recent activity',()=>{
  const stock={unit:p.unit,quantity:17,available:12,reserved:5,cost:1200};
  const count={kind:'count',date:ago(31),quantity:17,productId:p._id,unit:p.unit};
  const book={products:[{...p,stock}],journal:[count],documents:[]};
  expect(idleStock(book,now)[0].capital).toBe(14400);
  expect(idleStock({...book,documents:[sale]},now)).toEqual([]);
  expect(idleStock({...book,journal:[count,{...count,date:ago(2)}]},now)).toEqual([]);
});

test('review rounds once to the cent and excludes drafts, hidden, invalid and on-request listings',()=>{
  expect(priceChange(p,500)).toEqual({id:p._id,revision:4,price:26.25,tiers:[21.11]});
  expect(priceChange(p,-500).price).toBe(23.75);
  for(const patch of [{isDraft:true},{pricingMode:'on_request'},{moderationStatus:'hidden'},{price:0.001}]){
    expect(priceChange({...p,...patch},500)).toBeNull();
  }
  for(const rate of [-10000,0,10001,0.1])expect(priceChange(p,rate)).toBeNull();
});

test('catalogue rejects repeated pages and sessions changed during a read',async()=>{
  apiRequest.mockResolvedValueOnce({data:[p],next:p._id}).mockResolvedValueOnce({data:[p],next:null});
  await expect(readCatalogue(new AbortController().signal)).rejects.toThrow();
  apiRequest.mockImplementationOnce(async()=>{setSession('other');return {data:[p],next:null};});
  await expect(readCatalogue(new AbortController().signal)).rejects.toThrow();
});

test('500 reviewed prices use 50 bounded batches and keep the same replay key',async()=>{
  const rows=Array.from({length:500},(_,i)=>({...priceChange(p,500),id:String(i)}));
  const respond=async(url,{body})=>({results:body.items.map(r=>({id:r.id,revision:r.revision+1,status:'saved'}))});
  apiRequest.mockImplementation(respond);
  const progress=jest.fn(),signal=new AbortController().signal;
  expect((await commitPrices(rows,'same',signal,progress)).size).toBe(500);
  expect(apiRequest).toHaveBeenCalledTimes(50);
  expect(progress).toHaveBeenLastCalledWith(500);
  apiRequest.mockReset().mockImplementationOnce(respond).mockRejectedValueOnce(Error());
  const stopped=await commitPrices(rows,'same',signal,progress);
  expect(stopped.size).toBe(20);
  expect(stopped.get('9')).toBe('saved');
  expect(stopped.get('10')).toBe('uncertain');
  expect(apiRequest.mock.calls[1][1].headers['Idempotency-Key']).toBe('same');
});
