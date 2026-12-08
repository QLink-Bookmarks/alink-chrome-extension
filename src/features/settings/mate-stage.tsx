import { Play } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import sprite from '../../../public/mates/characters/a-pink/32/manifest.json';
import { Button } from '@/components/ui/button';
import type { ManageLink, ManageTodo } from '@/features/manage/messages';
import { loadMateAssets, type MateAssets } from '@/features/mate/assets';
import { mateNames } from '@/features/mate/mate-names';
import { createMateMotion, playMatePreview, type MatePreview } from '@/features/mate/motion';
import { SavedPreview } from '@/features/preview/saved-preview';
import type { PreviewSettings } from '@/features/preview/preview-settings';
import type { SavedFolder } from '@/features/url-index/messages';
import { readMateManifest, type MateSize } from '@/lib/mates/manifest';
import '@/features/preview/saved-preview.css';

const previews = [
  { value: 'saving', label: '저장 중' },
  { value: 'success', label: '저장 성공' },
  { value: 'saved', label: '저장됨' },
  { value: 'error', label: '오류' },
  { value: 'sleep', label: '잠들기' },
] as const;

const colors = [
  { value: 'pink', label: '분홍' },
  { value: 'blue', label: '파랑' },
  { value: 'gray', label: '회색' },
] as const;

const circleTiming = readMateManifest(sprite, 'a-pink', 32);
const sampleFolder: SavedFolder = {
  folderId: 1,
  name: '레시피',
  emoji: '🍳',
  isShared: false,
  linkId: 1,
  title: '주말에 만들기 좋은 15분 파스타 레시피',
};
const sampleDate = '2026-01-01T00:00:00.000Z';
const sampleTodo: ManageTodo = {
  id: 1,
  title: '면은 1분 덜 삶기',
  completedAt: null,
  reminderAt: null,
  repeatUntil: null,
  repeatDays: null,
  repeatTime: null,
};
const sampleLink: ManageLink = {
  id: sampleFolder.linkId,
  title: sampleFolder.title,
  url: 'https://recipes.example.com',
  memo: '면은 1분 덜 삶기...',
  folderId: sampleFolder.folderId,
  folderName: sampleFolder.name,
  folderEmoji: sampleFolder.emoji,
  createdAt: sampleDate,
  isOwner: false,
  todos: [sampleTodo, { ...sampleTodo, id: 2, completedAt: sampleDate }],
};

export function useMateStageAssets(character: string | undefined, size: MateSize | undefined) {
  const [loaded, setLoaded] = useState<MateAssets>();

  useEffect(() => {
    if (!character || !size) return;
    let active = true;
    void loadMateAssets(character, size)
      .then((assets) => {
        if (active) setLoaded(assets);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [character, size]);

  if (loaded?.manifest.id === character && loaded?.manifest.frameSize === size) return loaded;
}

interface MateStageProps {
  character: string | undefined;
  size: MateSize | undefined;
  preview: PreviewSettings | undefined;
  onCharacterChange: (character: string) => void;
}

export function MateStage({ character, size, preview, onCharacterChange }: MateStageProps) {
  const circle = character === 'circle';
  const assets = useMateStageAssets(character, circle ? 32 : size);
  const [reduced, setReduced] = useState(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [playback, setPlayback] = useState<{
    assets: MateAssets;
    reduced: boolean;
    value: MatePreview;
  }>();
  if (playback && (assets !== playback.assets || reduced !== playback.reduced)) {
    setPlayback(undefined);
  }
  const playing = playback?.value;
  const colorGroup = useId();
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLButtonElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const motion = useRef<ReturnType<typeof createMateMotion>>(undefined);
  const cancelPlayback = useRef<() => void>(undefined);
  const pressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pointer = useRef<{ id: number; x: number; y: number; dragging: boolean }>(undefined);
  const hovered = useRef(false);
  const focused = useRef(false);
  const [left, top, width, height] = assets?.layout.rects.body ?? [0, 0, 0, 0];
  const stageSize = assets?.layout.stageSize ?? 0;
  const [family, color] = character?.split('-') ?? [];

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setReduced(media.matches);
    media.addEventListener('change', handleChange);
    handleChange();
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!assets) return;
    const element = player.current!;
    const button = body.current!;
    const badge = head.current;
    if (assets.kind === 'sprite' && badge) {
      motion.current = createMateMotion(
        assets.manifest,
        reduced,
        (state, frame) => {
          element.dataset.state = state;
          const last = assets.manifest.animations[state]?.frames.at(-1);
          const index = reduced && state === 'saving' ? last : frame;
          const pose = assets.manifest.frames.find(({ index: frameIndex }) => frameIndex === index);
          if (pose) button.style.backgroundPosition = `${-pose.x}px ${-pose.y}px`;
        },
        (image) => {
          badge.dataset.image = image ?? '';
          badge.hidden = image === null;
          if (!image) return;
          const url = image === 'hover-rays' ? assets.hoverRays : assets.headBadges[image];
          const [x, y, w, h] =
            assets.layout.rects[image === 'hover-rays' ? 'hoverRays' : 'headBadge'];
          Object.assign(badge.style, {
            left: `${x}px`,
            top: `${y}px`,
            width: `${w}px`,
            height: `${h}px`,
            backgroundImage: `url("${url}")`,
          });
        },
      );
    }

    function handleVisibility() {
      motion.current?.setPaused(document.hidden);
      if (!document.hidden) return;
      cancelPlayback.current?.();
      cancelPlayback.current = undefined;
      clearTimeout(pressTimer.current);
      motion.current?.release(false);
      pointer.current = undefined;
      element.removeAttribute('data-dragging');
      element.style.removeProperty('transform');
      setPlayback(undefined);
    }

    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      cancelPlayback.current?.();
      cancelPlayback.current = undefined;
      clearTimeout(pressTimer.current);
      motion.current?.dispose();
      motion.current = undefined;
      pointer.current = undefined;
      element.removeAttribute('data-dragging');
      element.style.removeProperty('transform');
    };
  }, [assets, reduced]);

  function stopPlayback() {
    if (!cancelPlayback.current) return;
    cancelPlayback.current();
    cancelPlayback.current = undefined;
    setPlayback(undefined);
  }

  function handlePlay(next: MatePreview) {
    if (!assets || cancelPlayback.current || pointer.current) return;
    clearTimeout(pressTimer.current);
    motion.current?.release(false);
    motion.current?.recordInput();
    setPlayback({ assets, reduced, value: next });
    cancelPlayback.current = playMatePreview(
      motion.current,
      assets.kind === 'sprite' ? assets.manifest : circleTiming,
      next,
      reduced,
      () => {
        cancelPlayback.current = undefined;
        setPlayback(undefined);
      },
    );
  }

  function handleHover() {
    hovered.current = true;
    stopPlayback();
    if (pointer.current) return;
    motion.current?.recordInput();
    motion.current?.setInteraction(true, 'none');
  }

  function handleLeave() {
    hovered.current = false;
    if (!pointer.current) motion.current?.setInteraction(focused.current, 'none');
  }

  function handleFocus() {
    if (!body.current?.matches(':focus-visible')) return;
    focused.current = true;
    stopPlayback();
    motion.current?.recordInput();
    motion.current?.setInteraction(true, 'none');
  }

  function handleBlur() {
    focused.current = false;
    if (!pointer.current) motion.current?.setInteraction(hovered.current, 'none');
  }

  function handlePress() {
    stopPlayback();
    clearTimeout(pressTimer.current);
    motion.current?.recordInput();
    motion.current?.press(true);
    pressTimer.current = setTimeout(() => motion.current?.release(false), 500);
  }

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || pointer.current) return;
    stopPlayback();
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    motion.current?.recordInput();
    motion.current?.setInteraction(true, 'pressed');
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    const element = player.current;
    const surface = stage.current;
    if (!active || active.id !== event.pointerId || !element || !surface) return;
    const x = event.clientX - active.x;
    const y = event.clientY - active.y;
    if (!active.dragging && Math.hypot(x, y) < 4) return;
    if (!active.dragging) {
      clearTimeout(pressTimer.current);
      motion.current?.release(false);
      active.dragging = true;
      element.setAttribute('data-dragging', '');
      motion.current?.setInteraction(false, 'dragging');
    }
    const horizontal = (surface.clientWidth - stageSize) / 2;
    const vertical = element.offsetTop;
    const dx = Math.max(-horizontal, Math.min(horizontal, x));
    const dy = Math.max(-vertical, Math.min(0, y));
    element.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function handlePointerEnd(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    if (!active || active.id !== event.pointerId) return;
    pointer.current = undefined;
    player.current?.removeAttribute('data-dragging');
    player.current?.style.removeProperty('transform');
    motion.current?.recordInput();
    motion.current?.setInteraction(false, 'none', active.dragging);
    if (!active.dragging && event.type === 'pointerup') handlePress();
  }

  const label = previews.find(({ value }) => playing === value)?.label;
  const dot = playing === 'success' || playing === 'saved' ? 'saved' : playing;
  return (
    <div className="settings-stage-column">
      <div ref={stage} className="settings-mate-stage" aria-busy={!assets}>
        <div className="settings-stage-floor" aria-hidden="true" />
        {assets && (
          <>
            <span className="settings-stage-size">
              {circle ? '16px' : `${width}px · 실제 크기`}
            </span>
            <div
              ref={player}
              className="settings-stage-player"
              data-circle={circle}
              style={{
                width: stageSize,
                height: stageSize,
                bottom: 46 - (stageSize - top - height),
              }}
            >
              <button
                ref={body}
                type="button"
                className="settings-stage-body"
                aria-label={mateNames[family as keyof typeof mateNames]}
                style={{
                  left,
                  top,
                  width,
                  height,
                  backgroundImage: assets.kind === 'sprite' ? `url("${assets.atlas}")` : undefined,
                }}
                onPointerEnter={handleHover}
                onPointerLeave={handleLeave}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onLostPointerCapture={handlePointerEnd}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onClick={(event) => {
                  if (event.detail === 0) handlePress();
                }}
              >
                {circle && <span className="mate-circle" data-dot={dot} />}
              </button>
              {!circle && <span ref={head} className="settings-stage-head" hidden />}
            </div>
            {playing === 'saved' && preview?.visible && (
              <div className="settings-stage-sample">
                <SavedPreview
                  folder={sampleFolder}
                  detail={sampleLink}
                  othersCount={0}
                  now={Date.parse(sampleDate)}
                  settings={preview}
                  authRevision={0}
                  shown
                  inert
                  onOpen={() => undefined}
                />
              </div>
            )}
          </>
        )}
        {family && color && (
          <div className="settings-stage-colors" role="radiogroup" aria-label="메이트 색">
            {colors.map(({ value, label: colorLabel }) => (
              <label key={value}>
                <input
                  type="radio"
                  className="sr-only"
                  name={colorGroup}
                  aria-label={colorLabel}
                  checked={color === value}
                  onChange={() => onCharacterChange(`${family}-${value}`)}
                />
                <span data-color={value} />
              </label>
            ))}
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {label ? `${label} 재생 중` : '서 있기'}
        </span>
      </div>
      <div className="settings-stage-plays">
        {previews
          .filter(({ value }) => !circle || value !== 'sleep')
          .map(({ value, label: name }) => (
            <Button
              key={value}
              variant="outline"
              size="sm"
              className="settings-stage-play"
              aria-pressed={playing === value}
              aria-disabled={!assets || (playing !== undefined && playing !== value)}
              disabled={!assets}
              onClick={() => handlePlay(value)}
            >
              <Play aria-hidden="true" />
              {name}
            </Button>
          ))}
      </div>
      {reduced && (
        <p className="settings-stage-motion-note">움직임 줄이기가 켜져 있어 마지막 모습만 보여요</p>
      )}
    </div>
  );
}
