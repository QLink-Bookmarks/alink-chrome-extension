import type { MateAssets } from './assets';
import mateCss from './mate.css?inline';
import { createMateMotion, type HeadImage } from './motion';
import {
  clampDrag,
  closestPosition,
  dockedPoint,
  fitsViewport,
  reachedDragThreshold,
  type MatePosition,
  type Point,
} from './position';

export const mateEvents = new EventTarget();

interface PressedPointer {
  id: number;
  start: Point;
  origin: Point;
  drag: Point | null;
}

interface MatePressHandlers {
  onPress: (input: 'pointer' | 'keyboard') => void;
  onPlacement: () => void;
  onUnavailable: () => void;
}

const activityEvents = ['pointermove', 'pointerdown', 'wheel', 'scroll', 'keydown'] as const;
const passiveCapture = { capture: true, passive: true };

function setRect(style: CSSStyleDeclaration, rect: readonly number[], scale: number) {
  const [x, y, width, height] = rect.map((value) => value * scale);
  style.left = `${x}px`;
  style.top = `${y}px`;
  style.width = `${width}px`;
  style.height = `${height}px`;
}

function viewport() {
  const layout = document.compatMode === 'BackCompat' ? document.body : document.documentElement;
  return {
    width: layout.clientWidth,
    height: layout.clientHeight,
  };
}

export function mountMate(
  root: HTMLElement,
  assets: MateAssets,
  position: MatePosition,
  onMove: (next: MatePosition) => void,
  { onPress, onPlacement, onUnavailable }: MatePressHandlers,
) {
  const style = document.createElement('style');
  style.textContent = mateCss;
  const layoutViewport = document.createElement('div');
  layoutViewport.dataset.mateLayoutViewport = '';
  const stage = document.createElement('div');
  stage.dataset.mateStage = '';
  stage.hidden = true;
  const body = document.createElement('div');
  body.dataset.mateBody = '';
  body.setAttribute('role', 'button');
  body.setAttribute('aria-label', '에이링크 메이트');
  body.tabIndex = 0;
  const rays = document.createElement('div');
  rays.dataset.mateRays = '';
  rays.hidden = true;
  const head = document.createElement('div');
  head.dataset.mateHead = '';
  head.hidden = true;
  stage.append(body, head, rays);
  root.append(style, layoutViewport, stage);

  const mounted = new AbortController();
  const { signal } = mounted;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let resolution: MediaQueryList;
  let dpr = devicePixelRatio;
  let scale = 1;
  let stageSize = 0;
  let frame = 0;
  let pointer: PressedPointer | undefined;
  let gesture: AbortController | undefined;
  let hovered = false;
  let placed = { x: 0, y: 0 };
  let placedViewport: ReturnType<typeof viewport>;
  let headImage: HeadImage = null;
  const motion = createMateMotion(
    assets.manifest,
    reducedMotion.matches,
    (state, nextFrame) => {
      stage.dataset.state = state;
      frame = nextFrame;
      drawFrame();
    },
    (image) => {
      if (headImage === image) return;
      headImage = image;
      drawHead();
    },
  );

  function drawFrame() {
    const current = assets.manifest.frames.find(({ index }) => index === frame);
    if (current) {
      body.style.backgroundPosition = `${-current.x * scale}px ${-current.y * scale}px`;
    }
  }

  function drawHead() {
    rays.hidden = headImage !== 'hover-rays';
    head.hidden = headImage === null || !rays.hidden;
    head.style.backgroundImage =
      headImage === null || headImage === 'hover-rays'
        ? ''
        : `url("${assets.headBadges[headImage]}")`;
  }

  function place({ x, y }: Point, transition = '') {
    stage.style.transition = transition;
    placed = { x: Math.round(x * dpr) / dpr, y: Math.round(y * dpr) / dpr };
    stage.style.left = `${placed.x}px`;
    stage.style.top = `${placed.y}px`;
  }

  function updatePlacement() {
    const area = viewport();
    placedViewport = area;
    const fits = fitsViewport(area, stageSize);
    const hidden = !fits || document.fullscreenElement !== null;
    const paused = hidden || document.hidden;
    motion.setPaused(paused);
    if (paused) finishGesture();
    stage.hidden = hidden;
    if (fits) place(pointer?.drag ?? dockedPoint(position, area, stageSize));
    if (hidden) onUnavailable();
    else onPlacement();
  }

  function drawAssets() {
    const { manifest, layout, atlas, hoverRays } = assets;
    dpr = devicePixelRatio;
    scale = Math.max(1, Math.round(dpr)) / dpr;
    stageSize = layout.stageSize * scale;
    stage.style.width = `${stageSize}px`;
    stage.style.height = `${stageSize}px`;
    setRect(body.style, layout.rects.body, scale);
    setRect(rays.style, layout.rects.hoverRays, scale);
    setRect(head.style, layout.rects.headBadge, scale);
    body.style.backgroundImage = `url("${atlas}")`;
    body.style.backgroundSize = `${manifest.atlasColumns * manifest.frameSize * scale}px ${manifest.atlasRows * manifest.frameSize * scale}px`;
    rays.style.backgroundImage = `url("${hoverRays}")`;
    rays.style.backgroundSize = '100% 100%';
    drawFrame();
    drawHead();
    updatePlacement();
  }

  function watchResolution() {
    resolution?.removeEventListener('change', handleResolution);
    resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    resolution.addEventListener('change', handleResolution, { signal });
  }

  function handleResolution() {
    finishGesture();
    watchResolution();
    drawAssets();
  }

  function handleResize() {
    if (devicePixelRatio !== dpr) {
      handleResolution();
      return;
    }
    if (pointer?.drag && fitsViewport(viewport(), stageSize)) {
      pointer.drag = clampDrag(pointer.drag, viewport(), stageSize);
    }
    updatePlacement();
  }

  function handleMotionChange() {
    if (reducedMotion.matches) stage.style.transition = '';
    motion.setReducedMotion(reducedMotion.matches);
  }

  function handleActivity(event: Event) {
    if (event.isTrusted) motion.recordInput();
  }

  function handlePointerEnter(event: PointerEvent) {
    if (!event.isTrusted || event.pointerType === 'touch') return;
    hovered = true;
    if (!pointer) motion.setInteraction(true, 'none');
  }

  function handlePointerLeave(event: PointerEvent) {
    if (!event.isTrusted || event.pointerType === 'touch') return;
    hovered = false;
    if (!pointer) motion.setInteraction(false, 'none');
  }

  function handlePointerDown(event: PointerEvent) {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0 || pointer) return;
    event.preventDefault();
    const { x, y } = stage.getBoundingClientRect();
    pointer = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: { x, y },
      drag: null,
    };
    gesture = new AbortController();
    const options = { ...passiveCapture, signal: gesture.signal };
    window.addEventListener('pointermove', handlePointerMove, options);
    window.addEventListener('pointerup', handlePointerUp, options);
    window.addEventListener('pointercancel', handlePointerCancel, options);
    window.addEventListener('blur', finishGesture, { signal: gesture.signal });
    motion.setInteraction(hovered, 'pressed');
  }

  function handlePointerMove(event: PointerEvent) {
    if (!event.isTrusted || pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.start.x;
    const dy = event.clientY - pointer.start.y;
    if (!pointer.drag) {
      if (!reachedDragThreshold({ x: dx, y: dy })) return;
      onUnavailable();
      body.setPointerCapture(event.pointerId);
      window.addEventListener('keydown', handleEscape, {
        ...passiveCapture,
        signal: gesture?.signal,
      });
      motion.setInteraction(false, 'dragging');
    }
    pointer.drag = clampDrag(
      { x: pointer.origin.x + dx, y: pointer.origin.y + dy },
      viewport(),
      stageSize,
    );
    place(pointer.drag);
  }

  function clearGesture() {
    const previous = pointer;
    pointer = undefined;
    gesture?.abort();
    gesture = undefined;
    if (previous && body.hasPointerCapture(previous.id)) body.releasePointerCapture(previous.id);
    return previous;
  }

  function finishGesture() {
    const previous = clearGesture();
    if (!previous) return;
    if (previous.drag) {
      hovered = false;
      const area = viewport();
      if (fitsViewport(area, stageSize)) place(dockedPoint(position, area, stageSize));
    }
    motion.setInteraction(hovered, 'none');
    if (previous.drag) onPlacement();
  }

  function handleEscape(event: KeyboardEvent) {
    if (event.isTrusted && event.key === 'Escape') finishGesture();
  }

  function handlePointerCancel(event: PointerEvent) {
    if (event.isTrusted && event.pointerId === pointer?.id) finishGesture();
  }

  function handlePointerUp(event: PointerEvent) {
    if (!event.isTrusted || pointer?.id !== event.pointerId || event.button !== 0) return;
    const { start, origin, drag } = clearGesture()!;
    const delta = { x: event.clientX - start.x, y: event.clientY - start.y };
    if (!drag && !reachedDragThreshold(delta)) {
      motion.setInteraction(hovered, 'none');
      onPress('pointer');
      return;
    }
    const area = viewport();
    if (!fitsViewport(area, stageSize)) {
      motion.setInteraction(false, 'none');
      return;
    }
    const drop = clampDrag({ x: origin.x + delta.x, y: origin.y + delta.y }, area, stageSize);
    position = closestPosition(drop, area, stageSize);
    const target = dockedPoint(position, area, stageSize);
    const axis = position.edge === 'left' || position.edge === 'right' ? 'left' : 'top';
    place(target, reducedMotion.matches ? '' : `${axis} 160ms ease-out`);
    const [x, y, width, height] = assets.layout.rects.body;
    const localX = event.clientX - target.x - x * scale;
    const localY = event.clientY - target.y - y * scale;
    hovered =
      event.pointerType !== 'touch' &&
      localX >= 0 &&
      localY >= 0 &&
      localX < width * scale &&
      localY < height * scale;
    motion.setInteraction(hovered, 'none', true);
    onMove(position);
    onPlacement();
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!event.isTrusted || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    if (!event.repeat) onPress('keyboard');
  }

  for (const type of activityEvents) {
    window.addEventListener(type, handleActivity, { ...passiveCapture, signal });
  }
  body.addEventListener('pointerenter', handlePointerEnter, { signal });
  body.addEventListener('pointerleave', handlePointerLeave, { signal });
  body.addEventListener('pointerdown', handlePointerDown, { signal });
  body.addEventListener('lostpointercapture', handlePointerCancel, { signal });
  body.addEventListener('keydown', handleKeyDown, { signal });
  window.addEventListener('resize', handleResize, { signal });
  const layoutResize = new ResizeObserver(() => {
    const { width, height } = viewport();
    if (width !== placedViewport.width || height !== placedViewport.height) handleResize();
  });
  layoutResize.observe(layoutViewport);
  document.addEventListener('fullscreenchange', updatePlacement, { signal });
  document.addEventListener('visibilitychange', updatePlacement, { signal });
  reducedMotion.addEventListener('change', handleMotionChange, { signal });
  watchResolution();
  drawAssets();

  return {
    body,
    getAnchor() {
      const [x, y, width, height] = assets.layout.rects.body;
      const [headX, headY, headWidth, headHeight] = assets.layout.rects.headBadge;
      return {
        edge: position.edge,
        viewport: viewport(),
        stage: { ...placed, width: stageSize, height: stageSize },
        body: {
          x: placed.x + x * scale,
          y: placed.y + y * scale,
          width: width * scale,
          height: height * scale,
        },
        head: {
          x: placed.x + headX * scale,
          y: placed.y + headY * scale,
          width: headWidth * scale,
          height: headHeight * scale,
        },
      };
    },
    setLinkLook: motion.setLinkLook,
    setActivity: motion.setActivity,
    sleepNow: motion.sleepNow,
    poseForPress(hold: boolean) {
      motion.press(hold);
    },
    releasePressPose() {
      motion.release(hovered);
    },
    setAssets(next: MateAssets) {
      finishGesture();
      assets = next;
      motion.setManifest(next.manifest);
      drawAssets();
    },
    setPosition(next: MatePosition) {
      position = next;
      if (!pointer?.drag) updatePlacement();
    },
    dispose() {
      clearGesture();
      motion.dispose();
      layoutResize.disconnect();
      mounted.abort();
    },
  };
}
