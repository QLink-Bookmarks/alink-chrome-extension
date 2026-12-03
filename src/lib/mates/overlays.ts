import { isAssetId, isRecord, mateSizes } from './manifest';

export const badgeSlots = ['selection', 'primary', 'secondary', 'effect'] as const;
export type BadgeSlot = (typeof badgeSlots)[number];
type OverlaySlot = BadgeSlot | 'body';
type Rect = [number, number, number, number];

interface OverlayGeometry {
  stageSize: number;
  rects: Record<OverlaySlot, Rect>;
}

export function readIconFiles(value: unknown) {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.icons)) {
    throw new Error('Invalid mate icon manifest.');
  }
  const icons = Object.entries(value.icons).map(([id, icon]) => {
    if (!isAssetId(id) || !isRecord(icon) || !isRecord(icon.renders)) {
      throw new Error(`Invalid mate icon: ${id}.`);
    }
    const renders = icon.renders;
    const files = mateSizes.map((size) => {
      const render = renders[size];
      const path = `for-${size}/${id}.png`;
      if (!isRecord(render) || render.file !== path)
        throw new Error(`Invalid mate icon render: ${path}.`);
      return path;
    });
    return { id, files: { 32: files[0]!, 64: files[1]! } };
  });
  if (icons.length === 0) throw new Error('Missing mate icons.');
  return icons;
}

function readRect(value: unknown): Rect {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    !value.every((number) => Number.isSafeInteger(number) && number >= 0) ||
    value[2] === 0 ||
    value[3] === 0
  )
    throw new Error('Invalid mate overlay rectangle.');
  return [value[0], value[1], value[2], value[3]];
}

export function readOverlayGeometry(value: unknown): Record<32 | 64, OverlayGeometry> {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.geometry)) {
    throw new Error('Invalid mate overlay manifest.');
  }
  const geometry = value.geometry;
  function readSize(size: 32 | 64): OverlayGeometry {
    const stage = geometry[size];
    if (
      !isRecord(stage) ||
      stage.bodyFrameSize !== size ||
      typeof stage.stageSize !== 'number' ||
      !Number.isSafeInteger(stage.stageSize) ||
      stage.stageSize < size ||
      !isRecord(stage.rects)
    )
      throw new Error(`Invalid mate overlay geometry: ${size}.`);
    const { rects, stageSize } = stage;
    const [body, selection, primary, secondary, effect] = (['body', ...badgeSlots] as const).map(
      (slot) => readRect(rects[slot]),
    );
    return {
      stageSize,
      rects: {
        body: body!,
        selection: selection!,
        primary: primary!,
        secondary: secondary!,
        effect: effect!,
      },
    };
  }
  return { 32: readSize(32), 64: readSize(64) };
}
