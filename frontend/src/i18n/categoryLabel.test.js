import directory from './categoryDirectory.json';
import {categoryLabel} from './categoryLabel';
test('every canonical sector and leaf is localized in all three languages',()=>{
  const entries=directory.sectors.flatMap(s=>[[s.key,s.labels],...s.children.map(c=>[c.path,c.labels])]);
  expect(entries).toHaveLength(46);
  entries.forEach(([key,labels])=>['ar','fr','en'].forEach((lang,i)=>expect(categoryLabel(key,lang)).toBe(labels[i])));
});
test('unknown merchant-entered categories and empty values remain unchanged',()=>{
  ['Custom category','Textile','textile custom','__proto__','',null,undefined].forEach(v=>['ar','fr','en'].forEach(lang=>expect(categoryLabel(v,lang)).toBe(v)));
});
