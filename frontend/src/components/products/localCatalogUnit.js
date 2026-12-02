// Translate only exact, unambiguous unit labels. Custom commercial units,
// package sizes and supplier-defined product names must remain unchanged.
const units = [
  { aliases: ['قطعة', 'pièce', 'piece'], ar: 'قطعة', fr: 'pièce', en: 'piece' },
  { aliases: ['طقم', 'set'], ar: 'طقم', fr: 'lot', en: 'set' }
];
export function localCatalogUnit(unit, lang) {
  if (typeof unit !== 'string') return unit;
  const known = units.find(entry => entry.aliases.includes(unit));
  return known?.[lang] ?? unit;
}
