import { isHttpUrl, normalizeUrl } from '@/lib/url/normalize-url';

interface LinkCandidate {
  href: string;
  rawHref: string;
  text: string;
}

type LinkTarget = { kind: 'page' } | { kind: 'link'; url: string; title: string; hostname: string };

type LinkElement = HTMLAnchorElement | HTMLAreaElement;

export function resolveLinkTarget(
  { href, rawHref, text }: LinkCandidate,
  pageUrl: string,
): LinkTarget | null {
  const raw = rawHref.trim();
  if (!raw || raw === '#' || !isHttpUrl(href)) return null;

  let hostname: string;
  try {
    hostname = new URL(href).hostname;
  } catch {
    return null;
  }

  const normalized = normalizeUrl(href);
  if (normalized !== null && normalized === normalizeUrl(pageUrl)) return { kind: 'page' };

  const title = text.trim().replace(/\s+/g, ' ').slice(0, 300) || href;
  return { kind: 'link', url: href, title, hostname };
}

function findLink(event: Event) {
  return event
    .composedPath()
    .find(
      (element): element is LinkElement =>
        (element instanceof HTMLAnchorElement || element instanceof HTMLAreaElement) &&
        element.hasAttribute('href'),
    );
}

function readLink(link: LinkElement): LinkCandidate {
  return {
    href: link.href,
    rawHref: link.getAttribute('href') ?? '',
    text: link instanceof HTMLAnchorElement ? link.innerText : '',
  };
}

export function trackLinkTargets(signal: AbortSignal) {
  let hoveredLink: LinkElement | undefined;
  let menuLink: LinkCandidate | undefined;

  function handlePointerOver(event: PointerEvent) {
    if (event.isTrusted) hoveredLink = findLink(event);
  }

  function handlePointerOut(event: PointerEvent) {
    if (event.isTrusted && event.relatedTarget === null) hoveredLink = undefined;
  }

  function handleContextMenu(event: MouseEvent) {
    if (!event.isTrusted) return;
    const link = findLink(event);
    menuLink = link && readLink(link);
  }

  const options = { capture: true, passive: true, signal };
  document.addEventListener('pointerover', handlePointerOver, options);
  document.addEventListener('pointerout', handlePointerOut, options);
  document.addEventListener('contextmenu', handleContextMenu, options);

  return {
    readHoveredLink() {
      if (
        signal.aborted ||
        !hoveredLink?.isConnected ||
        hoveredLink.ownerDocument !== document ||
        !hoveredLink.matches(':hover')
      ) {
        return undefined;
      }
      return readLink(hoveredLink);
    },
    readMenuLink(url: string): LinkCandidate {
      if (!signal.aborted && menuLink?.href === url) return menuLink;
      return { href: url, rawHref: url, text: '' };
    },
  };
}
