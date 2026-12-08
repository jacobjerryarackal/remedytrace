import { DEFAULT_MATCHING_CONFIG } from './config';
import {
  computeIdfMap,
  computeTfIdfCosine,
  computeWeightedSetJaccard,
  extractTextFeatures,
  type ExtractedTextFeatures,
} from './text';
import type {
  ContributingField,
  Incident,
  IncidentEvidenceSignal,
  MatchQueryResponse,
  MatchingConfig,
  SimilarityResult,
  SimilarityTier,
} from './types';

const INCIDENT_COMPATIBLE_TYPES = new Set(['incident', 'bug', 'problem']);
const MIN_SIGNAL_SCORE = 0.005;

function round4(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

function normalizeKey(key: string): string {
  return key.trim().toUpperCase();
}

interface ComponentSources {
  nativeComponents: Set<string>;
  svcLabelComponents: Set<string>;
  effective: string[];
}

function extractComponentSources(incident: Incident): ComponentSources {
  const nativeComponents = new Set<string>();
  const svcLabelComponents = new Set<string>();
  const effectiveSet = new Set<string>();

  for (const comp of incident.components) {
    const clean = comp.trim().toLowerCase();
    if (clean) {
      nativeComponents.add(clean);
      effectiveSet.add(clean);
    }
  }
  for (const label of incident.labels) {
    const clean = label.trim().toLowerCase();
    if (clean.startsWith('svc-') && clean.length > 4) {
      const stripped = clean.slice(4);
      svcLabelComponents.add(stripped);
      effectiveSet.add(stripped);
    }
  }

  return {
    nativeComponents,
    svcLabelComponents,
    effective: Array.from(effectiveSet).sort(),
  };
}

function extractEffectiveComponents(incident: Incident): string[] {
  return extractComponentSources(incident).effective;
}

function extractComparableLabels(
  incident: Incident,
  ignoredLabels: ReadonlySet<string>,
): string[] {
  const set = new Set<string>();
  for (const label of incident.labels) {
    const clean = label.trim().toLowerCase();
    if (!clean || clean.startsWith('svc-') || ignoredLabels.has(clean)) {
      continue;
    }
    set.add(clean);
  }
  return Array.from(set).sort();
}

interface IncidentFeatureCache {
  summary: ExtractedTextFeatures;
  description: ExtractedTextFeatures;
  combinedTerms: string[];
  combinedSymptoms: string[];
  componentSources: ComponentSources;
  components: string[];
  labels: string[];
}

function buildFeatureCache(
  incident: Incident,
  config: MatchingConfig,
  ignoredLabels: ReadonlySet<string>,
): IncidentFeatureCache {
  const summary = extractTextFeatures(incident.summary, config.genericVocabulary);
  const description = extractTextFeatures(incident.description, config.genericVocabulary);
  const combinedTerms = Array.from(
    new Set([...summary.technicalTerms, ...description.technicalTerms]),
  ).sort();
  const combinedSymptoms = Array.from(
    new Set([...summary.symptoms, ...description.symptoms]),
  ).sort();
  const componentSources = extractComponentSources(incident);

  return {
    summary,
    description,
    combinedTerms,
    combinedSymptoms,
    componentSources,
    components: componentSources.effective,
    labels: extractComparableLabels(incident, ignoredLabels),
  };
}

function collectMissingDataLimitations(current: Incident, candidate: Incident): string[] {
  const limitations: string[] = [];
  if (!current.description || !current.description.trim()) {
    limitations.push(`Current incident ${current.key} has no description text.`);
  }
  if (!candidate.description || !candidate.description.trim()) {
    limitations.push(`Historical incident ${candidate.key} has no description text.`);
  }
  if (extractEffectiveComponents(current).length === 0) {
    limitations.push(`Current incident ${current.key} has no assigned component or svc-* label.`);
  }
  if (extractEffectiveComponents(candidate).length === 0) {
    limitations.push(`Historical incident ${candidate.key} has no assigned component or svc-* label.`);
  }
  if (current.labels.length === 0 || candidate.labels.length === 0) {
    limitations.push('One or both incidents have no labels.');
  }
  return limitations;
}

function evaluateIssueTypeCompatibility(
  currentType: string | null,
  candidateType: string | null,
  config: MatchingConfig,
): { adjustment: number; note: string | null; compatible: boolean } {
  const a = currentType?.trim().toLowerCase() ?? '';
  const b = candidateType?.trim().toLowerCase() ?? '';

  if (!a || !b) {
    return { adjustment: 0, note: 'Issue type missing on one or both records.', compatible: true };
  }
  if (a === b) {
    return {
      adjustment: config.weights.issueTypeMatchBonus,
      note: `Matching issue type: ${currentType!.trim()}`,
      compatible: true,
    };
  }
  if (INCIDENT_COMPATIBLE_TYPES.has(a) && INCIDENT_COMPATIBLE_TYPES.has(b)) {
    return {
      adjustment: 0,
      note: `Compatible incident issue types (${currentType!.trim()} vs ${candidateType!.trim()})`,
      compatible: true,
    };
  }
  return {
    adjustment: -config.weights.issueTypeMismatchPenalty,
    note: `Different issue types (${currentType!.trim()} vs ${candidateType!.trim()})`,
    compatible: false,
  };
}

function areIncidentsLinked(current: Incident, candidate: Incident): boolean {
  const currentKey = normalizeKey(current.key);
  const candidateKey = normalizeKey(candidate.key);

  const currentLinks = (current.linkedIssueKeys ?? []).map(normalizeKey);
  const candidateLinks = (candidate.linkedIssueKeys ?? []).map(normalizeKey);

  return currentLinks.includes(candidateKey) || candidateLinks.includes(currentKey);
}

function buildHeadline(tier: SimilarityTier, candidateKey: string, signals: IncidentEvidenceSignal[]): string {
  if (tier === 'No strong match' || signals.length === 0) {
    return `No strong similarity match with ${candidateKey}.`;
  }
  const topReasons = signals.slice(0, 2).map((s) => s.label.toLowerCase());
  return `${tier} similarity with ${candidateKey} driven by ${topReasons.join(' and ')}.`;
}

/**
 * Compares a current incident against a single historical candidate and produces
 * a deterministic, fully explained SimilarityResult.
 */
export function compareIncidents(
  current: Incident,
  candidate: Incident,
  corpusIdf: ReadonlyMap<string, number>,
  config: MatchingConfig = DEFAULT_MATCHING_CONFIG,
  cachedCurrent?: IncidentFeatureCache,
  cachedCandidate?: IncidentFeatureCache,
): SimilarityResult {
  const genericLabelSet = new Set(config.genericLabels.map((l) => l.toLowerCase()));
  const ignoredLabelSet = new Set(config.ignoredLabels.map((l) => l.toLowerCase()));

  const cur = cachedCurrent ?? buildFeatureCache(current, config, ignoredLabelSet);
  const cand = cachedCandidate ?? buildFeatureCache(candidate, config, ignoredLabelSet);

  const signals: IncidentEvidenceSignal[] = [];
  const contributingFieldSet = new Set<ContributingField>();
  const limitations = collectMissingDataLimitations(current, candidate);

  // 1. Component / Service overlap (explicitly tracks Jira components vs svc-* label provenance)
  const compOverlap = computeWeightedSetJaccard(cur.components, cand.components);
  const compWeighted = compOverlap.score * config.weights.componentOverlap;
  if (compOverlap.score > MIN_SIGNAL_SCORE) {
    const matchedFromNative = compOverlap.matchedItems.some(
      (item) =>
        cur.componentSources.nativeComponents.has(item) ||
        cand.componentSources.nativeComponents.has(item),
    );
    const matchedFromSvcLabel = compOverlap.matchedItems.some(
      (item) =>
        cur.componentSources.svcLabelComponents.has(item) ||
        cand.componentSources.svcLabelComponents.has(item),
    );

    if (matchedFromNative) {
      contributingFieldSet.add('components');
    }
    if (matchedFromSvcLabel) {
      contributingFieldSet.add('labels');
    }

    let label = 'Same affected component';
    let detail = `Shared service/component: ${compOverlap.matchedItems.join(', ')}`;
    if (!matchedFromNative && matchedFromSvcLabel) {
      label = 'Shared service label (svc-* fallback)';
      detail = `Shared service identifier from Jira labels (${compOverlap.matchedItems.map((c) => `svc-${c}`).join(', ')}); Jira components field is empty`;
    } else if (matchedFromNative && matchedFromSvcLabel) {
      label = 'Shared service identifier (component & svc-* label)';
      detail = `Shared service/component: ${compOverlap.matchedItems.join(', ')} (matched across Jira components and svc-* labels)`;
    }

    signals.push({
      kind: 'component-overlap',
      label,
      detail,
      rawScore: round4(compOverlap.score),
      weight: config.weights.componentOverlap,
      weightedContribution: round4(compWeighted),
      matchedItems: compOverlap.matchedItems,
    });
  }

  // 2. Summary lexical TF-IDF cosine
  const summarySim = computeTfIdfCosine(
    cur.summary.lexicalTokens,
    cand.summary.lexicalTokens,
    corpusIdf,
  );
  const summaryWeighted = summarySim.score * config.weights.summarySimilarity;
  if (summarySim.score > MIN_SIGNAL_SCORE && summarySim.sharedTerms.length > 0) {
    contributingFieldSet.add('summary');
    const topTerms = summarySim.sharedTerms.slice(0, 6);
    signals.push({
      kind: 'summary-similarity',
      label: 'Summary overlap',
      detail: `Shared summary terms: ${topTerms.join(', ')}`,
      rawScore: round4(summarySim.score),
      weight: config.weights.summarySimilarity,
      weightedContribution: round4(summaryWeighted),
      matchedItems: topTerms,
    });
  }

  // 3. Description lexical TF-IDF cosine (strictly 0 if either description is empty)
  const descSim = computeTfIdfCosine(
    cur.description.lexicalTokens,
    cand.description.lexicalTokens,
    corpusIdf,
  );
  const descWeighted = descSim.score * config.weights.descriptionSimilarity;
  if (descSim.score > MIN_SIGNAL_SCORE && descSim.sharedTerms.length > 0) {
    contributingFieldSet.add('description');
    const topTerms = descSim.sharedTerms.slice(0, 6);
    signals.push({
      kind: 'description-similarity',
      label: 'Description overlap',
      detail: `Shared description terms: ${topTerms.join(', ')}`,
      rawScore: round4(descSim.score),
      weight: config.weights.descriptionSimilarity,
      weightedContribution: round4(descWeighted),
      matchedItems: topTerms,
    });
  }

  // 4. Distinctive technical terms overlap (error codes, exception names, system identifiers)
  const techOverlap = computeWeightedSetJaccard(
    cur.combinedTerms,
    cand.combinedTerms,
    (term) => corpusIdf.get(term) ?? 1.5,
  );
  const techWeighted = techOverlap.score * config.weights.technicalTermOverlap;
  if (techOverlap.score > MIN_SIGNAL_SCORE) {
    if (cur.summary.technicalTerms.some((t) => techOverlap.matchedItems.includes(t))) {
      contributingFieldSet.add('summary');
    }
    if (cur.description.technicalTerms.some((t) => techOverlap.matchedItems.includes(t))) {
      contributingFieldSet.add('description');
    }
    const topTech = techOverlap.matchedItems.slice(0, 6);
    signals.push({
      kind: 'technical-term-overlap',
      label: 'Shared distinctive technical terms',
      detail: `Shared technical identifiers: ${topTech.join(', ')}`,
      rawScore: round4(techOverlap.score),
      weight: config.weights.technicalTermOverlap,
      weightedContribution: round4(techWeighted),
      matchedItems: topTech,
    });
  }

  // 5. Symptom mechanism overlap
  const symptomOverlap = computeWeightedSetJaccard(cur.combinedSymptoms, cand.combinedSymptoms);
  const symptomWeighted = symptomOverlap.score * config.weights.symptomOverlap;
  if (symptomOverlap.score > MIN_SIGNAL_SCORE) {
    contributingFieldSet.add('summary');
    if (cur.description.symptoms.length > 0 && cand.description.symptoms.length > 0) {
      contributingFieldSet.add('description');
    }
    signals.push({
      kind: 'symptom-overlap',
      label: 'Shared failure symptoms',
      detail: `Matched failure mechanisms: ${symptomOverlap.matchedItems.join(', ')}`,
      rawScore: round4(symptomOverlap.score),
      weight: config.weights.symptomOverlap,
      weightedContribution: round4(symptomWeighted),
      matchedItems: symptomOverlap.matchedItems,
    });
  }

  // 6. Label overlap (generic incident labels carry zero standalone boost; specific labels weighted 1.0)
  const rawLabelOverlap = computeWeightedSetJaccard(
    cur.labels,
    cand.labels,
    (label) => (genericLabelSet.has(label) ? 0.15 : 1.0),
  );
  const specificMatchedLabels = rawLabelOverlap.matchedItems.filter(
    (label) => !genericLabelSet.has(label),
  );
  const effectiveLabelRawScore =
    specificMatchedLabels.length > 0 ? rawLabelOverlap.score : 0;
  const labelWeighted = effectiveLabelRawScore * config.weights.labelOverlap;
  if (effectiveLabelRawScore > MIN_SIGNAL_SCORE) {
    contributingFieldSet.add('labels');
    signals.push({
      kind: 'label-overlap',
      label: 'Matching incident labels',
      detail: `Shared labels: ${specificMatchedLabels.join(', ')}`,
      rawScore: round4(effectiveLabelRawScore),
      weight: config.weights.labelOverlap,
      weightedContribution: round4(labelWeighted),
      matchedItems: specificMatchedLabels,
    });
  }

  // 7. Existing Jira issue link bonus
  const isLinked = areIncidentsLinked(current, candidate);
  const linkBonus = isLinked ? config.weights.issueLinkBonus : 0;
  if (isLinked) {
    contributingFieldSet.add('linkedIssueKeys');
    signals.push({
      kind: 'issue-link',
      label: 'Linked Jira issue relationship',
      detail: `Explicit link recorded between ${current.key} and ${candidate.key}`,
      rawScore: 1,
      weight: config.weights.issueLinkBonus,
      weightedContribution: round4(linkBonus),
      matchedItems: [candidate.key],
    });
  }

  // 8. Issue type compatibility adjustment
  const typeCheck = evaluateIssueTypeCompatibility(current.issueType, candidate.issueType, config);
  if (typeCheck.note && !typeCheck.compatible) {
    limitations.push(typeCheck.note);
  }
  if (typeCheck.adjustment > 0) {
    contributingFieldSet.add('issueType');
    signals.push({
      kind: 'issue-type-compatibility',
      label: 'Matching issue type',
      detail: typeCheck.note ?? 'Compatible issue types',
      rawScore: 1,
      weight: config.weights.issueTypeMatchBonus,
      weightedContribution: round4(typeCheck.adjustment),
      matchedItems: current.issueType ? [current.issueType] : [],
    });
  }

  // 9. Mechanism divergence guard: when both incidents explicitly exhibit distinct,
  // non-overlapping symptom mechanisms (e.g. Stripe 429 vs HikariPool-1, or SAML vs JWKS),
  // downweight surface similarity unless linked or corroborated by specific labels.
  let symptomDivergencePenalty = 0;
  if (
    cur.combinedSymptoms.length > 0 &&
    cand.combinedSymptoms.length > 0 &&
    symptomOverlap.score === 0 &&
    specificMatchedLabels.length === 0 &&
    !isLinked
  ) {
    symptomDivergencePenalty = 0.12;
    limitations.push(
      `Distinct detected failure mechanisms (${cur.combinedSymptoms.join(', ')} vs ${cand.combinedSymptoms.join(', ')}).`,
    );
  }

  const rawTotal =
    compWeighted +
    summaryWeighted +
    descWeighted +
    techWeighted +
    symptomWeighted +
    labelWeighted +
    linkBonus +
    typeCheck.adjustment -
    symptomDivergencePenalty;

  const score = round4(rawTotal);

  // Order signals deterministically by weightedContribution desc, then kind asc
  signals.sort(
    (a, b) =>
      b.weightedContribution - a.weightedContribution ||
      (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
  );

  // Determine substantive signals (exclude generic-only labels and issue-type bonus)
  const substantiveSignals = signals.filter((s) => {
    if (s.kind === 'issue-type-compatibility') {
      return false;
    }
    if (s.kind === 'label-overlap' && specificMatchedLabels.length === 0) {
      return false;
    }
    return true;
  });

  const hasTextOrSymptomEvidence =
    summarySim.score > MIN_SIGNAL_SCORE ||
    descSim.score > MIN_SIGNAL_SCORE ||
    techOverlap.score > MIN_SIGNAL_SCORE ||
    symptomOverlap.score > MIN_SIGNAL_SCORE ||
    isLinked;

  const nonComponentContentEvidence =
    summaryWeighted + descWeighted + techWeighted + symptomWeighted + linkBonus;

  let tier: SimilarityTier = 'No strong match';
  if (
    score >= config.thresholds.strong &&
    substantiveSignals.length >= config.thresholds.minSignalsForStrong &&
    hasTextOrSymptomEvidence &&
    nonComponentContentEvidence >= 0.12
  ) {
    tier = 'Strong';
  } else if (
    score >= config.thresholds.possible &&
    substantiveSignals.length >= 1 &&
    nonComponentContentEvidence >= 0.08
  ) {
    tier = 'Possible';
  }

  const reasons =
    signals.length > 0
      ? signals.map((s) => `${s.label}: ${s.detail}`)
      : ['No distinctive technical, component, or symptom overlap exceeded minimum signal thresholds.'];

  return {
    currentIncidentKey: current.key,
    historicalIncidentKey: candidate.key,
    score,
    tier,
    algorithmVersion: config.algorithmVersion,
    evidence: {
      signals,
      contributingFields: Array.from(contributingFieldSet).sort(),
      missingDataLimitations: limitations,
    },
    explanation: {
      headline: buildHeadline(tier, candidate.key, signals),
      reasons,
      limitations,
    },
  };
}

function parseTimestampMs(iso: string | null): number {
  if (!iso) {
    return Number.NEGATIVE_INFINITY;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/**
 * Evaluates a current incident against historical candidates, returning ranked qualifying
 * matches with supporting evidence and an explicit no-match reason when evidence is insufficient.
 */
export function findSimilarIncidents(
  current: Incident,
  historicalCandidates: readonly Incident[],
  config: MatchingConfig = DEFAULT_MATCHING_CONFIG,
): MatchQueryResponse {
  const currentKeyNorm = normalizeKey(current.key);
  const ignoredLabelSet = new Set(config.ignoredLabels.map((l) => l.toLowerCase()));

  let excludedSelf = false;
  const filteredCandidates: Incident[] = [];
  for (const candidate of historicalCandidates) {
    if (normalizeKey(candidate.key) === currentKeyNorm) {
      excludedSelf = true;
      continue;
    }
    filteredCandidates.push(candidate);
  }

  if (filteredCandidates.length === 0) {
    return {
      currentIncidentKey: current.key,
      algorithmVersion: config.algorithmVersion,
      evaluatedCandidateCount: 0,
      excludedSelf,
      hasMatch: false,
      matches: [],
      noMatchReason: 'No historical candidate incidents were available to compare.',
    };
  }

  const currentCache = buildFeatureCache(current, config, ignoredLabelSet);
  const candidateCaches = filteredCandidates.map((cand) => ({
    incident: cand,
    cache: buildFeatureCache(cand, config, ignoredLabelSet),
  }));

  // Build corpus IDF over summary + description tokens across current + all candidates
  const allDocs: string[][] = [
    [...currentCache.summary.lexicalTokens, ...currentCache.description.lexicalTokens],
    ...candidateCaches.map(({ cache }) => [
      ...cache.summary.lexicalTokens,
      ...cache.description.lexicalTokens,
    ]),
  ];
  const corpusIdf = computeIdfMap(allDocs);

  const scored: Array<{ result: SimilarityResult; createdMs: number }> = [];
  for (const { incident, cache } of candidateCaches) {
    const result = compareIncidents(current, incident, corpusIdf, config, currentCache, cache);
    if (result.tier !== 'No strong match' && result.evidence.signals.length > 0) {
      scored.push({
        result,
        createdMs: parseTimestampMs(
          incident.metadata?.simulatedOccurredAt ?? incident.created,
        ),
      });
    }
  }

  scored.sort((a, b) => {
    if (b.result.score !== a.result.score) {
      return b.result.score - a.result.score;
    }
    if (b.result.evidence.signals.length !== a.result.evidence.signals.length) {
      return b.result.evidence.signals.length - a.result.evidence.signals.length;
    }
    if (b.createdMs !== a.createdMs) {
      return b.createdMs - a.createdMs;
    }
    const keyA = a.result.historicalIncidentKey;
    const keyB = b.result.historicalIncidentKey;
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  });

  const matches = scored.slice(0, config.thresholds.maxResults).map((entry) => entry.result);

  return {
    currentIncidentKey: current.key,
    algorithmVersion: config.algorithmVersion,
    evaluatedCandidateCount: filteredCandidates.length,
    excludedSelf,
    hasMatch: matches.length > 0,
    matches,
    noMatchReason:
      matches.length > 0
        ? null
        : `No historical incident met the minimum similarity threshold (${config.thresholds.possible}) with corroborating evidence across ${filteredCandidates.length} evaluated candidates.`,
  };
}
