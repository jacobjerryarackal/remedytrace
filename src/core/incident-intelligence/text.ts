import { GENERIC_INCIDENT_VOCABULARY } from './config';

export const STOP_WORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'did', 'do', 'does', 'done', 'during', 'each', 'for', 'from', 'had',
  'has', 'have', 'having', 'here', 'how', 'if', 'in', 'into', 'is', 'it',
  'its', 'may', 'more', 'most', 'no', 'not', 'of', 'on', 'onto', 'or', 'our',
  'out', 'over', 'per', 'same', 'should', 'since', 'so', 'some', 'such', 'than',
  'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this',
  'those', 'through', 'to', 'too', 'under', 'until', 'up', 'via', 'was', 'were',
  'what', 'when', 'where', 'which', 'while', 'who', 'will', 'with', 'without',
]);

const GENERIC_VOCAB_SET = new Set<string>(GENERIC_INCIDENT_VOCABULARY);

/**
 * Deterministic failure-symptom patterns used to capture concrete engineering mechanisms
 * without conflating unrelated failures that happen to share generic words like "timeout" or "503".
 */
const SYMPTOM_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  {
    id: 'db-connection-pool',
    pattern: /\b(hikari\w*|connection[\s_-]+pool|pool[\s_-]+exhaust\w*|too[\s_-]+many[\s_-]+clients|pg_stat_activity|idle[\s_-]+in[\s_-]+transaction|acquire[\s_-]+timeout|connection[\s_-]+starvation|sqlstate[_-]?08\d+)\b/i,
  },
  {
    id: 'auth-jwks-rotation',
    pattern: /\b(jwks|kid[\s_-]+not[\s_-]+found|unknown[\s_-]+kid|key[\s_-]+rotation|signing[\s_-]+key|jwt[\s_-]+signature|public[\s_-]+key[\s_-]+cache)\b/i,
  },
  {
    id: 'auth-saml-clock-skew',
    pattern: /\b(saml|notbefore|clock[\s_-]+skew|idp[\s_-]+assertion|xml[\s_-]+signature)\b/i,
  },
  {
    id: 'cache-invalidation-eviction',
    pattern: /\b(redis|allkeys-lru|maxmemory|evict\w*|cache[\s_-]+invalidation|stale[\s_-]+cache|facet-index|cache[\s_-]+prefix|keyspace)\b/i,
  },
  {
    id: 'queue-consumer-rebalance',
    pattern: /\b(kafka|rebalance|max\.poll\.interval\.ms|consumer[\s_-]+group|dead[\s_-]+letter|dlq|offset[\s_-]+commit|poison[\s_-]+pill|partition[\s_-]+lag)\b/i,
  },
  {
    id: 'deploy-missing-env-config',
    pattern: /\b(missing[\s_-]+env|env(?:ironment)?[\s_-]+var(?:iable)?|settlement_signing_secret|secret[\s_-]+not[\s_-]+set|config[\s_-]+drift|signature_verification_failed|rollback)\b/i,
  },
  {
    id: 'dns-coredns-conntrack',
    pattern: /\b(nxdomain|coredns|ndots|conntrack|dns[\s_-]+resolution|servfail|lookup[\s_-]+failed)\b/i,
  },
  {
    id: 'tls-certificate-expiry',
    pattern: /\b(err_cert_date_invalid|certificate[\s_-]+expired|x509|tls[\s_-]+handshake|pkix[\s_-]+path)\b/i,
  },
  {
    id: 'rate-limit-circuit-breaker',
    pattern: /\b(rate[\s_-]+limit|too[\s_-]+many[\s_-]+requests|429|circuit[\s_-]+breaker|quota[\s_-]+exceeded|throttl\w*)\b/i,
  },
  {
    id: 'container-oom-memory',
    pattern: /\b(oomkilled|out[\s_-]+of[\s_-]+memory|exit[\s_-]+code[\s_-]+137|heap[\s_-]+exhaust\w*|metaspace)\b/i,
  },
  {
    id: 'k8s-readiness-probe',
    pattern: /\b(readinessprobe|livenessprobe|crashloopbackoff|unhealthy[\s_-]+pod)\b/i,
  },
];

/**
 * Matches compound technical identifiers: hyphen/dot/underscore tokens first so e.g.
 * "HikariPool-1" is preserved whole rather than truncated at CamelCase "HikariPool",
 * followed by UPPER_SNAKE constants, CamelCase class/exception names, and HTTP 4xx/5xx codes.
 */
const COMPOUND_TECH_REGEX =
  /\b[a-zA-Z0-9]+(?:[-_.][a-zA-Z0-9]+)+\b|\b[A-Z][A-Z0-9_]{2,}\b|\b(?:[A-Z][a-z0-9]+){2,}\b|\b(?:4\d\d|5\d\d)\b/g;

export interface ExtractedTextFeatures {
  normalizedText: string;
  lexicalTokens: string[];
  technicalTerms: string[];
  symptoms: string[];
}

export function normalizeText(raw: string | null | undefined): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitCamelCase(token: string): string[] {
  return token
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/\s+/)
    .filter((part) => part.length > 1);
}

/**
 * Preserves technically meaningful identifiers while normalizing punctuation and filtering
 * standard stop words and generic incident vocabulary.
 */
export function extractTextFeatures(
  raw: string | null | undefined,
  extraGenericVocabulary: readonly string[] = [],
): ExtractedTextFeatures {
  const cleaned = normalizeText(raw);
  if (!cleaned) {
    return {
      normalizedText: '',
      lexicalTokens: [],
      technicalTerms: [],
      symptoms: [],
    };
  }

  const genericSet =
    extraGenericVocabulary.length > 0
      ? new Set<string>([...GENERIC_VOCAB_SET, ...extraGenericVocabulary.map((w) => w.toLowerCase())])
      : GENERIC_VOCAB_SET;

  const symptoms = SYMPTOM_PATTERNS.filter(({ pattern }) => pattern.test(cleaned)).map(({ id }) => id);

  const technicalTermSet = new Set<string>();
  const compoundMatches = cleaned.match(COMPOUND_TECH_REGEX) ?? [];
  for (const match of compoundMatches) {
    const normalized = match.toLowerCase();
    // Avoid treating plain prose numbers like "2026" or trivial version fragments as error codes;
    // keep HTTP 4xx/5xx, multi-part identifiers, UpperSnake constants, and CamelCase exceptions.
    if (/^\d+$/.test(normalized) && !/^(4\d\d|5\d\d)$/.test(normalized)) {
      continue;
    }
    if (!STOP_WORDS.has(normalized) && !genericSet.has(normalized) && normalized.length >= 2) {
      technicalTermSet.add(normalized);
    }
    if (/[a-z][A-Z]/.test(match)) {
      for (const part of splitCamelCase(match)) {
        if (!STOP_WORDS.has(part) && !genericSet.has(part) && part.length >= 3) {
          technicalTermSet.add(part);
        }
      }
    }
  }

  const rawWords = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const lexicalTokens: string[] = [];
  for (const word of rawWords) {
    const trimmed = word.replace(/^[._-]+|[._-]+$/g, '');
    if (!trimmed || trimmed.length < 2) {
      continue;
    }
    if (STOP_WORDS.has(trimmed) || genericSet.has(trimmed)) {
      continue;
    }

    lexicalTokens.push(trimmed);

    // Also include sub-parts of kebab/snake/dotted identifiers so e.g. "hikari-pool" matches "hikari" & "pool".
    if (/[-_.]/.test(trimmed)) {
      const subParts = trimmed
        .split(/[-_.]+/)
        .filter((part) => part.length >= 2 && !STOP_WORDS.has(part) && !genericSet.has(part));
      for (const part of subParts) {
        lexicalTokens.push(part);
        if (part.length >= 4 && !/^\d+$/.test(part)) {
          technicalTermSet.add(part);
        }
      }
    } else if (/^(?:4\d\d|5\d\d)$/.test(trimmed) || /\d/.test(trimmed)) {
      technicalTermSet.add(trimmed);
    }
  }

  return {
    normalizedText: cleaned.toLowerCase(),
    lexicalTokens,
    technicalTerms: Array.from(technicalTermSet).sort(),
    symptoms: symptoms.sort(),
  };
}

/**
 * Computes smooth Inverse Document Frequency weights over token lists.
 */
export function computeIdfMap(documents: ReadonlyArray<ReadonlyArray<string>>): Map<string, number> {
  const docCount = documents.length;
  const docFreq = new Map<string, number>();

  for (const doc of documents) {
    const unique = new Set(doc);
    for (const token of unique) {
      docFreq.set(token, (docFreq.get(token) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [token, df] of docFreq.entries()) {
    idf.set(token, Math.log((docCount + 1) / (df + 1)) + 1);
  }
  return idf;
}

/**
 * Computes sublinear TF-IDF cosine similarity in [0, 1]. Returns 0 when either vector is empty.
 */
export function computeTfIdfCosine(
  tokensA: readonly string[],
  tokensB: readonly string[],
  idfMap: ReadonlyMap<string, number>,
): { score: number; sharedTerms: string[] } {
  if (tokensA.length === 0 || tokensB.length === 0) {
    return { score: 0, sharedTerms: [] };
  }

  const buildVector = (tokens: readonly string[]): Map<string, number> => {
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
    const vec = new Map<string, number>();
    for (const [token, count] of tf.entries()) {
      const idf = idfMap.get(token) ?? 1;
      vec.set(token, (1 + Math.log(count)) * idf);
    }
    return vec;
  };

  const vecA = buildVector(tokensA);
  const vecB = buildVector(tokensB);

  let dot = 0;
  let normA = 0;
  let normB = 0;
  const sharedWeighted: Array<{ term: string; contrib: number }> = [];

  for (const [term, wA] of vecA.entries()) {
    normA += wA * wA;
    const wB = vecB.get(term);
    if (wB !== undefined) {
      const contrib = wA * wB;
      dot += contrib;
      sharedWeighted.push({ term, contrib });
    }
  }
  for (const wB of vecB.values()) {
    normB += wB * wB;
  }

  if (normA === 0 || normB === 0 || dot === 0) {
    return { score: 0, sharedTerms: [] };
  }

  const rawCosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  const clamped = Math.max(0, Math.min(1, rawCosine));

  sharedWeighted.sort((a, b) => b.contrib - a.contrib || (a.term < b.term ? -1 : a.term > b.term ? 1 : 0));

  return {
    score: clamped,
    sharedTerms: sharedWeighted.map((item) => item.term),
  };
}

/**
 * Computes IDF-weighted Jaccard overlap in [0, 1] over unique sets of items.
 * Returns 0 when either set is empty (prevents empty-field similarity).
 */
export function computeWeightedSetJaccard(
  itemsA: readonly string[],
  itemsB: readonly string[],
  weightLookup?: (item: string) => number,
): { score: number; matchedItems: string[] } {
  if (itemsA.length === 0 || itemsB.length === 0) {
    return { score: 0, matchedItems: [] };
  }

  const setA = new Set(itemsA);
  const setB = new Set(itemsB);
  const union = new Set([...setA, ...setB]);

  let intersectionWeight = 0;
  let unionWeight = 0;
  const matched: string[] = [];

  for (const item of union) {
    const w = weightLookup ? weightLookup(item) : 1;
    if (w <= 0) {
      continue;
    }
    unionWeight += w;
    if (setA.has(item) && setB.has(item)) {
      intersectionWeight += w;
      matched.push(item);
    }
  }

  if (unionWeight === 0 || matched.length === 0) {
    return { score: 0, matchedItems: [] };
  }

  matched.sort();
  return {
    score: Math.max(0, Math.min(1, intersectionWeight / unionWeight)),
    matchedItems: matched,
  };
}
