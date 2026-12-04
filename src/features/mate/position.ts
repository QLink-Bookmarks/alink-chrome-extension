import { isRecord } from '@/lib/mates/manifest';

export const matePositionKey = 'mate.position';
export const matePositionChanged = 'mate/position-changed';

export interface Point {
  x: number;
  y: number;
}

interface Viewport {
  width: number;
  height: number;
}

export interface MatePosition {
  edge: 'left' | 'right' | 'top' | 'bottom';
  anchor: 'start' | 'end';
  px: number;
  v: 1;
}

const margin = 8;
const dragThreshold = 6;
const defaultPosition: MatePosition = { edge: 'right', anchor: 'end', px: 128, v: 1 };

export function readMatePosition(value: unknown): MatePosition {
  if (!isRecord(value)) return defaultPosition;
  const { edge, anchor, px, v } = value;
  if (
    (edge === 'left' || edge === 'right' || edge === 'top' || edge === 'bottom') &&
    (anchor === 'start' || anchor === 'end') &&
    typeof px === 'number' &&
    Number.isFinite(px) &&
    px >= margin &&
    px <= Number.MAX_SAFE_INTEGER &&
    v === 1
  ) {
    return { edge, anchor, px, v };
  }
  return defaultPosition;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function fitsViewport({ width, height }: Viewport, stage: number) {
  return Math.min(width, height) >= stage + margin * 2;
}

export function clampDrag(point: Point, { width, height }: Viewport, stage: number): Point {
  return {
    x: clamp(point.x, 0, width - stage),
    y: clamp(point.y, 0, height - stage),
  };
}

export function reachedDragThreshold(delta: Point) {
  return Math.hypot(delta.x, delta.y) >= dragThreshold;
}

export function dockedPoint(position: MatePosition, { width, height }: Viewport, stage: number) {
  const vertical = position.edge === 'left' || position.edge === 'right';
  const span = (vertical ? height : width) - stage;
  const distance = clamp(position.px, margin, span - margin);
  const along = position.anchor === 'start' ? distance : span - distance;
  return vertical
    ? { x: position.edge === 'left' ? margin : width - stage - margin, y: along }
    : { x: along, y: position.edge === 'top' ? margin : height - stage - margin };
}

export function closestPosition({ x, y }: Point, { width, height }: Viewport, stage: number) {
  const centerX = x + stage / 2;
  const centerY = y + stage / 2;
  const right = width - centerX;
  const bottom = height - centerY;
  const vertical = Math.min(centerX, right) <= Math.min(centerY, bottom);
  const span = (vertical ? height : width) - stage;
  const along = vertical ? y : x;
  const start = along <= span / 2;
  const edge = vertical
    ? centerX <= right
      ? 'left'
      : 'right'
    : centerY <= bottom
      ? 'top'
      : 'bottom';
  return {
    edge,
    anchor: start ? 'start' : 'end',
    px: Math.max(margin, start ? along : span - along),
    v: 1,
  } satisfies MatePosition;
}
