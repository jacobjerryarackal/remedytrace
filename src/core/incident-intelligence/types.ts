export interface IncidentProject {
  id?: string | null;
  key: string | null;
  name?: string | null;
}

export interface IncidentMetadata {
  source: 'jira' | 'evaluation-fixture';
  isSyntheticFixture: boolean;
  hasDescription: boolean;
  hasComponents: boolean;
  hasLabels: boolean;
  isComplete: boolean;
  missingFields: Array<'description' | 'components' | 'labels' | 'issueType' | 'created' | 'project'>;
  simulatedOccurredAt?: string | null;
}

export interface Incident {
  key: string;
  id?: string;
  summary: string;
  description: string | null;
  issueType: string | null;
  status: string | null;
  labels: string[];
  components: string[];
  created: string | null;
  project?: IncidentProject | null;
  linkedIssueKeys?: string[];
  metadata?: IncidentMetadata;
}

export type SimilarityTier = 'Strong' | 'Possible' | 'No strong match';

export type EvidenceSignalKind =
  | 'component-overlap'
  | 'summary-similarity'
  | 'description-similarity'
  | 'technical-term-overlap'
  | 'symptom-overlap'
  | 'label-overlap'
  | 'issue-link'
  | 'issue-type-compatibility';

export type ContributingField =
  | 'components'
  | 'summary'
  | 'description'
  | 'labels'
  | 'issueType'
  | 'linkedIssueKeys';

export interface IncidentEvidenceSignal {
  kind: EvidenceSignalKind;
  label: string;
  detail: string;
  rawScore: number;
  weight: number;
  weightedContribution: number;
  matchedItems: string[];
}

export interface IncidentEvidence {
  signals: IncidentEvidenceSignal[];
  contributingFields: ContributingField[];
  missingDataLimitations: string[];
}

export interface SimilarityExplanation {
  headline: string;
  reasons: string[];
  limitations: string[];
}

export interface SimilarityResult {
  currentIncidentKey: string;
  historicalIncidentKey: string;
  score: number;
  tier: SimilarityTier;
  algorithmVersion: string;
  evidence: IncidentEvidence;
  explanation: SimilarityExplanation;
}

export interface MatchQueryResponse {
  currentIncidentKey: string;
  algorithmVersion: string;
  evaluatedCandidateCount: number;
  excludedSelf: boolean;
  hasMatch: boolean;
  matches: SimilarityResult[];
  noMatchReason: string | null;
}

export interface MatchingWeights {
  summarySimilarity: number;
  descriptionSimilarity: number;
  componentOverlap: number;
  technicalTermOverlap: number;
  labelOverlap: number;
  symptomOverlap: number;
  issueLinkBonus: number;
  issueTypeMatchBonus: number;
  issueTypeMismatchPenalty: number;
}

export interface MatchingThresholds {
  strong: number;
  possible: number;
  maxResults: number;
  minSignalsForStrong: number;
}

export interface MatchingConfig {
  algorithmVersion: string;
  weights: MatchingWeights;
  thresholds: MatchingThresholds;
  genericLabels: readonly string[];
  ignoredLabels: readonly string[];
  genericVocabulary: readonly string[];
}

export type FixtureRole = 'repeat-earlier' | 'repeat-later' | 'lookalike-decoy' | 'unrelated';

export interface DatasetIncidentFixture {
  incident: Incident;
  fixtureRole: FixtureRole;
  scenarioCategory: string;
  failureMechanism: string;
  fixtureNotice: string;
}

export interface EvaluationRelationship {
  earlierKey: string;
  laterKey: string;
  scenarioCategory: string;
  rationale: string;
}

export interface EvaluationCase {
  caseId: string;
  queryIncidentKey: string;
  candidateIncidentKeys: string[];
  expectedMatchKeys: string[];
  decoyKeys: string[];
  expectedNoMatch: boolean;
  notes: string;
}

export interface EvaluationCaseOutcome {
  caseId: string;
  queryIncidentKey: string;
  expectedMatchKeys: string[];
  expectedNoMatch: boolean;
  returnedKeys: string[];
  returnedTiers: Array<{ key: string; tier: SimilarityTier; score: number }>;
  top1Hit: boolean;
  top2Hit: boolean;
  truePositives: string[];
  falsePositives: string[];
  falseNegatives: string[];
  decoyFalsePositives: string[];
  decoyMarkedStrong: string[];
  noMatchCorrect: boolean | null;
}

export interface RetrievalMetrics {
  precisionAt1: number;
  precisionAt3: number;
  precisionAt5: number;
  recall: number;
  recallAt1: number;
  recallAt2: number;
  recallAt3: number;
  recallAt5: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  top1RetrievalAccuracy: number;
  top2RetrievalAccuracy: number;
  noMatchAccuracy: number | null;
  decoyFalsePositiveCount: number;
  decoyMarkedStrongCount: number;
  positiveCaseCount: number;
  negativeCaseCount: number;
}

export interface EvaluationMetricDefinitions {
  precisionAtK: string;
  recall: string;
  recallAtK: string;
  falsePositiveRate: string;
  falseNegativeRate: string;
  top1AndTop2Accuracy: string;
  noMatchAccuracy: string;
}

export interface EvaluationComparisonDelta {
  precisionAt1Delta: number;
  recallDelta: number;
  falsePositiveRateDelta: number;
  top1AccuracyDelta: number;
  top2AccuracyDelta: number;
  noMatchAccuracyDelta: number | null;
  decoyFalsePositiveDelta: number;
}

export interface EvaluationResult {
  datasetName: string;
  fixtureCount: number;
  trueRepeatPairCount: number;
  decoyCount: number;
  algorithmVersion: string;
  baselineVersion: string;
  bm25BaselineVersion?: string;
  metricDefinitions: EvaluationMetricDefinitions;
  engineMetrics: RetrievalMetrics;
  baselineMetrics: RetrievalMetrics;
  bm25BaselineMetrics?: RetrievalMetrics;
  comparison: EvaluationComparisonDelta;
  bm25Comparison?: EvaluationComparisonDelta;
  caseOutcomes: EvaluationCaseOutcome[];
  baselineCaseOutcomes: EvaluationCaseOutcome[];
  bm25BaselineCaseOutcomes?: EvaluationCaseOutcome[];
}

export type AdversarialCategory =
  | 'semantic-paraphrase'
  | 'vocabulary-variation'
  | 'missing-metadata'
  | 'cross-service-false-friend'
  | 'same-service-unrelated'
  | 'sparse-description'
  | 'non-incident'
  | 'novel-incident';

export interface AdversarialHoldoutCase extends EvaluationCase {
  category: AdversarialCategory;
  inclusionRationale: string;
}

export interface AdversarialCategoryMetrics {
  category: AdversarialCategory;
  totalCases: number;
  positiveCases: number;
  negativeCases: number;
  remedyTracePrecisionAt1: number | null;
  remedyTraceRecall: number | null;
  remedyTraceNoMatchAccuracy: number | null;
  bm25PrecisionAt1: number | null;
  bm25Recall: number | null;
  bm25NoMatchAccuracy: number | null;
  jaccardPrecisionAt1: number | null;
  jaccardRecall: number | null;
  jaccardNoMatchAccuracy: number | null;
}

export interface AdversarialCaseComparison {
  caseId: string;
  category: AdversarialCategory;
  queryIncidentKey: string;
  expectedMatchKeys: string[];
  expectedNoMatch: boolean;
  inclusionRationale: string;
  remedyTraceReturned: Array<{ key: string; tier: SimilarityTier; score: number }>;
  remedyTracePassed: boolean;
  bm25Returned: Array<{ key: string; tier: SimilarityTier; score: number }>;
  bm25Passed: boolean;
  jaccardReturned: Array<{ key: string; tier: SimilarityTier; score: number }>;
  jaccardPassed: boolean;
  baselineOutperformedRemedyTrace: boolean;
}

export interface AdversarialEligibilitySplit {
  eligibleIncidentNegativeCount: number;
  nonIncidentNegativeCount: number;
  remedyTraceEligibleNoMatchAccuracy: number | null;
  bm25EligibleNoMatchAccuracy: number | null;
  jaccardEligibleNoMatchAccuracy: number | null;
  remedyTraceNonIncidentRejectionAccuracy: number | null;
  bm25NonIncidentRejectionAccuracy: number | null;
  jaccardNonIncidentRejectionAccuracy: number | null;
}

export interface AdversarialHoldoutEvaluationResult {
  datasetName: string;
  fixtureCount: number;
  historicalPoolCount: number;
  caseCount: number;
  positiveCaseCount: number;
  negativeCaseCount: number;
  trueRepeatPairCount: number;
  decoyCount: number;
  algorithmVersion: string;
  bm25BaselineVersion: string;
  jaccardBaselineVersion: string;
  limitationsNotice: string;
  metricDefinitions: EvaluationMetricDefinitions;
  remedyTraceMetrics: RetrievalMetrics;
  bm25Metrics: RetrievalMetrics;
  jaccardMetrics: RetrievalMetrics;
  eligibilitySplit: AdversarialEligibilitySplit;
  remedyTraceVsBm25: EvaluationComparisonDelta;
  remedyTraceVsJaccard: EvaluationComparisonDelta;
  categoryBreakdown: AdversarialCategoryMetrics[];
  caseComparisons: AdversarialCaseComparison[];
  errorExamples: AdversarialCaseComparison[];
  baselineOutperformedExamples: AdversarialCaseComparison[];
}
