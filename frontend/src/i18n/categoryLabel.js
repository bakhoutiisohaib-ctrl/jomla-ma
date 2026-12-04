import directory from './categoryDirectory.json';

// Version-pinned presentation snapshot of the canonical server taxonomy.
// Raw category keys remain unchanged for filtering, persistence and comparisons.
const labels = new Map(directory.sectors.flatMap(sector => [
  [sector.key, sector.labels],
  ...sector.children.map(child => [child.path, child.labels])
]));
export function categoryLabel(value, lang = 'ar') {
  const entry = labels.get(value);
  return entry ? entry[lang === 'fr' ? 1 : lang === 'en' ? 2 : 0] : value;
}
