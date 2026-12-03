import { useEffect, useState, type CSSProperties } from 'react';
import type { MateCharacter, MateManifest, MateSize } from '@/lib/mates/manifest';
import type { BadgeSlot, readOverlayGeometry } from '@/lib/mates/overlays';
import type { AccentName } from '@/lib/theme/accents.generated';
import { loadMateAssets, loadMateCatalog } from './mate-assets';
import { useSpriteFrame } from './use-sprite-frame';

type Catalog = Awaited<ReturnType<typeof loadMateCatalog>>;
type Assets = Awaited<ReturnType<typeof loadMateAssets>>;
type Overlay = ReturnType<typeof readOverlayGeometry>[MateSize];
type Result<T> = { value: T } | { error: true };
type Scale = 1 | 2;

function spriteStyle(
  manifest: MateManifest,
  atlas: string,
  frame: number,
  scale: Scale,
): CSSProperties {
  const cell = manifest.frames.find(({ index }) => index === frame)!;
  return {
    width: cell.width * scale,
    height: cell.height * scale,
    backgroundImage: `url("${atlas}")`,
    backgroundSize: `${manifest.atlasColumns * manifest.frameSize * scale}px ${manifest.atlasRows * manifest.frameSize * scale}px`,
    backgroundPosition: `${-cell.x * scale}px ${-cell.y * scale}px`,
    backgroundRepeat: 'no-repeat',
    imageRendering: 'pixelated',
  };
}

function AnimatedSprite({
  assets,
  state,
  baseState,
  scale,
}: {
  assets: Assets;
  state: string;
  baseState: string;
  scale: Scale;
}) {
  const frame = useSpriteFrame(assets.manifest, state, baseState);
  return (
    <div
      aria-hidden
      data-frame={frame}
      style={spriteStyle(assets.manifest, assets.atlas, frame, scale)}
    />
  );
}

function anchoredRect(
  [x, y, width, height]: Overlay['rects']['body'],
  scale: Scale,
): CSSProperties {
  return {
    position: 'absolute',
    left: x * scale,
    top: y * scale,
    width: width * scale,
    height: height * scale,
  };
}

function BadgeCombinations({
  assets,
  geometry,
  state,
  scale,
  accent,
}: {
  assets: Assets;
  geometry: Overlay;
  state: string;
  scale: Scale;
  accent: AccentName;
}) {
  const combinations: { label: string; badges: Partial<Record<BadgeSlot, string>> }[] = [
    { label: '미저장', badges: { primary: 'bookmark-plus' } },
    { label: '저장됨', badges: { primary: 'check' } },
    { label: '폴더 지정', badges: { primary: 'folder-check' } },
    { label: '폴더와 액션', badges: { primary: 'folder-check', secondary: 'action-checklist' } },
    {
      label: '관리 창 열림',
      badges: {
        selection: `selection-${accent}`,
        primary: 'folder-check',
        secondary: 'action-checklist',
      },
    },
    {
      label: '오류',
      badges: { primary: 'folder-check', secondary: 'action-checklist', effect: 'error' },
    },
    {
      label: '저장 중',
      badges: { primary: 'saving-chain', secondary: 'action-checklist', effect: `dots-${accent}` },
    },
  ];

  return (
    <div className="grid gap-2">
      <h3 className="font-medium">실제 상태 조합</h3>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2">
        {combinations.map(({ label, badges }) => {
          function renderBadge(slot: BadgeSlot) {
            const id = badges[slot];
            const src = id && assets.icons.get(id);
            return (
              src && (
                <img
                  src={src}
                  alt=""
                  data-slot={slot}
                  data-icon={id}
                  style={{
                    ...anchoredRect(geometry.rects[slot], scale),
                    imageRendering: 'pixelated',
                  }}
                />
              )
            );
          }
          const body = spriteStyle(
            assets.manifest,
            assets.atlas,
            assets.manifest.animations[state]!.frames[0]!,
            scale,
          );
          return (
            <figure
              className="grid justify-items-center gap-2 rounded-md border border-border p-2"
              key={label}
            >
              <div
                className="relative"
                style={{ width: geometry.stageSize * scale, height: geometry.stageSize * scale }}
              >
                {renderBadge('selection')}
                <div
                  data-slot="body"
                  style={{ ...body, ...anchoredRect(geometry.rects.body, scale) }}
                />
                {renderBadge('primary')}
                {renderBadge('secondary')}
                {renderBadge('effect')}
              </div>
              <figcaption>{label}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}

function MateSamples({
  catalog,
  character,
  size,
  scale,
  accent,
}: {
  catalog: Catalog;
  character: MateCharacter;
  size: MateSize;
  scale: Scale;
  accent: AccentName;
}) {
  const [result, setResult] = useState<Result<Assets>>();
  useEffect(() => {
    const controller = new AbortController();
    void loadMateAssets(character, size, catalog.icons, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult({ value });
      },
      () => {
        if (!controller.signal.aborted) setResult({ error: true });
      },
    );
    return () => controller.abort();
  }, [catalog, character, size]);

  if (!result) return <p role="status">메이트 데이터를 불러오는 중입니다.</p>;
  if ('error' in result)
    return <p role="alert">{character.displayName} 스프라이트를 불러오지 못했습니다.</p>;
  const assets = result.value;
  const states = Object.entries(assets.manifest.animations);
  const baseState = (states.find(([, animation]) => animation.mode === 'static') ?? states[0]!)[0];

  return (
    <>
      <div
        className="grid grid-cols-[repeat(auto-fit,minmax(136px,1fr))] gap-2"
        aria-label="메이트 상태"
        role="group"
      >
        {states.map(([state, animation]) => (
          <figure
            key={state}
            data-state={state}
            className="grid justify-items-center gap-2 rounded-md border border-border p-2"
          >
            <AnimatedSprite assets={assets} state={state} baseState={baseState} scale={scale} />
            <figcaption className="text-center">
              {animation.label}
              <span className="block text-xs text-muted-foreground">{state}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="grid gap-2">
        <h3 className="font-medium">공용 아이콘</h3>
        <ul className="flex flex-wrap gap-2" aria-label="공용 아이콘">
          {Array.from(assets.icons, ([id, src]) => (
            <li
              title={id}
              key={id}
              className="grid place-items-center rounded-md border border-border p-2"
            >
              <img
                src={src}
                alt={id}
                style={{ width: size * scale * 0.375, imageRendering: 'pixelated' }}
              />
            </li>
          ))}
        </ul>
      </div>
      <BadgeCombinations
        assets={assets}
        geometry={catalog.overlay[size]}
        state={baseState}
        scale={scale}
        accent={accent}
      />
    </>
  );
}

export function MatePreview({ accent }: { accent: AccentName }) {
  const [result, setResult] = useState<Result<Catalog>>();
  const [characterId, setCharacterId] = useState<string>();
  const [size, setSize] = useState<MateSize>(32);
  const [scale, setScale] = useState<Scale>(1);

  useEffect(() => {
    const controller = new AbortController();
    void loadMateCatalog(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult({ value });
      },
      () => {
        if (!controller.signal.aborted) setResult({ error: true });
      },
    );
    return () => controller.abort();
  }, []);
  if (!result) return <p role="status">메이트 카탈로그를 불러오는 중입니다.</p>;
  if ('error' in result) return <p role="alert">메이트 카탈로그를 불러오지 못했습니다.</p>;
  const catalog = result.value;
  const character =
    catalog.characters.find(({ id }) => id === characterId) ?? catalog.characters[0];
  if (!character) return <p role="alert">메이트 카탈로그가 비어 있습니다.</p>;
  const selectClass = 'h-8 rounded-md border border-input bg-background px-2';

  return (
    <>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          캐릭터
          <select
            className={selectClass}
            value={character.id}
            onChange={(event) => setCharacterId(event.target.value)}
          >
            {catalog.characters.map(({ id, displayName }) => (
              <option key={id} value={id}>
                {displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          크기
          <select
            className={selectClass}
            value={size}
            onChange={(event) => setSize(event.target.value === '64' ? 64 : 32)}
          >
            {character.sizes.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          배율
          <select
            className={selectClass}
            value={scale}
            onChange={(event) => setScale(event.target.value === '2' ? 2 : 1)}
          >
            <option value="1">1×</option>
            <option value="2">2×</option>
          </select>
        </label>
      </div>
      <MateSamples
        key={`${character.id}/${size}`}
        catalog={catalog}
        character={character}
        size={size}
        scale={scale}
        accent={accent}
      />
    </>
  );
}
