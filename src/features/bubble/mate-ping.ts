export const matePing = 'mate/ping';
export const mateSummon = 'mate/summon';

export type MatePingResponse =
  | { mounted: true }
  | { mounted: false; reason: 'site-hidden'; host: string }
  | { mounted: false; reason: 'hidden' | 'summoned' | 'atlas' };

export interface MateSummonResponse {
  shown: boolean;
}
