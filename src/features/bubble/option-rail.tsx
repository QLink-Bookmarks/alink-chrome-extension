import { EyeOff, Search, Settings, X, type LucideIcon } from 'lucide-react';
import type { Ref, SyntheticEvent } from 'react';

interface OptionRailProps {
  variant: 'bubble' | 'popup';
  ref?: Ref<HTMLDivElement>;
  searchPressed?: boolean;
  searchShortcut?: string;
  hideSiteDisabled?: boolean;
  onSearch?: () => void;
  onSettings: () => void;
  onHideSite?: () => void;
  onClose?: () => void;
}

function handleRailEvent(event: SyntheticEvent) {
  event.stopPropagation();
}

function RailButton({
  label,
  icon: Icon,
  pressed,
  shortcut,
  disabled,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  pressed?: boolean;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="option-rail-button"
      aria-label={label}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut || undefined}
      aria-disabled={disabled || undefined}
      data-search-opener={pressed !== undefined ? '' : undefined}
      onPointerDown={(event) => {
        event.currentTarget.dataset.pointerDown = '';
      }}
      onPointerLeave={(event) => {
        delete event.currentTarget.dataset.pointerDown;
      }}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <Icon aria-hidden="true" />
      <span className="option-rail-label" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

export function OptionRail({
  variant,
  ref,
  searchPressed,
  searchShortcut,
  hideSiteDisabled,
  onSearch,
  onSettings,
  onHideSite,
  onClose,
}: OptionRailProps) {
  return (
    <div
      ref={ref}
      className="option-rail"
      data-variant={variant}
      onClick={handleRailEvent}
      onPointerOver={handleRailEvent}
      onPointerOut={handleRailEvent}
      onPointerMove={handleRailEvent}
      onPointerDown={handleRailEvent}
      onPointerUp={handleRailEvent}
      onPointerCancel={handleRailEvent}
      onMouseDown={handleRailEvent}
      onMouseUp={handleRailEvent}
    >
      <span className="option-rail-glint" aria-hidden="true" />
      {onSearch && (
        <RailButton
          label="링크 검색"
          icon={Search}
          pressed={searchPressed ?? false}
          shortcut={searchShortcut}
          onClick={onSearch}
        />
      )}
      <RailButton label="메이트 설정" icon={Settings} onClick={onSettings} />
      {onHideSite && (
        <>
          <span className="option-rail-divider" aria-hidden="true" />
          <RailButton
            label="이 사이트에서 숨기기"
            icon={EyeOff}
            disabled={hideSiteDisabled}
            onClick={onHideSite}
          />
        </>
      )}
      {variant === 'bubble' && onClose && <RailButton label="닫기" icon={X} onClick={onClose} />}
    </div>
  );
}
