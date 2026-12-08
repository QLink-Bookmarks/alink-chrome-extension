import { Check } from 'lucide-react';
import { useId } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { mateNames } from '@/features/mate/mate-names';
import { MatePortrait } from '@/features/mate/mate-portrait';
import { useMateStageAssets } from './mate-stage';

const families = Object.keys(mateNames) as (keyof typeof mateNames)[];

function MatePickerTile({
  family,
  character,
  name,
  onCharacterChange,
}: {
  family: keyof typeof mateNames;
  character: string;
  name: string;
  onCharacterChange: (character: string) => void;
}) {
  const label = useId();
  const [currentFamily, color = 'pink'] = character.split('-');
  const selected = currentFamily === family;
  const hasColors = family !== 'jun' && family !== 'min' && family !== 'circle';
  const next = hasColors ? `${family}-${color}` : family;
  const assets = useMateStageAssets(
    selected ? character : hasColors ? `${family}-pink` : family,
    32,
  );

  return (
    <div className="settings-mate-tile" data-circle={family === 'circle'}>
      <input
        type="radio"
        name={name}
        aria-labelledby={label}
        checked={selected}
        onChange={() => onCharacterChange(next)}
      />
      <div className="settings-mate-tile-face">
        <div className="settings-mate-portrait">
          <MatePortrait assets={assets} />
        </div>
        <span id={label}>{mateNames[family]}</span>
        {selected && <Check size={15} aria-hidden="true" />}
      </div>
    </div>
  );
}

interface MatePickerProps {
  character: string | undefined;
  onCharacterChange: (character: string) => void;
}

export function MatePicker({ character, onCharacterChange }: MatePickerProps) {
  const id = useId();
  return (
    <section className="settings-mate-picker" aria-labelledby={id}>
      <h2 id={id}>메이트 고르기</h2>
      {character ? (
        <div className="settings-mate-tiles" role="radiogroup" aria-labelledby={id}>
          {families.map((family) => (
            <MatePickerTile
              key={family}
              family={family}
              character={character}
              name={id}
              onCharacterChange={onCharacterChange}
            />
          ))}
        </div>
      ) : (
        <div className="settings-mate-picker-loading" aria-busy="true">
          <Skeleton className="settings-skeleton" />
          <Skeleton className="settings-skeleton" />
          <Skeleton className="settings-skeleton" />
        </div>
      )}
    </section>
  );
}
