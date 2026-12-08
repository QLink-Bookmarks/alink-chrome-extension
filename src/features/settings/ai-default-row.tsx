import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { browser } from 'wxt/browser';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuthStatus } from '@/features/auth/messages';
import type { AiDefaultResult, AiDefaultSelection } from './messages';
import './ai-default-row.css';

const aiDefaultKey = ['settings', 'ai-default'] as const;
const label = '기본 제공자';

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
    onSuccess: (previous, selection) => {
      client.setQueryData<AiDefaultResult>(aiDefaultKey, (current) =>
        current === previous && current?.status === 'ok' ? { ...current, ...selection } : current,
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
  const providers = result?.status === 'ok' ? result.providers : [];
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
      <div className="settings-row" aria-busy="true">
        <span className="settings-label">{label}</span>
        <Skeleton className="settings-ai-skeleton" />
      </div>
    );
  }
  if (result.status !== 'ok' || !providers.length) return null;

  const selection = pending ?? result;
  const choices = providers.flatMap(({ providerId, label, models }) =>
    models.map(({ id: modelId, model }) => ({ providerId, modelId, model, label })),
  );
  const selectedIndex = choices.findIndex(
    ({ providerId, modelId }) =>
      providerId === selection.providerId && modelId === selection.modelId,
  );
  const current = choices[selectedIndex];
  const display = current ? `${current.label} · ${current.model}` : undefined;

  function handleClose() {
    setActive(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleSelect(index: number) {
    const choice = choices[index];
    handleClose();
    if (!pending && choice && index !== selectedIndex) {
      onChange({ providerId: choice.providerId, modelId: choice.modelId });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (pending) return;
    const { key } = event;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      const first = step === 1 ? 0 : choices.length - 1;
      setActive(
        active === null
          ? selectedIndex === -1
            ? first
            : selectedIndex
          : Math.max(0, Math.min(active + step, choices.length - 1)),
      );
    } else if (open && (key === 'Home' || key === 'End')) {
      event.preventDefault();
      setActive(key === 'Home' ? 0 : choices.length - 1);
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

  let index = 0;
  return (
    <div
      className="settings-row settings-ai-default"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="settings-ai-control">
        <span className="settings-label">{label}</span>
        <Button
          ref={trigger}
          variant="outline"
          className="settings-ai-trigger"
          aria-label={display ? `${label}, ${display}` : label}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-disabled={pending !== undefined}
          onClick={() => {
            if (!pending) setActive(open ? null : Math.max(0, selectedIndex));
          }}
        >
          {display && <span>{display}</span>}
          <ChevronDown aria-hidden="true" />
        </Button>
      </div>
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
          {providers.map(({ providerId, label, models }) => (
            <div key={providerId} role="group" aria-label={label}>
              <span aria-hidden="true">{label}</span>
              {models.map(({ id: modelId, model }) => {
                const option = index++;
                return (
                  <div
                    key={modelId}
                    id={`${id}-${option}`}
                    role="option"
                    aria-selected={option === selectedIndex}
                    data-active={option === active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelect(option)}
                  >
                    {model}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
