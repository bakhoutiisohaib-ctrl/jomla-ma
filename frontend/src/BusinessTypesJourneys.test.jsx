import {visualFixture} from './visualSearchFixture';
import {structuredFixture} from './structuredSearchFixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import RegisterPage from './components/auth/RegisterPage';
import BusinessTypeEditor from './components/suppliers/BusinessTypeEditor';
import { LanguageProvider } from './i18n/LanguageContext';
import { setSession, clearSession } from './api/session';

const typed = {_id:'111111111111111111111111',name:'Typed synthetic item',category:'Textile',price:20,currency:'MAD',moq:1,unit:'piece',availability:'in_stock',supplierId:{_id:'222222222222222222222222',name:'Typed supplier',businessTypes:['manufacturer']},storeId:'222222222222222222222222'};
const legacy = {...typed,_id:'333333333333333333333333',name:'Legacy synthetic item',supplierId:{_id:'444444444444444444444444',name:'Legacy supplier'}};
const store = {_id:'555555555555555555555555',name:'Typed synthetic store',supplierId:typed.supplierId};
const reply=(data,status=200)=>Promise.resolve({ok:status<400,status,json:async()=>data});
let declaration, lost, failedStore;
beforeEach(()=>{
 localStorage.clear();sessionStorage.clear();window.history.replaceState({},'','/');
 declaration=['manufacturer'];lost=false;failedStore=false;
 global.fetch=jest.fn((url,opt={})=>{
  const u=new URL(url,'http://localhost'),p=u.pathname;
  if(p.endsWith('/suppliers/me/profile')) return reply({role:'supplier',businessTypes:declaration,name:'Synthetic owner'});
  if(p.endsWith('/suppliers/me/business-types')){declaration=JSON.parse(opt.body).businessTypes;return lost?Promise.reject(Error('offline')):reply({businessTypes:declaration});}
  if(p.endsWith('/suppliers/register'))return reply({token:'synthetic-token',supplier:{role:JSON.parse(opt.body).role,_id:typed.supplierId._id}},201);
  if(p.endsWith('/stores')) {
   const data=u.searchParams.get('businessType')==='wholesaler'?[]:[store];
   return failedStore?reply({},503):reply({data,pagination:{page:Number(u.searchParams.get('page')),limit:12,total:data.length,pages:data.length?1:0,hasNextPage:false,hasPrevPage:false}});
  }
  if(p.endsWith('/products/search')||p.endsWith('/ai-search')||p.endsWith('/image-search')){
   const type=u.searchParams.get('businessType') || (typeof opt.body==='string'?JSON.parse(opt.body).businessType:opt.body?.get('businessType'));
   const data=type==='manufacturer'?[typed]:type?[]:[typed,legacy];
   if(p.endsWith('/ai-search'))return reply(structuredFixture(JSON.parse(opt.body),data));
   if(p.endsWith('/image-search'))return reply(visualFixture(data,Number(u.searchParams.get('page'))));
   return reply({data,pagination:{pages:1,total:data.length},externalDiscovery:{enabled:true,results:[{url:'https://example.invalid',title:'External unclassified item'}]}});
  }
  return reply({data:[],unreadCount:0});
 });
});
const choose=name=>fireEvent.click(screen.getByRole('button',{name}));
const loadItem= name=>screen.findByRole('heading',{name:name});
const wrap=child=>render(<LanguageProvider>{child}</LanguageProvider>);
test('catalog type selection filters real API, preserves legacy general browse, and reset restores results',async()=>{
 render(<App/>);await loadItem(legacy.name);
 choose('مصانع ومصنّعون');await loadItem(typed.name);
 expect(screen.getByRole('button',{name:'مصانع ومصنّعون'})).toHaveAttribute('aria-pressed','true');
 expect(screen.queryByRole('heading',{name:legacy.name})).toBeNull();
 expect(screen.queryByText('External unclassified item')).toBeNull();
 expect(fetch.mock.calls.some(([u])=>String(u).includes('businessType=manufacturer'))).toBe(true);
 choose('تجار الجملة والموزعون');choose('تجار الجملة');
 await waitFor(()=>expect(screen.queryByRole('heading',{name:typed.name})).toBeNull());
 choose('إعادة ضبط البحث');await loadItem(legacy.name);
 expect(screen.getByRole('button',{name:'مصانع ومصنّعون'})).toHaveAttribute('aria-pressed','false');
});
test('text and image search retain the selected activity',async()=>{
 render(<App/>);await loadItem(legacy.name);choose('مصانع ومصنّعون');await loadItem(typed.name);
 fireEvent.change(screen.getByLabelText('البحث في الكتالوج'),{target:{value:'shoe'}});
 fireEvent.submit(screen.getByRole('search'));
 await waitFor(()=>expect(fetch.mock.calls.some(([u,o])=>String(u).includes('/ai-search')&&JSON.parse(o.body).businessType==='manufacturer')).toBe(true));
 fireEvent.click(screen.getByRole('button',{name:'بحث بالصورة'}));
 fireEvent.change(screen.getByLabelText('صورة البحث'),{target:{files:[new File(['synthetic'],'test.png',{type:'image/png'})]}});
 await waitFor(()=>expect(fetch.mock.calls.some(([u,o])=>String(u).includes('/image-search')&&o.body.get('businessType')==='manufacturer')).toBe(true));
});
test('directory filters declared activity and distinguishes empty from failure',async()=>{
 window.history.replaceState({},'','/stores');render(<App/>);await screen.findByText(store.name);
 expect(screen.getByText('نشاط مصرح به: مصنّع')).toBeInTheDocument();
 choose('تجار الجملة');await screen.findByText('لا توجد متاجر مطابقة لهذا النشاط حالياً.');
 failedStore=true;choose('المصنعون');await screen.findByRole('alert');
 expect(screen.queryByText('لا توجد متاجر مطابقة لهذا النشاط حالياً.')).toBeNull();
 failedStore=false;choose('إعادة المحاولة');await screen.findByText(store.name);
});
function supplierAccountStep(){
 const form=document.querySelector('form');
 for(const [name,value] of Object.entries({name:'Synthetic owner',email:'test@local.test',password:'Synthetic123!',confirmPassword:'Synthetic123!'}))fireEvent.change(form.elements[name],{target:{value}});
 fireEvent.submit(form);
 expect(screen.getByRole('heading',{name:'تفاصيل نشاطك التجاري'})).toBeVisible();
 expect(fetch.mock.calls.some(([u])=>String(u).endsWith('/suppliers/register'))).toBe(false);
}
test('supplier registration sends only explicit selected activities after both steps',async()=>{
 const onRegister=jest.fn();wrap(<RegisterPage initialRole="supplier" onRegister={onRegister}/>);
 expect(screen.queryByRole('checkbox',{name:'مصنّع'})).toBeNull();
 supplierAccountStep();
 fireEvent.click(screen.getByRole('checkbox',{name:'مصنّع'}));fireEvent.click(screen.getByRole('checkbox',{name:'مستورد'}));
 const form=document.querySelector('form');
 for(const [name,value] of Object.entries({phone:'0611111111',city:'Fes'}))fireEvent.change(form.elements[name],{target:{value}});
 fireEvent.submit(form);await waitFor(()=>expect(onRegister).toHaveBeenCalled());
 expect(JSON.parse(fetch.mock.calls.find(([u])=>String(u).endsWith('/suppliers/register'))[1].body).businessTypes).toEqual(['manufacturer','importer']);
});
test('buyer registration does not send supplier declaration',async()=>{
 const view=wrap(<RegisterPage initialRole="supplier" onRegister={jest.fn()}/>);
 supplierAccountStep();fireEvent.click(screen.getByRole('checkbox',{name:'مصنّع'}));
 fireEvent.click(screen.getByRole('button',{name:'رجوع',exact:true}));fireEvent.click(screen.getByRole('radio',{name:'مشتري بالجملة'}));
 expect(screen.queryByRole('checkbox',{name:'مصنّع'})).toBeNull();
 const form=document.querySelector('form');
 for(const [name,value] of Object.entries({email:'test@local.test',password:'Synthetic123!',confirmPassword:'Synthetic123!'}))fireEvent.change(form.elements[name],{target:{value}});
 fireEvent.submit(form);await screen.findByText('حسابك واجد');
 expect(JSON.parse(fetch.mock.calls.find(([u])=>String(u).endsWith('/suppliers/register'))[1].body)).not.toHaveProperty('businessTypes');
 view.unmount();
});
test('owner saves, clears and reconciles a lost response without false confirmation',async()=>{
 setSession('synthetic-owner-a');wrap(<BusinessTypeEditor/>);
 const manufacturer=await screen.findByRole('checkbox',{name:'مصنّع'});
 expect(manufacturer).toBeChecked();
 fireEvent.click(screen.getByRole('checkbox',{name:'مستورد'}));choose('حفظ النشاط التجاري');
 await screen.findByText('تم حفظ النشاط التجاري');expect(declaration).toEqual(['manufacturer','importer']);
 lost=true;fireEvent.click(manufacturer);fireEvent.click(screen.getByRole('checkbox',{name:'مستورد'}));choose('حفظ النشاط التجاري');
 await screen.findByRole('alert');expect(screen.queryByText('تم حفظ النشاط التجاري')).toBeNull();expect(declaration).toEqual([]);
 lost=false;choose('إعادة تحميل النشاط');expect(await screen.findByRole('checkbox',{name:'مصنّع'})).not.toBeChecked();
 act(()=>clearSession());
});
test('late owner response cannot populate a replacement session',async()=>{
 let resolve;
 setSession('synthetic-a');
 fetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r}));
 wrap(<BusinessTypeEditor/>);
 await waitFor(()=>expect(resolve).toBeDefined());
 declaration=['wholesaler'];act(()=>setSession('synthetic-b'));
 expect(await screen.findByRole('checkbox',{name:'تاجر جملة'})).toBeChecked();
 await act(async()=>resolve(await reply({role:'supplier',businessTypes:['manufacturer']})));
 expect(screen.getByRole('checkbox',{name:'مصنّع'})).not.toBeChecked();
 act(()=>clearSession());
});

test('new reference groups reach the catalog and category directory with the declared keys',async()=>{
 render(<App/>);await loadItem(legacy.name);
 for(const [label,key] of [['فلاحون ومنتجون','farmer'],['حرفيون وتعاونيات','artisan']]){
  choose(label);
  await waitFor(()=>expect(fetch.mock.calls.some(([u])=>String(u).includes('/products/search')&&String(u).includes('businessType='+key))).toBe(true));
  await waitFor(()=>expect(fetch.mock.calls.some(([u])=>String(u).includes('/products/categories')&&String(u).includes('businessType='+key))).toBe(true));
  expect(screen.getByRole('button',{name:label})).toHaveAttribute('aria-pressed','true');
 }
})
test('owner reads and saves all six explicitly declared activities',async()=>{
 const all=['manufacturer','importer','distributor','wholesaler','farmer','artisan'];
 declaration=all.slice(0,4);setSession('synthetic-six-activities');wrap(<BusinessTypeEditor/>);
 expect(await screen.findByRole('checkbox',{name:'مصنّع'})).toBeChecked();
 expect(screen.getAllByRole('checkbox')).toHaveLength(6);
 fireEvent.click(screen.getByRole('checkbox',{name:'فلاح أو منتج فلاحي'}));
 fireEvent.click(screen.getByRole('checkbox',{name:'حرفي أو تعاونية'}));
 choose('حفظ النشاط التجاري');await screen.findByText('تم حفظ النشاط التجاري');expect(declaration).toEqual(all);
 act(()=>clearSession());
})

test('reference wholesale group keeps distributor and wholesaler independent',async()=>{
 render(<App/>);await loadItem(legacy.name);
 expect(document.querySelectorAll('.atlas-reference-types .atlas-types-grid button')).toHaveLength(5);
 const group=screen.getByRole('button',{name:'تجار الجملة والموزعون'});
 fireEvent.click(group);
 expect(screen.getByRole('dialog',{name:'تجار الجملة والموزعون'})).toBeInTheDocument();
 expect(fetch.mock.calls.some(([u])=>String(u).includes('businessType=wholesale-group'))).toBe(false);
 choose('الموزعون');
 await waitFor(()=>expect(fetch.mock.calls.some(([u])=>String(u).includes('businessType=distributor'))).toBe(true));
 expect(group).toHaveAttribute('aria-pressed','true');
 fireEvent.click(group);choose('تجار الجملة');
 await waitFor(()=>expect(fetch.mock.calls.some(([u])=>String(u).includes('businessType=wholesaler'))).toBe(true));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 choose('كل الموردين');await loadItem(legacy.name);
 expect(group).toHaveAttribute('aria-pressed','false');
});
