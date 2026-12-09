import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { browser } from 'wxt/browser';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuthStatus } from '@/features/auth/messages';
import type { SaveProvider } from '@/features/save/messages';
import { ProviderLogo } from '@/features/save/provider-logo';
import type { AiDefaultResult, AiDefaultSelection } from './messages';
import './ai-default-row.css';

const aiDefaultKey = ['settings', 'ai-default'] as const;
const label = '기본 제공자';
const providerKinds = new Map<string, SaveProvider['kind']>([
  ['GEMINI', 'gemini'],
  ['CLAUDE', 'claude'],
  ['OPENAI', 'openai'],
]);

export function useAiDefaultQuery(status: AuthStatus) {
  const query = useQuery({
    queryKey: aiDefaultKey,
    enabled: status === 'signed-in',
    staleTime: Infinity,
    retry: false,
    networkMode: 'always',
    queryFn: async (): Promise<AiDefaultResult> => {
      try {
        return (
          (await browser.runtime.sendMessage({ type: 'settings/ai-default/get' })) ?? {
            status: 'error',
          }
        );
      } catch {
        return { status: 'error' };
      }
    },
  });
  return status === 'signed-in' ? query.data : { status: 'signed-out' as const };
}

export function useUpdateAiDefaultMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (selection: AiDefaultSelection) => {
      const previous = client.getQueryData<AiDefaultResult>(aiDefaultKey);
      const result = await browser.runtime.sendMessage({
        type: 'settings/ai-default/set',
        ...selection,
      });
      if (!result?.ok) throw new Error('AI default update failed');
      return previous;
    },
    onSuccess: (previous, { providerId }) => {
      client.setQueryData<AiDefaultResult>(aiDefaultKey, (current) =>
        current === previous && current?.status === 'ok' ? { ...current, providerId } : current,
      );
    },
  });
}

export interface AiDefaultRowProps {
  result: AiDefaultResult | undefined;
  pending: AiDefaultSelection | undefined;
  onChange: (selection: AiDefaultSelection) => void;
}

export function AiDefaultRow({ result, pending, onChange }: AiDefaultRowProps) {
  const [active, setActive] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const providers =
    result?.status === 'ok'
      ? result.providers.flatMap((provider) => {
          const kind = providerKinds.get(provider.providerType);
          return kind ? [{ ...provider, kind }] : [];
        })
      : [];
  const open = active !== null && providers.length > 0 && !pending;

  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (open && active !== null) {
      document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, id, open]);

  if (!result) {
    return (
      <section className="settings-ai-default" aria-label={label} aria-busy="true">
        <div className="settings-row">
          <span className="settings-label">{label}</span>
          <Skeleton className="settings-ai-skeleton" />
        </div>
      </section>
    );
  }
  if (result.status !== 'ok' || !providers.length) return null;

  const selectedIndex = providers.findIndex(
    ({ providerId }) => providerId === (pending ?? result).providerId,
  );
  const selected = providers[selectedIndex];

  function handleClose() {
    setActive(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleSelect(index: number) {
    const provider = providers[index];
    handleClose();
    if (!pending && provider && index !== selectedIndex) {
      onChange({ providerId: provider.providerId, modelId: provider.modelId });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (pending) return;
    const { key } = event;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      const first = step === 1 ? 0 : providers.length - 1;
      setActive(
        active === null
          ? selectedIndex === -1
            ? first
            : selectedIndex
          : Math.max(0, Math.min(active + step, providers.length - 1)),
      );
    } else if (open && (key === 'Home' || key === 'End')) {
      event.preventDefault();
      setActive(key === 'Home' ? 0 : providers.length - 1);
    } else if (open && key === 'Escape') {
      event.preventDefault();
      handleClose();
    } else if (open && (key === 'Enter' || key === ' ')) {
      event.preventDefault();
      handleSelect(active);
    } else if (open && key === 'Tab') {
      handleClose();
    }
  }

  return (
    <section
      className="settings-ai-default"
      aria-label={label}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="settings-row settings-ai-control">
        <span className="settings-label">{label}</span>
        <Button
          ref={trigger}
          variant="outline"
          className="settings-ai-trigger"
          aria-label={selected ? `${label}, ${selected.label}` : label}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-disabled={pending !== undefined}
          onClick={() => {
            if (!pending) setActive(open ? null : Math.max(0, selectedIndex));
          }}
        >
          {selected && (
            <>
              <ProviderLogo kind={selected.kind} />
              <span className="settings-ai-name">{selected.label}</span>
            </>
          )}
          <ChevronDown aria-hidden="true" />
        </Button>
        {open && (
          <div
            ref={list}
            id={id}
            role="listbox"
            aria-label={label}
            aria-activedescendant={`${id}-${active}`}
            tabIndex={-1}
            className="settings-ai-options"
          >
            {providers.map(({ providerId, label, kind }, index) => (
              <div
                key={providerId}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === selectedIndex}
                data-active={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(index)}
              >
                <ProviderLogo kind={kind} />
                {label}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="settings-ai-models">
        <p>제공사 별 모델은 서비스의 사용량 제한에 따라 순차적으로 선택되어 사용됩니다.</p>
        {result.catalog.map(({ providerId, label, modelNames }) => (
          <p key={providerId}>
            {label} · {modelNames.join(', ')}
          </p>
        ))}
      </div>
    </section>
  );
}
