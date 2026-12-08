interface HighlightRange {
  start: number;
  end: number;
}

export interface TextSegment {
  value: string;
  match: boolean;
}

export function splitTitle(text: string, query: string): TextSegment[] {
  const trimmed = query.trim();
  if (!trimmed) return [{ value: text, match: false }];

  const lower = text.toLowerCase();
  const target = trimmed.toLowerCase();
  const segments: TextSegment[] = [];
  let index = 0;
  while (index < text.length) {
    const found = lower.indexOf(target, index);
    if (found === -1) {
      segments.push({ value: text.slice(index), match: false });
      break;
    }
    if (found > index) segments.push({ value: text.slice(index, found), match: false });
    segments.push({ value: text.slice(found, found + target.length), match: true });
    index = found + target.length;
  }
  return segments;
}

function splitsSurrogatePair(text: string, index: number) {
  if (index <= 0 || index >= text.length) return false;
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

function isValidRange(text: string, { start, end }: HighlightRange) {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    0 <= start &&
    start < end &&
    end <= text.length &&
    !splitsSurrogatePair(text, start) &&
    !splitsSurrogatePair(text, end)
  );
}

const ellipsis = '…';

function collapseSnippet(text: string, highlights: HighlightRange[]) {
  const lastWordIndex = (end: number) => text.slice(0, end).search(/\S\s*$/);
  const last = lastWordIndex(text.length);
  const keepBefore = text[last] === ellipsis ? lastWordIndex(last) : last;
  const positions: number[] = [];
  let folded = '';
  for (let index = 0; index < text.length; index += 1) {
    positions.push(folded.length);
    const char = text.charAt(index);
    if (!/\s/.test(char)) {
      folded += char;
    } else if (
      index < keepBefore &&
      folded !== '' &&
      folded !== ellipsis &&
      !folded.endsWith(' ')
    ) {
      folded += ' ';
    }
  }
  positions.push(folded.length);
  return {
    text: folded,
    highlights: highlights
      .map(({ start, end }) => ({ start: positions[start]!, end: positions[end]! }))
      .filter(({ start, end }) => start < end),
  };
}

export function getSnippetLabel(text: string) {
  return collapseSnippet(text, []).text.replace(/^…|…$/g, '');
}

function windowSnippet(rawText: string, rawHighlights: HighlightRange[]) {
  const { text, highlights } = collapseSnippet(
    rawText,
    rawHighlights.filter((range) => isValidRange(rawText, range)),
  );
  const ranges = highlights.sort((a, b) => a.start - b.start || a.end - b.end);
  const first = ranges[0];
  if (!first || first.start <= 12) return { text, ranges };

  let start = first.start - 10;
  const space = text.lastIndexOf(' ', start - 1);
  if (space >= start - 6 && space >= 0) start = space + 1;
  if (splitsSurrogatePair(text, start)) start -= 1;
  const tail = text.slice(start).trimStart();
  const offset = text.length - tail.length - ellipsis.length;

  return {
    text: ellipsis + tail,
    ranges: ranges.map(({ start, end }) => ({ start: start - offset, end: end - offset })),
  };
}

export function splitSnippet(rawText: string, rawHighlights: HighlightRange[]): TextSegment[] {
  const { text, ranges } = windowSnippet(rawText, rawHighlights);
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    if (range.start > cursor) {
      segments.push({ value: text.slice(cursor, range.start), match: false });
    }
    segments.push({ value: text.slice(range.start, range.end), match: true });
    cursor = range.end;
  }
  if (cursor < text.length) segments.push({ value: text.slice(cursor), match: false });
  return segments;
}
