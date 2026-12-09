import { useId } from 'react';
import { cn } from '@/lib/cn';
import type { AccentName } from '@/lib/theme/accents.generated';
import './color-dots.css';

interface ColorDotsProps {
  label: string;
  value: string;
  options: readonly { value: AccentName; label: string }[];
  onValueChange: (value: AccentName) => void;
  className?: string;
}

export function ColorDots({ label, value, options, onValueChange, className }: ColorDotsProps) {
  const name = useId();

  return (
    <div className={cn('color-dots', className)} role="radiogroup" aria-label={label}>
      {options.map(({ value: color, label: colorLabel }) => (
        <label key={color}>
          <input
            type="radio"
            className="sr-only"
            name={name}
            aria-label={colorLabel}
            checked={value === color}
            onChange={() => onValueChange(color)}
          />
          <span data-color={color} />
        </label>
      ))}
    </div>
  );
}
