import type { MateAssets } from './assets';
import './mate.css';

interface MatePortraitProps {
  assets: MateAssets | undefined;
  className?: string;
}

export function MatePortrait({ assets, className }: MatePortraitProps) {
  if (assets?.kind === 'circle') {
    return (
      <div
        aria-hidden="true"
        className={className}
        style={{ display: 'grid', placeItems: 'center' }}
      >
        <span className="mate-circle" />
      </div>
    );
  }

  const frame = assets?.manifest.frames.find(
    ({ index }) => index === assets.manifest.animations.standing?.frames[0],
  );
  return (
    <div
      aria-hidden="true"
      className={className}
      style={
        assets && frame
          ? {
              width: assets.manifest.frameSize,
              height: assets.manifest.frameSize,
              backgroundImage: `url("${assets.atlas}")`,
              backgroundPosition: `${-frame.x}px ${-frame.y}px`,
              backgroundRepeat: 'no-repeat',
              imageRendering: 'pixelated',
            }
          : undefined
      }
    />
  );
}
