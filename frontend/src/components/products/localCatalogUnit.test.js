import { localCatalogUnit } from './localCatalogUnit';
test.each([
  ['قطعة','fr','pièce'], ['قطعة','en','piece'], ['piece','ar','قطعة'],
  ['pièce','en','piece'], ['طقم','en','set'], ['set','ar','طقم'],
  ['طقم','fr','lot'], ['carton de 24','ar','carton de 24'],
  ['lot','en','lot'], ['صندوق 12 قطعة','fr','صندوق 12 قطعة'],
  ['unknown','ar','unknown']
])('unit %s in %s becomes %s without guessing', (source,lang,label)=>{
  expect(localCatalogUnit(source,lang)).toBe(label);
});
