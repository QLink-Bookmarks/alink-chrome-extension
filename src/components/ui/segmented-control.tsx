import { useId, type ComponentProps } from 'react';
import { cn } from '@/lib/cn';

interface SegmentedControlProps<T extends string> extends Omit<ComponentProps<'div'>, 'onChange'> {
  value: T;
  options: readonly { value: T; label: string }[];
  onValueChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onValueChange,
  className,
  ...props
}: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div
      {...props}
      role="radiogroup"
      className={cn(
        'inline-flex gap-0.5 rounded-full border border-border-soft bg-muted p-[3px]',
        className,
      )}
    >
      {options.map((option) => (
        <label key={option.value} className="relative flex">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onValueChange(option.value)}
            className="peer sr-only"
          />
          <span className="inline-flex h-7 cursor-pointer items-center rounded-full border border-transparent px-[11px] text-[13px] font-semibold whitespace-nowrap text-muted-foreground peer-checked:border-ring peer-checked:bg-card peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}
