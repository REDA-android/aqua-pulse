/**
 * Pure formatting and parsing utilities for the AQUA-PULSE mobile experience.
 * Keeps missing-data presentation crisp ("N/A" / "Donnée indisponible") and
 * guarantees sequential 1, 2, 3 numbering for structured mobile Brief sections.
 */

export interface BriefSection {
  number: number;
  title: string;
  body: string;
  bullets: string[];
}

const RAW_MISSING_PATTERNS = [
  /^non\s+mesur[ée]e?s?$/i,
  /^n\/?a$/i,
  /^—$/,
  /^-$/,
  /^null$/i,
  /^undefined$/i,
  /^nan$/i,
];

const TECHNICAL_ERROR_PATTERNS = [
  /\bhttp\s*\d{3}\b/i,
  /\btimeout\b/i,
  /\beconn\w*\b/i,
  /\bfetch\s+failed\b/i,
  /\bnetwork\s*error\b/i,
  /\babort(?:ed)?\b/i,
  /\b50[0-9]\b/,
  /\b40[0-9]\b/,
  /api\s+.*\bindisponible\b/i,
  /flux\s+.*\bindisponible\b/i,
  /catalogue\s+.*\bindisponible\b/i,
  /temporairement\s+indisponible/i,
  /donn[ée]es?\s+.*\bindisponibles?\b/i,
];

/**
 * Returns true if a metric value is missing, nullish, or a raw placeholder.
 */
export function isMissingMetricValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return !Number.isFinite(value);
  const str = String(value).trim();
  if (!str) return true;
  return RAW_MISSING_PATTERNS.some((re) => re.test(str));
}

/**
 * Normalizes raw missing-data notes or technical API errors into clean French pills.
 */
export function normalizeUnavailableLabel(
  rawNote?: string | null,
  variant: 'short' | 'pill' = 'pill'
): string {
  const trimmed = (rawNote ?? '').trim();
  if (!trimmed) {
    return variant === 'short' ? 'N/A' : 'Donnée indisponible';
  }
  if (RAW_MISSING_PATTERNS.some((re) => re.test(trimmed))) {
    return 'N/A';
  }
  if (TECHNICAL_ERROR_PATTERNS.some((re) => re.test(trimmed))) {
    return variant === 'short' ? 'N/A' : 'Donnée indisponible';
  }
  return trimmed;
}

/**
 * Replaces ambiguous "non mesurée" phrasing inside prose (such as deterministic Brief)
 * with clean "N/A" without modifying real numbers or telemetry.
 */
export function sanitizeBriefProse(text: string): string {
  return text
    .replace(/\bnon\s+mesur[ée]e?s?\b/gi, 'N/A')
    .replace(/\bObservation\s+indisponible\b/gi, 'Donnée indisponible');
}

/**
 * Parses a Gemma / deterministic field brief into structured numbered sections
 * with guaranteed sequential 1, 2, 3 numbering (never repeating 1., 1., 1.).
 */
export function parseBriefSections(rawBrief: string): BriefSection[] {
  const cleaned = sanitizeBriefProse(rawBrief || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  const sections: BriefSection[] = [];
  let current: BriefSection | null = null;

  const stripBold = (s: string) => s.replace(/^\*\*|\*\*$/g, '').trim();

  const splitHeadingAndBody = (content: string): { title: string; body: string } => {
    const cleanContent = content.trim();
    // Matches "**Title** : body" or "Title (Place) : body"
    const colonIdx = cleanContent.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 72) {
      const left = stripBold(cleanContent.slice(0, colonIdx).replace(/\*\*/g, '').trim());
      const right = cleanContent.slice(colonIdx + 1).trim();
      if (left.length >= 3) {
        return { title: left, body: right };
      }
    }
    return { title: stripBold(cleanContent.replace(/\*\*/g, '')), body: '' };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Numbered section header: "1. Diagnostic..." or "### 1. Diagnostic..." or "**1. Diagnostic**"
    const numberedMatch = trimmed.match(/^(?:#{1,3}\s+)?(?:\*\*)?(\d+)[.)]\s+(.+)$/);
    if (numberedMatch) {
      const nextNum = sections.length + 1;
      const { title, body } = splitHeadingAndBody(numberedMatch[2]);
      current = {
        number: nextNum,
        title: title || `Section ${nextNum}`,
        body,
        bullets: [],
      };
      sections.push(current);
      continue;
    }

    // Markdown heading without number (e.g. "### Actions terrain")
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      const nextNum = sections.length + 1;
      const { title, body } = splitHeadingAndBody(headingMatch[1]);
      current = {
        number: nextNum,
        title: title || `Section ${nextNum}`,
        body,
        bullets: [],
      };
      sections.push(current);
      continue;
    }

    // Bullet item inside current section
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!current) {
        current = {
          number: sections.length + 1,
          title: 'Actions terrain',
          body: '',
          bullets: [],
        };
        sections.push(current);
      }
      current.bullets.push(bulletMatch[1].trim());
      continue;
    }

    // Body continuation line
    if (!current) {
      current = {
        number: sections.length + 1,
        title: 'Synthèse hydrique',
        body: trimmed,
        bullets: [],
      };
      sections.push(current);
    } else {
      current.body = current.body ? `${current.body} ${trimmed}` : trimmed;
    }
  }

  return sections;
}
