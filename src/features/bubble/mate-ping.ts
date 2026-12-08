export const matePing = 'mate/ping';
export const mateSummon = 'mate/summon';

export type MatePingResponse =
  { mounted: true } | { mounted: false; reason: 'hidden' | 'site-hidden' | 'summoned' | 'atlas' };

export interface MateSummonResponse {
  shown: boolean;
}
