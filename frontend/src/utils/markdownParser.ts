export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'code'; value: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; tokens: InlineToken[] }
  | { type: 'bullet-list'; items: InlineToken[][] }
  | { type: 'ordered-list'; start: number; numbers: number[]; items: InlineToken[][] }
  | { type: 'paragraph'; tokens: InlineToken[] };

/**
 * Parses inline markdown (**bold**, `code`, *italic*) into safe structured tokens
 * without ever emitting raw HTML.
 */
export function parseInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ type: 'text', value: text.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: 'text', value: raw });
    }
    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIdx) });
  }

  return tokens.length > 0 ? tokens : [{ type: 'text', value: text }];
}

/**
 * Parses block-level markdown (headings, bullet lists, numbered lists, paragraphs)
 * returned by Gemini responses into clean renderable blocks.
 */
export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];

  let paragraphLines: string[] = [];
  let bulletItems: InlineToken[][] = [];
  let orderedItems: InlineToken[][] = [];
  let orderedNumbers: number[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    blocks.push({
      type: 'paragraph',
      tokens: parseInlineMarkdown(paragraphLines.join(' ')),
    });
    paragraphLines = [];
  };

  const flushBullets = () => {
    if (bulletItems.length === 0) return;
    blocks.push({ type: 'bullet-list', items: bulletItems });
    bulletItems = [];
  };

  const flushOrdered = () => {
    if (orderedItems.length === 0) return;
    blocks.push({
      type: 'ordered-list',
      start: orderedNumbers[0] ?? 1,
      numbers: orderedNumbers,
      items: orderedItems,
    });
    orderedItems = [];
    orderedNumbers = [];
  };

  const flushAll = () => {
    flushParagraph();
    flushBullets();
    flushOrdered();
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushAll();
      continue;
    }

    // Headings: #, ##, ###
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushAll();
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        tokens: parseInlineMarkdown(headingMatch[2].trim()),
      });
      continue;
    }

    // Bullet list items: * item or - item
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      flushOrdered();
      bulletItems.push(parseInlineMarkdown(bulletMatch[1].trim()));
      continue;
    }

    // Ordered list items: 1. item, 2. item, 3) item
    const orderedMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      flushBullets();
      const parsedNum = Number.parseInt(orderedMatch[1], 10);
      orderedNumbers.push(Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : orderedItems.length + 1);
      orderedItems.push(parseInlineMarkdown(orderedMatch[2].trim()));
      continue;
    }

    // Standalone bold title line (e.g. **Diagnostic opérationnel — Zone ...**)
    if (/^\*\*[^*]+\*\*$/.test(trimmed) && paragraphLines.length === 0) {
      flushBullets();
      flushOrdered();
      blocks.push({
        type: 'heading',
        level: 3,
        tokens: [{ type: 'bold', value: trimmed.slice(2, -2) }],
      });
      continue;
    }

    flushBullets();
    flushOrdered();
    paragraphLines.push(trimmed);
  }

  flushAll();
  return blocks;
}
