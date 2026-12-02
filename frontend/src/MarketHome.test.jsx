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
  await screen.findByRole('button',{name:'معاينة سريعة: '+item.name});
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
  await screen.findByRole('button',{name:'معاينة سريعة: '+item.name});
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
 await screen.findByRole('button',{name:'معاينة سريعة: '+item.name});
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
