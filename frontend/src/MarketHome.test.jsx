import {structuredFixture} from './structuredSearchFixture';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

const item = {_id:'111111111111111111111111',name:'Synthetic catalog item',category:'Textile test',price:20,currency:'MAD',moq:10,unit:'piece',availability:'in_stock',supplierId:{_id:'222222222222222222222222',name:'Synthetic supplier'},storeId:'222222222222222222222222'};
const reply = data => Promise.resolve({ok:true,status:200,json:async()=>data});
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); window.history.replaceState({},'','/');
  global.fetch = jest.fn((url,opt={}) => {
    const path = new URL(url,'http://localhost').pathname;
    if(path.endsWith('/products/categories')) return reply({data:[{category:item.category,count:1}],pagination:{page:1,limit:12,total:1,pages:1,hasNextPage:false,hasPrevPage:false}});
    if(path.endsWith('/ai-search'))return reply(structuredFixture(JSON.parse(opt.body),[item]));
    if(path.endsWith('/products/search')) return reply({data:[item],pagination:{pages:1,total:1}});
    return reply({data:[],unreadCount:0});
  });
});
function openCatalogFilters(){
 const toggle=screen.getByRole('button',{name:'☷ تصفية النتائج'});
 fireEvent.click(toggle);
 expect(toggle).toHaveAttribute('aria-expanded','true');
}
test('the real catalog search removes the introductory banner and reset restores it', async () => {
  render(<App/>);
  await screen.findByRole('heading',{name:item.name});
  expect(document.querySelector('.atlas-home-intro')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('البحث في الكتالوج'),{target:{value:'textile'}});
  expect(document.querySelector('.atlas-home-intro')).toBeInTheDocument();
  fireEvent.submit(screen.getByRole('search'));
  expect(document.querySelector('.atlas-home-intro')).not.toBeInTheDocument();
  await waitFor(()=>expect(fetch.mock.calls.some(([url,options])=>String(url).includes('/ai-search') && JSON.parse(options.body).query==='textile')).toBe(true));
  fireEvent.click(screen.getByRole('button',{name:'إعادة ضبط البحث'}));
  expect(document.querySelector('.atlas-home-intro')).toBeInTheDocument();
});
test('category choice still filters the real catalog without inventing categories',async()=>{
  render(<App/>);
  expect(screen.queryByRole('button',{name:item.category})).toBeNull();
  openCatalogFilters();
  fireEvent.click(await screen.findByRole('button',{name:item.category}));
  expect(document.querySelector('.atlas-home-intro')).not.toBeInTheDocument();
  await waitFor(()=>expect(fetch.mock.calls.some(([url])=>new URL(url,'http://localhost').searchParams.get('category')===item.category)).toBe(true));
  expect(screen.getByRole('button',{name:item.category})).toHaveAttribute('aria-pressed','true');
  fireEvent.click(screen.getByRole('button',{name:'كل الفئات'}));
  expect(document.querySelector('.atlas-home-intro')).toBeInTheDocument();
});

test('the reference app button is informational and restores focus without a download link',async()=>{
  render(<App/>);
  await screen.findByRole('heading',{name:item.name});
  const trigger=screen.getByRole('button',{name:'تطبيق Jomla · Android / iOS · قريباً'});
  trigger.focus();fireEvent.click(trigger);
  const dialog=screen.getByRole('dialog',{name:'تطبيق Jomla قريباً'});
  expect(dialog).toHaveTextContent('لا يوجد رابط تنزيل أو تطبيق منشور حالياً');
  expect(dialog.querySelector('a')).toBeNull();
  fireEvent.keyDown(document,{key:'Escape'});
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('active city and maximum price chips remove only their own filters when collapsed',async()=>{
 render(<App/>);
 await screen.findByRole('heading',{name:item.name});
 openCatalogFilters();
 fireEvent.change(screen.getByLabelText('المدينة'),{target:{value:'Tetouan'}});
 fireEvent.change(screen.getByLabelText('أعلى سعر'),{target:{value:'100'}});
 await waitFor(()=>expect(fetch.mock.calls.some(([u])=>{const p=new URL(u,'http://localhost').searchParams;return p.get('city')==='Tetouan'&&p.get('maxPrice')==='100'})).toBe(true));
 fireEvent.click(screen.getByRole('button',{name:'☷ إخفاء الفلاتر'}));
 expect(screen.queryByRole('textbox',{name:'المدينة'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'إزالة: Tetouan'}));
 await waitFor(()=>expect(new URL(fetch.mock.calls.filter(([u])=>String(u).includes('/products/search')).at(-1)[0],'http://localhost').searchParams.get('city')).toBeNull());
 expect(screen.getByRole('button',{name:'إزالة: ≤ 100 MAD'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'☷ تصفية النتائج'})).toHaveFocus();
 fireEvent.click(screen.getByRole('button',{name:'إزالة: ≤ 100 MAD'}));
 await waitFor(()=>expect(new URL(fetch.mock.calls.filter(([u])=>String(u).includes('/products/search')).at(-1)[0],'http://localhost').searchParams.get('maxPrice')).toBeNull());
 expect(document.querySelector('.atlas-home-intro')).toBeInTheDocument();
});

test('catalog pending, failure, retry and confirmed empty results remain distinct',async()=>{
 const original=fetch.getMockImplementation();
 let pending,phase='initial';
 fetch.mockImplementation((url,opt={})=>{
  const p=new URL(url,'http://localhost');
  if(!p.pathname.endsWith('/products/search'))return original(url,opt);
  if(phase==='pending')return new Promise(resolve=>{pending=resolve});
  if(phase==='failure')return Promise.resolve({ok:false,status:503,json:async()=>({message:'Temporary test outage'})});
  if(phase==='empty')return reply({data:[],pagination:{page:1,pages:1,total:0}});
  return original(url,opt);
 });
 render(<App/>);await screen.findByRole('heading',{name:item.name});
 phase='pending';openCatalogFilters();
 fireEvent.change(screen.getByLabelText('المدينة'),{target:{value:'Tangier'}});
 await waitFor(()=>expect(pending).toBeDefined());
 expect(document.querySelector('.atlas-catalog-loading')).toHaveTextContent('جاري تحميل النتائج');
 expect(screen.queryByRole('heading',{name:item.name})).toBeNull();
 expect(document.querySelector('.atlas-catalog-empty')).toBeNull();
 expect(document.querySelector('.atlas-reference-catalog-count')).toBeNull();
 phase='failure';pending({ok:false,status:503,json:async()=>({message:'Temporary test outage'})});
 await waitFor(()=>expect(document.querySelector('.atlas-catalog-error [role=alert]')).toBeInTheDocument());
 expect(document.querySelector('.atlas-catalog-empty')).toBeNull();
 expect(document.querySelector('.atlas-catalog-state-sourcing')).toBeNull();
 phase='empty';fireEvent.click(screen.getByRole('button',{name:'إعادة المحاولة'}));
 await waitFor(()=>expect(document.querySelector('.atlas-catalog-empty')).toBeInTheDocument());
 expect(document.querySelector('.atlas-catalog-error')).toBeNull();
 expect(document.querySelector('.atlas-reference-catalog-count')).toHaveTextContent('0');
 expect(document.querySelector('.atlas-catalog-state-sourcing')).toBeEnabled();
 expect(new URL(fetch.mock.calls.filter(([url])=>String(url).includes('/products/search')).at(-1)[0],'http://localhost').searchParams.get('city')).toBe('Tangier');
 phase='initial';fireEvent.click(document.querySelector('.atlas-catalog-empty .atlas-catalog-state-primary'));
 await screen.findByRole('heading',{name:item.name});
 expect(document.querySelector('.atlas-catalog-empty')).toBeNull();
 expect(document.querySelector('.atlas-catalog-error')).toBeNull();
});

test('optional catalog density preserves the default layout, products and search request', async()=>{
 render(<App/>);
 await screen.findByRole('heading',{name:item.name});
 const toggle=document.querySelector('.atlas-catalog-density');
 const grid=document.querySelector('.atlas-dense-product-grid');
 expect(toggle).toHaveAttribute('aria-pressed','false');
 expect(grid).not.toHaveClass('atlas-catalog-compact');
 const calls=fetch.mock.calls.filter(([url])=>String(url).includes('/products/search')).length;
 fireEvent.click(toggle);
 expect(toggle).toHaveAttribute('aria-pressed','true');
 expect(grid).toHaveClass('atlas-catalog-compact');
 expect(screen.getByRole('heading',{name:item.name})).toBeInTheDocument();
 expect(fetch.mock.calls.filter(([url])=>String(url).includes('/products/search')).length).toBe(calls);
 fireEvent.click(toggle);
 expect(toggle).toHaveAttribute('aria-pressed','false');
 expect(grid).not.toHaveClass('atlas-catalog-compact');
});
