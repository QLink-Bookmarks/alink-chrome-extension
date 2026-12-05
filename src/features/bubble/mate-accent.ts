import type { AccentName } from '@/lib/theme/accents.generated';

export function mateAccent(character: string): AccentName {
  if (character.endsWith('-pink')) return 'pink';
  if (character.endsWith('-gray')) return 'gray';
  return 'blue';
}
