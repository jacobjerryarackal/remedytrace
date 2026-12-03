import type { Incident, MatchQueryResponse, SimilarityResult } from './types';

export const KEYWORD_BASELINE_VERSION = 'baseline-keyword-jaccard-1.0.0';
export const BASELINE_MATCH_THRESHOLD = 0.20;
export const BASELINE_STRONG_THRESHOLD = 0.45;
export const BASELINE_MAX_RESULTS = 5;

const BASELINE_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'have',
  'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were', 'with',
]);

function tokenizeBasic(incident: Incident): Set<string> {
  const combined = `${incident.summary} ${incident.description ?? ''}`.toLowerCase();
  const tokens = combined
    .replace(/[^a-z0-9_-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !BASELINE_STOP_WORDS.has(token));
  return new Set(tokens);
}

function round4(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

/**
 * Deliberately simple keyword-overlap (Jaccard over summary + description) baseline.
 * Does not filter generic incident vocabulary, weight components, or downweight generic labels.
 */
export function findSimilarIncidentsBaseline(
  current: Incident,
  historicalCandidates: readonly Incident[],
): MatchQueryResponse {
  const currentKey = current.key.trim().toUpperCase();
  const currentTokens = tokenizeBasic(current);

  let excludedSelf = false;
  const candidates: Incident[] = [];
  for (const candidate of historicalCandidates) {
    if (candidate.key.trim().toUpperCase() === currentKey) {
      excludedSelf = true;
      continue;
    }
    candidates.push(candidate);
  }

  const matches: SimilarityResult[] = [];

  for (const candidate of candidates) {
    const candidateTokens = tokenizeBasic(candidate);
    if (currentTokens.size === 0 || candidateTokens.size === 0) {
      continue;
    }

    const union = new Set([...currentTokens, ...candidateTokens]);
    const overlap: string[] = [];
    for (const token of currentTokens) {
      if (candidateTokens.has(token)) {
        overlap.push(token);
      }
    }
    overlap.sort();

    const score = union.size > 0 ? round4(overlap.length / union.size) : 0;
    if (score < BASELINE_MATCH_THRESHOLD || overlap.length === 0) {
      continue;
    }

    const tier = score >= BASELINE_STRONG_THRESHOLD ? 'Strong' : 'Possible';
    matches.push({
      currentIncidentKey: current.key,
      historicalIncidentKey: candidate.key,
      score,
      tier,
      algorithmVersion: KEYWORD_BASELINE_VERSION,
      evidence: {
        signals: [
          {
            kind: 'summary-similarity',
            label: 'Keyword Jaccard overlap',
            detail: `Shared keywords: ${overlap.slice(0, 6).join(', ')}`,
            rawScore: score,
            weight: 1,
            weightedContribution: score,
            matchedItems: overlap.slice(0, 6),
          },
        ],
        contributingFields: ['summary', 'description'],
        missingDataLimitations: [],
      },
      explanation: {
        headline: `${tier} baseline keyword overlap with ${candidate.key}.`,
        reasons: [`Shared keywords (${overlap.length}): ${overlap.slice(0, 6).join(', ')}`],
        limitations: [],
      },
    });
  }

  matches.sort(
    (a, b) =>
      b.score - a.score ||
      (a.historicalIncidentKey < b.historicalIncidentKey
        ? -1
        : a.historicalIncidentKey > b.historicalIncidentKey
          ? 1
          : 0),
  );

  const limited = matches.slice(0, BASELINE_MAX_RESULTS);

  return {
    currentIncidentKey: current.key,
    algorithmVersion: KEYWORD_BASELINE_VERSION,
    evaluatedCandidateCount: candidates.length,
    excludedSelf,
    hasMatch: limited.length > 0,
    matches: limited,
    noMatchReason:
      limited.length > 0
        ? null
        : `Baseline keyword overlap below threshold (${BASELINE_MATCH_THRESHOLD}).`,
  };
}
