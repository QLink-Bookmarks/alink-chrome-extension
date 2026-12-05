export const matePing = 'mate/ping';

export type MatePingResponse = { mounted: true } | { mounted: false; reason: 'hidden' | 'atlas' };
