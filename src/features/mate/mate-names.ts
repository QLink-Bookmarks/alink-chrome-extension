export const mateNames = {
  mini: '미니',
  juni: '주니',
  linky: '링키',
  bitty: '비티',
  booky: '부키',
  hoggy: '호기',
  circle: '없음',
} as const;

const legacyMateFamilies = new Map([
  ['a', 'linky'],
  ['book', 'booky'],
  ['computer', 'bitty'],
  ['hedgehog', 'hoggy'],
  ['jun', 'juni'],
  ['min', 'mini'],
]);

export function normalizeMateId(id: string) {
  return id.replace(/^[^-]+/, (family) => legacyMateFamilies.get(family) ?? family);
}
