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

export const BM25_BASELINE_VERSION = 'baseline-okapi-bm25-1.0.0';
export const BM25_K1 = 1.5;
export const BM25_B = 0.75;
export const BM25_MATCH_THRESHOLD = 0.22;
export const BM25_STRONG_THRESHOLD = 0.42;
export const BM25_MIN_MATCHED_TERMS = 2;
export const BM25_MAX_RESULTS = 5;

const BM25_STANDARD_ENGLISH_STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'between', 'both', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'down', 'during',
  'each', 'even', 'few', 'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'him', 'his', 'how',
  'if', 'in', 'into', 'is', 'it', 'its', 'itself',
  'just', 'more', 'most', 'my', 'no', 'nor', 'not', 'now',
  'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'out', 'over', 'own',
  'same', 'she', 'should', 'so', 'some', 'such',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'then', 'there', 'these', 'they',
  'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'without', 'would', 'you', 'your',
]);

/**
 * Standard lexical tokenization for Okapi BM25 baseline:
 * - Lowercases text and extracts ASCII alphanumeric terms (>= 2 chars).
 * - Filters standard English stop words without any incident-specific domain stoplist.
 * - Applies a 2x summary weight by repeating summary tokens alongside 1x description tokens.
 */
function tokenizeForBm25(incident: Incident): string[] {
  const tokenizeText = (raw: string | null | undefined): string[] => {
    if (!raw) return [];
    return raw
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((tok) => tok.length >= 2 && !BM25_STANDARD_ENGLISH_STOP_WORDS.has(tok));
  };

  const summaryTokens = tokenizeText(incident.summary);
  const descriptionTokens = tokenizeText(incident.description);
  return [...summaryTokens, ...summaryTokens, ...descriptionTokens];
}

function buildTermFrequencyMap(tokens: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

/**
 * Deterministic Okapi BM25 lexical baseline over Jira summary (2x) and description (1x).
 * Uses Robertson-Sparck Jones positive IDF across the candidate pool and normalizes raw BM25
 * scores against the query self-match ceiling so scores remain in [0, 1]. Does not apply
 * RemedyTrace incident-eligibility rules, component weights, or technical-symptom regexes.
 */
export function findSimilarIncidentsBm25Baseline(
  current: Incident,
  historicalCandidates: readonly Incident[],
): MatchQueryResponse {
  const currentKey = current.key.trim().toUpperCase();
  const queryTokens = tokenizeForBm25(current);

  let excludedSelf = false;
  const candidates: Incident[] = [];
  for (const candidate of historicalCandidates) {
    if (candidate.key.trim().toUpperCase() === currentKey) {
      excludedSelf = true;
      continue;
    }
    candidates.push(candidate);
  }

  if (queryTokens.length === 0 || candidates.length === 0) {
    return {
      currentIncidentKey: current.key,
      algorithmVersion: BM25_BASELINE_VERSION,
      evaluatedCandidateCount: candidates.length,
      excludedSelf,
      hasMatch: false,
      matches: [],
      noMatchReason: 'BM25 baseline found insufficient lexical tokens or candidates.',
    };
  }

  const candidateDocs = candidates.map((candidate) => {
    const tokens = tokenizeForBm25(candidate);
    return {
      candidate,
      tokens,
      tf: buildTermFrequencyMap(tokens),
      length: tokens.length,
    };
  });

  const numDocs = candidateDocs.length;
  const totalDocLength = candidateDocs.reduce((sum, doc) => sum + doc.length, 0);
  const avgdl = totalDocLength > 0 ? totalDocLength / numDocs : 1;

  const docFreq = new Map<string, number>();
  for (const doc of candidateDocs) {
    for (const term of doc.tf.keys()) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const idf = (term: string): number => {
    const df = docFreq.get(term) ?? 0;
    return Math.log(1 + (numDocs - df + 0.5) / (df + 0.5));
  };

  const queryTf = buildTermFrequencyMap(queryTokens);
  const uniqueQueryTerms = Array.from(queryTf.keys());
  const queryLength = queryTokens.length;

  let selfCeiling = 0;
  for (const term of uniqueQueryTerms) {
    const qf = queryTf.get(term) ?? 0;
    const denom = qf + BM25_K1 * (1 - BM25_B + BM25_B * (queryLength / avgdl));
    selfCeiling += idf(term) * ((qf * (BM25_K1 + 1)) / Math.max(1e-9, denom));
  }

  if (selfCeiling <= 0) {
    return {
      currentIncidentKey: current.key,
      algorithmVersion: BM25_BASELINE_VERSION,
      evaluatedCandidateCount: candidates.length,
      excludedSelf,
      hasMatch: false,
      matches: [],
      noMatchReason: 'BM25 query self-ceiling was zero.',
    };
  }

  const matches: SimilarityResult[] = [];

  for (const doc of candidateDocs) {
    if (doc.length === 0) continue;

    let rawScore = 0;
    const matchedTerms: Array<{ term: string; contrib: number }> = [];

    for (const term of uniqueQueryTerms) {
      const tf = doc.tf.get(term) ?? 0;
      if (tf === 0) continue;
      const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (doc.length / avgdl));
      const contrib = idf(term) * ((tf * (BM25_K1 + 1)) / Math.max(1e-9, denom));
      rawScore += contrib;
      matchedTerms.push({ term, contrib });
    }

    if (matchedTerms.length < BM25_MIN_MATCHED_TERMS) {
      continue;
    }

    const score = round4(rawScore / selfCeiling);
    if (score < BM25_MATCH_THRESHOLD) {
      continue;
    }

    matchedTerms.sort((a, b) => b.contrib - a.contrib || a.term.localeCompare(b.term));
    const topTerms = matchedTerms.slice(0, 6).map((m) => m.term);
    const tier = score >= BM25_STRONG_THRESHOLD ? 'Strong' : 'Possible';

    matches.push({
      currentIncidentKey: current.key,
      historicalIncidentKey: doc.candidate.key,
      score,
      tier,
      algorithmVersion: BM25_BASELINE_VERSION,
      evidence: {
        signals: [
          {
            kind: 'summary-similarity',
            label: 'Okapi BM25 lexical similarity',
            detail: `Matched BM25 terms (${matchedTerms.length}): ${topTerms.join(', ')}`,
            rawScore: score,
            weight: 1,
            weightedContribution: score,
            matchedItems: topTerms,
          },
        ],
        contributingFields: ['summary', 'description'],
        missingDataLimitations: [],
      },
      explanation: {
        headline: `${tier} BM25 lexical match with ${doc.candidate.key}.`,
        reasons: [`BM25 top IDF-weighted terms (${matchedTerms.length}): ${topTerms.join(', ')}`],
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

  const limited = matches.slice(0, BM25_MAX_RESULTS);

  return {
    currentIncidentKey: current.key,
    algorithmVersion: BM25_BASELINE_VERSION,
    evaluatedCandidateCount: candidates.length,
    excludedSelf,
    hasMatch: limited.length > 0,
    matches: limited,
    noMatchReason:
      limited.length > 0
        ? null
        : `Okapi BM25 normalized score below threshold (${BM25_MATCH_THRESHOLD}).`,
  };
}
