import { matchRequests, matchText, nextCustomer, stillOpen } from './opportunities';
import { productActivity, profitReview } from './officeInsights';

const product = { _id:'p',name:'قميص قطن ٤٢',unit:'قطعة',currency:'MAD',isDraft:false,
  stock:{unit:'قطعة',quantity:12,reserved:8,available:4} };
const row = { _id:'r',productName:'طلب شراء قَمِيص قطن 42 بالجملة',unit:'pièces',quantity:5,
  buyerCity:'طنجة',quotes:[],status:'open' };
const en = (a,b,c) => c;

test('normalized Arabic, Latin variants and unit aliases retain the actual quantity minus holds', () => {
  const matches = matchRequests([row,row],[product]);
  expect(matches.size).toBe(1);
  expect(matchText(en,matches.get('r'))).toBe('قميص قطن ٤٢ · Short by 1 قطعة');
  const francais = {...product,name:'Thé VERT bio',unit:'kg',stock:null};
  const match = matchRequests([{...row,productName:'Recherche the vert en gros',unit:'كيلوغرام'}],[francais]).get('r');
  expect(matchText(en,match)).toBe('Thé VERT bio · Check stock');
});

test('the best matching stocked product is selected only once, inconsistent quantities remain unknown', () => {
  const free = {...product,_id:'p2',stock:{...product.stock,reserved:4,available:8}};
  expect(matchRequests([row],[product,free]).get('r')).toMatchObject({product:free,free:8});
  expect(matchRequests([row],[{ ...product,stock:{...product.stock,available:12} }]).get('r').free).toBeNull();
  expect(matchRequests([row],[{ ...product,stock:{...product.stock,unit:'box'} }]).get('r').free).toBeNull();
});

test('no suggestion for a different variant, unit, draft or hidden product', () => {
  for (const change of [{name:'قميص قطن 43'},{name:'قميص قطن 42 XL'},{unit:'صندوق'},{unitChanged:true},
    {isDraft:true},{isDraft:undefined},{moderationStatus:'hidden'}]) {
    expect(matchRequests([row],[{...product,...change}]).size).toBe(0);
  }
  expect(matchRequests([{...row,productName:'قميص'}],[{...product,name:'قميص ممتاز'}]).size).toBe(0);
});

test('skip answered, pending, malformed and closed requests, and refuse stale details', () => {
  expect(stillOpen(row,{...row})).toBe(true);
  for (const change of [{status:'closed'},{status:'quoted'},{quotes:[{}]},{quotes:undefined},{operation:{}},
    {offerRecovery:{}},{_id:'../../other'},{quantity:0},{quantity:1.2},{quantity:'5'}]) {
    const changed = {...row,...change};
    expect(matchRequests([changed],[product]).size).toBe(0);
    expect(stillOpen(row,changed)).toBe(false);
  }
  for (const change of [{_id:'other'},{quantity:6},{notes:'XL'},{targetPrice:100},{unit:'pcs'},{buyerCity:'فاس'}]) {
    expect(stillOpen(row,{...row,...change})).toBe(false);
  }
});

const today = '2026-12-15';
const line = {name:product.name,unit:product.unit,productId:'p',quantity:17,returned:3};
const sale = {kind:'sale',date:'2026-12-14T12:00:00Z',lines:[line]};
const audit = {kind:'count',productId:'p',unit:product.unit,date:'2026-12-09T12:00:00Z'};
const forecast = (documents,journal = [],p = product) => productActivity({documents,journal,products:[p]},[],today)[0];

test('forecast requires history of the same product and unit and nets returns and reservations', () => {
  const unrelated = {...sale,date:audit.date,lines:[{...line,productId:'unrelated'}]};
  expect(forecast([unrelated,sale]).cover).toBeUndefined();
  expect(forecast([sale],[{...audit,unit:'kg'}]).cover).toBeUndefined();
  expect(forecast([sale],[audit])).toMatchObject({cover:2,week:14,units:14});
  expect(forecast([sale],[audit],{...product,stock:null}).cover).toBeUndefined();
  expect(forecast([sale],[audit],{...product,unitChanged:true}).cover).toBeUndefined();
  expect(forecast([{...sale,lines:[{...line,returned:17}]}],[audit]).cover).toBeUndefined();
  expect(forecast([{...sale,date:'2026-12-16T08:00:00Z'}],[audit]).cover).toBeUndefined();
  expect(forecast([{...sale,date:audit.date}]).cover).toBe(2);
});

test('a profit decline highlights the largest adverse movement only with an earlier sales baseline', () => {
  const prev = {sales:1000,cost:400,expenses:100,profit:500};
  expect(profitReview({...prev,sales:700,expenses:200,profit:100},prev)).toEqual({key:'sales',delta:300});
  expect(profitReview({...prev,cost:700,profit:200},prev)).toEqual({key:'cost',delta:300});
  expect(profitReview({...prev,expenses:400,profit:200},prev)).toEqual({key:'expenses',delta:300});
  expect(profitReview(prev,prev)).toBeNull();
  expect(profitReview({...prev,profit:-50},{sales:0,profit:0})).toBeNull();
});

test('one private follow-up at the 30 day threshold, skipping debts, missing purchases and prior reminders', () => {
  const client = {id:'c',credit:0,name:'متجر',lastPurchase:'2026-11-15T10:00:00Z'};
  const older = {...client,id:'old',lastPurchase:'2026-10-12T10:00:00Z'};
  const book = {clients:[client,older],journal:[],reminders:[],documents:[
    {...sale,client,net:150,date:client.lastPurchase,lines:[{...line,name:'returned',returned:17},line]}]};
  expect(nextCustomer(book,today).client).toBe(older);
  const reminder = {target:'client',targetId:'old'};
  expect(nextCustomer({...book,reminders:[reminder]},today)).toEqual({client,days:30,item:product.name});
  expect(nextCustomer({...book,journal:[{...reminder,kind:'done',date:sale.date}]},today).client).toBe(client);
  expect(nextCustomer({...book,clients:[{...older,credit:1},{...client,lastPurchase:null},
    {...client,lastPurchase:'invalid'},{...client,lastPurchase:'2026-11-16T10:00:00Z'}]},today)).toBeNull();
});

test.each(['قميص قطني XL','قمصان قطنية XL','القميص القطني xl','قميجة قطن XL','طلب شراء قمايج قطنية XL بالجملة'])(
  'conservative local equivalents preserve the requested variant and units for %s', productName => {
    const item = {...product,name:'قميص قطني XL'};
    const request = {...row,productName};
    const match = matchRequests([request],[item]).get(row._id);
    expect(match.request.productName).toBe(productName);
    expect(match.product).toBe(item);
    for (const name of ['قميص قطني M','قميص قطني XXL','قميص قطني','قميص كتان XL','قميص قطني XL 42']) {
      expect(matchRequests([request],[{...item,name}]).size).toBe(0);
    }
    expect(matchRequests([{...request,unit:'kg'}],[item]).size).toBe(0);
  }
);

test('Darija aliases do not weaken model matching and exact wording breaks a tie', () => {
  const request = {...row,productName:'شارجور USB 20W'};
  const alias = {...product,name:'شواحن USB 20W'};
  const exact = {...product,name:request.productName,_id:'exact'};
  expect(matchRequests([request],[alias]).size).toBe(1);
  expect(matchRequests([request],[{...alias,name:'شواحن USB 30W'}]).size).toBe(0);
  expect(matchRequests([request],[alias,exact]).get(row._id).product).toBe(exact);
});
