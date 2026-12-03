// 생성 파일. 손으로 고치지 않는다. bun run tokens:generate
export const ACCENT_OPTIONS = ["gray", "pink", "blue"] as const;
export type AccentName = (typeof ACCENT_OPTIONS)[number];
