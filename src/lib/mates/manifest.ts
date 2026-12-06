export type MateSize = 32 | 64;
export type PlaybackMode = 'static' | 'once-hold' | 'once-return' | 'loop';

export interface MateCharacter {
  id: string;
  displayName: string;
  path: string;
  sizes: MateSize[];
}

export interface MateFrame {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MateAnimation {
  label: string;
  frames: number[];
  durationsMs: number[];
  mode: PlaybackMode;
  returnTo: string | null;
  intervalRangeMs?: [number, number];
  idleThresholdMs?: number;
  holdLast?: boolean;
  timerPolicy?: string;
}

export interface MateManifest {
  id: string;
  atlas: string;
  atlasColumns: number;
  atlasRows: number;
  frameSize: MateSize;
  frames: MateFrame[];
  animations: Record<string, MateAnimation>;
}

export const mateSizes = [32, 64] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isAssetId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function isSize(value: unknown): value is MateSize {
  return value === 32 || value === 64;
}

function isInteger(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

export function readCatalog(value: unknown): MateCharacter[] {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.characters)) {
    throw new Error('Invalid mate catalog.');
  }
  const seen = new Set<string>();
  return value.characters.map((character: unknown) => {
    if (
      !isRecord(character) ||
      !isAssetId(character.id) ||
      seen.has(character.id) ||
      typeof character.displayName !== 'string' ||
      character.path !== `characters/${character.id}` ||
      !Array.isArray(character.sizes) ||
      !character.sizes.every(isSize) ||
      !mateSizes.every((size) => character.sizes instanceof Array && character.sizes.includes(size))
    ) {
      throw new Error('Invalid character in mate catalog.');
    }
    seen.add(character.id);
    return {
      id: character.id,
      displayName: character.displayName,
      path: character.path,
      sizes: character.sizes,
    };
  });
}

function isFrame(
  frame: unknown,
  size: MateSize,
  columns: number,
  rows: number,
): frame is MateFrame {
  return (
    isRecord(frame) &&
    isInteger(frame.index) &&
    isInteger(frame.x) &&
    isInteger(frame.y) &&
    frame.width === size &&
    frame.height === size &&
    frame.x + size <= columns * size &&
    frame.y + size <= rows * size
  );
}

function isAnimation(value: unknown, indices: Set<number>): value is MateAnimation {
  if (
    !isRecord(value) ||
    typeof value.label !== 'string' ||
    !Array.isArray(value.frames) ||
    !value.frames.length ||
    !value.frames.every((index) => indices.has(index)) ||
    !Array.isArray(value.durationsMs) ||
    value.durationsMs.length !== value.frames.length ||
    (value.holdLast !== undefined && typeof value.holdLast !== 'boolean') ||
    (value.timerPolicy !== undefined && typeof value.timerPolicy !== 'string') ||
    (value.idleThresholdMs !== undefined && !isInteger(value.idleThresholdMs, 1))
  )
    return false;

  if (value.intervalRangeMs !== undefined) {
    const range = value.intervalRangeMs;
    if (
      !Array.isArray(range) ||
      range.length !== 2 ||
      !isInteger(range[0], 1) ||
      !isInteger(range[1], range[0])
    )
      return false;
  }
  if (value.mode === 'static') {
    return value.frames.length === 1 && value.durationsMs[0] === 0 && value.returnTo === null;
  }
  if (!value.durationsMs.every((duration) => isInteger(duration, 1))) return false;
  if (value.mode === 'once-return') return typeof value.returnTo === 'string';
  return (value.mode === 'once-hold' || value.mode === 'loop') && value.returnTo === null;
}

export function readMateManifest(value: unknown, id: string, size: MateSize): MateManifest {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.id !== id ||
    value.frameSize !== size ||
    value.atlas !== 'atlas.png' ||
    !isInteger(value.atlasColumns, 1) ||
    !isInteger(value.atlasRows, 1) ||
    !Array.isArray(value.frames) ||
    value.frames.length === 0 ||
    !isRecord(value.animations)
  )
    throw new Error(`Invalid mate manifest: ${id}/${size}.`);

  const { atlas, atlasColumns, atlasRows } = value;
  const indices = new Set<number>();
  const frames = value.frames.map((frame: unknown) => {
    if (!isFrame(frame, size, atlasColumns, atlasRows) || indices.has(frame.index)) {
      throw new Error(`Invalid atlas frame: ${id}/${size}.`);
    }
    indices.add(frame.index);
    return frame;
  });

  const animations = new Map<string, MateAnimation>();
  for (const [state, animation] of Object.entries(value.animations)) {
    if (!isAnimation(animation, indices))
      throw new Error(`Invalid animation: ${id}/${size}/${state}.`);
    animations.set(state, animation);
  }
  if (!animations.size) throw new Error(`Missing animations: ${id}/${size}.`);
  for (const [state, animation] of animations) {
    if (
      animation.mode === 'once-return' &&
      animation.returnTo !== 'current_base' &&
      (!animation.returnTo || !animations.has(animation.returnTo))
    )
      throw new Error(`Invalid return pose: ${id}/${size}/${state}.`);
  }
  return {
    id,
    atlas,
    atlasColumns,
    atlasRows,
    frameSize: size,
    frames,
    animations: Object.fromEntries(animations),
  };
}
