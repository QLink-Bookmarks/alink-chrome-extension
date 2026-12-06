import { useId } from 'react';
import type { SaveProvider } from './messages';
import claude from './provider-logos/claude.svg?raw';
import gemini from './provider-logos/gemini.svg?raw';
import openaiOnDark from './provider-logos/openai-on-dark.svg?raw';
import openaiOnLight from './provider-logos/openai-on-light.svg?raw';

export function ProviderLogo({ kind }: { kind: SaveProvider['kind'] }) {
  const id = useId();
  const logos = {
    claude,
    gemini: gemini.replaceAll('paint0_radial_16771_53212', id),
    openai: openaiOnLight + openaiOnDark,
  };

  return (
    <span
      className="save-provider-logo"
      data-provider-logo={kind}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: logos[kind] }}
    />
  );
}
