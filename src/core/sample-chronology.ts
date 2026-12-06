export const SAMPLE_CHRONOLOGY_MARKER_PREFIX = 'remedytrace-demo-chronology';
export const SAMPLE_DATA_MARKER_LABEL = 'remedytrace-demo';
export const GOLDEN_DATASET_ANCHOR_ISO = '2026-12-05T00:00:00.000Z';

const GOLDEN_ANCHOR_MS = Date.parse(GOLDEN_DATASET_ANCHOR_ISO);
const MAX_SIMULATED_LOOKBACK_DAYS = 355;

export interface ParsedSampleChronology {
  cleanDescription: string | null;
  hasDemoLabel: boolean;
  hasValidMarker: boolean;
  occurredAtIso: string | null;
  openedAtIso: string | null;
  dueAtDate: string | null;
}

export function hasSampleDemoLabel(labels: readonly string[]): boolean {
  return labels.some((l) => l.trim().toLowerCase() === SAMPLE_DATA_MARKER_LABEL);
}

export function hasSampleDemoSummaryPrefix(summary: string | null | undefined): boolean {
  return typeof summary === 'string' && /^\s*\[DEMO\]/i.test(summary);
}

export function detectSampleIssueSignals(input: {
  labels?: readonly string[];
  summary?: string | null;
  simulatedOccurredAt?: string | null;
  isSimulatedChronology?: boolean;
  isDueDateSimulated?: boolean;
  description?: string | null;
}): {
  isSampleDemo: boolean;
  hasDemoLabel: boolean;
  hasDemoSummaryPrefix: boolean;
  hasSimulatedChronology: boolean;
} {
  const labels = input.labels ?? [];
  const hasDemoLabel = hasSampleDemoLabel(labels);
  const hasDemoSummaryPrefix = hasSampleDemoSummaryPrefix(input.summary);
  const parsedMarker =
    hasDemoLabel && input.description
      ? parseSampleChronologyFromDescription(input.description, labels).hasValidMarker
      : false;
  const hasSimulatedChronology = Boolean(
    input.simulatedOccurredAt || input.isSimulatedChronology || input.isDueDateSimulated || parsedMarker,
  );
  return {
    isSampleDemo: hasDemoLabel || hasDemoSummaryPrefix || hasSimulatedChronology,
    hasDemoLabel,
    hasDemoSummaryPrefix,
    hasSimulatedChronology,
  };
}

/**
 * Validates an ISO-8601 timestamp with an explicit timezone designator (Z or +-HH:MM)
 * and rejects calendar overflows (e.g. Feb 30 or month 13). Converts to canonical UTC ISO string.
 */
export function parseStrictIsoTimestamp(raw: string): string | null {
  const trimmed = raw.trim();
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(
      trimmed,
    );
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  // Validate exact Gregorian calendar date without rollover
  const calendarCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  if (match[9]) {
    const offHours = Number(match[10]);
    const offMins = Number(match[11]);
    if (offHours > 23 || offMins > 59) return null;
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}

/**
 * Validates a calendar date YYYY-MM-DD strictly without rollover.
 */
export function parseStrictIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return trimmed;
}

/**
 * Computes a deterministic simulated timestamp relative to `referenceNowIso` preserving
 * the exact day/hour offset from `GOLDEN_DATASET_ANCHOR_ISO` inside the 365-day window.
 */
export function computeSimulatedTimestamp(
  seedIso: string,
  referenceNowIso: string,
): string {
  const seedMs = Date.parse(seedIso);
  const refMs = Date.parse(referenceNowIso);
  if (Number.isNaN(seedMs) || Number.isNaN(refMs)) {
    return referenceNowIso;
  }

  const deltaMs = seedMs - GOLDEN_ANCHOR_MS;
  const minMs = refMs - MAX_SIMULATED_LOOKBACK_DAYS * 86_400_000;
  const targetMs = Math.max(minMs, Math.min(refMs, refMs + deltaMs));
  return new Date(targetMs).toISOString();
}

/**
 * Computes a deterministic simulated YYYY-MM-DD due date relative to `referenceNowIso`.
 */
export function computeSimulatedDueDate(
  seedDate: string,
  referenceNowIso: string,
): string {
  const seedMs = Date.parse(`${seedDate}T00:00:00.000Z`);
  const refMs = Date.parse(referenceNowIso);
  if (Number.isNaN(seedMs) || Number.isNaN(refMs)) {
    return seedDate;
  }

  const deltaMs = seedMs - GOLDEN_ANCHOR_MS;
  const minMs = refMs - MAX_SIMULATED_LOOKBACK_DAYS * 86_400_000;
  const targetMs = Math.max(minMs, Math.min(refMs, refMs + deltaMs));
  return new Date(targetMs).toISOString().slice(0, 10);
}

/**
 * Formats an explicit machine-readable chronology marker line for sample Jira descriptions.
 */
export function formatIncidentChronologyMarker(occurredAtIso: string): string {
  const valid = parseStrictIsoTimestamp(occurredAtIso);
  if (!valid) {
    throw new Error(`Invalid simulated incident occurredAt timestamp: "${occurredAtIso}"`);
  }
  return `[${SAMPLE_CHRONOLOGY_MARKER_PREFIX} occurredAt="${valid}"]`;
}

export function formatActionChronologyMarker(
  openedAtIso: string,
  dueAtDate: string | null,
): string {
  const validOpened = parseStrictIsoTimestamp(openedAtIso);
  if (!validOpened) {
    throw new Error(`Invalid simulated action openedAt timestamp: "${openedAtIso}"`);
  }
  if (dueAtDate) {
    const validDue = parseStrictIsoDate(dueAtDate);
    if (!validDue) {
      throw new Error(`Invalid simulated action dueAt date: "${dueAtDate}"`);
    }
    return `[${SAMPLE_CHRONOLOGY_MARKER_PREFIX} openedAt="${validOpened}" dueAt="${validDue}"]`;
  }
  return `[${SAMPLE_CHRONOLOGY_MARKER_PREFIX} openedAt="${validOpened}"]`;
}

export function appendSampleChronologyMarker(
  description: string | null,
  markerLine: string,
): string {
  const base = description?.trim() ?? '';
  return base ? `${base}\n\n${markerLine}` : markerLine;
}

const MARKER_LINE_REGEX =
  /\[remedytrace-demo-chronology\s+([^\]]+)\]/gi;

/**
 * Extracts and validates a simulated chronology marker ONLY when the Jira issue carries
 * the explicit `remedytrace-demo` label. Real issues without that label never trigger
 * marker parsing or description stripping, and malformed markers fail safely to null.
 */
export function parseSampleChronologyFromDescription(
  description: string | null,
  labels: readonly string[],
): ParsedSampleChronology {
  const hasDemoLabel = hasSampleDemoLabel(labels);
  if (!description || !hasDemoLabel) {
    return {
      cleanDescription: description,
      hasDemoLabel,
      hasValidMarker: false,
      occurredAtIso: null,
      openedAtIso: null,
      dueAtDate: null,
    };
  }

  let occurredAtIso: string | null = null;
  let openedAtIso: string | null = null;
  let dueAtDate: string | null = null;
  let foundValid = false;

  const matches = Array.from(description.matchAll(MARKER_LINE_REGEX));
  for (const m of matches) {
    const attrText = m[1];
    const attrs = new Map<string, string>();
    for (const attrMatch of attrText.matchAll(/([a-zA-Z]+)="([^"]*)"/g)) {
      attrs.set(attrMatch[1], attrMatch[2]);
    }

    const rawOccurred = attrs.get('occurredAt');
    const rawOpened = attrs.get('openedAt');
    const rawDue = attrs.get('dueAt');

    const parsedOccurred = rawOccurred ? parseStrictIsoTimestamp(rawOccurred) : null;
    const parsedOpened = rawOpened ? parseStrictIsoTimestamp(rawOpened) : null;
    const parsedDue = rawDue ? parseStrictIsoDate(rawDue) : null;

    if (parsedOccurred || parsedOpened) {
      if (parsedOccurred) occurredAtIso = parsedOccurred;
      if (parsedOpened) openedAtIso = parsedOpened;
      if (parsedDue) dueAtDate = parsedDue;
      foundValid = true;
    }
  }

  const stripped = foundValid
    ? description
        .replace(MARKER_LINE_REGEX, '')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : description;

  return {
    cleanDescription: stripped.length > 0 ? stripped : null,
    hasDemoLabel,
    hasValidMarker: foundValid,
    occurredAtIso,
    openedAtIso,
    dueAtDate,
  };
}
