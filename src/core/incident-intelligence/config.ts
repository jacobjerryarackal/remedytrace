import type { MatchingConfig } from './types';

export const INCIDENT_ENGINE_VERSION = '2.0.0';

/**
 * Labels that describe incident workflow metadata rather than technical failure mode.
 */
export const GENERIC_INCIDENT_LABELS = [
  'incident',
  'bug',
  'production',
  'prod',
  'staging',
  'sev1',
  'sev2',
  'sev3',
  'p0',
  'p1',
  'p2',
  'high-priority',
  'critical',
  'backend',
  'api',
  'outage',
  'alert',
] as const;

/**
 * Marker labels used purely for demo/fixture isolation that must never count as evidence.
 */
export const IGNORED_INCIDENT_LABELS = ['remedytrace-demo'] as const;

/**
 * Common incident words that occur across unrelated failures and should not dominate matching.
 */
export const GENERIC_INCIDENT_VOCABULARY = [
  'error',
  'errors',
  'issue',
  'issues',
  'problem',
  'problems',
  'failure',
  'failures',
  'failed',
  'fail',
  'failing',
  'incident',
  'incidents',
  'outage',
  'outages',
  'alert',
  'alerts',
  'ticket',
  'tickets',
  'service',
  'services',
  'system',
  'systems',
  'server',
  'servers',
  'request',
  'requests',
  'response',
  'responses',
  'user',
  'users',
  'customer',
  'customers',
  'team',
  'teams',
  'production',
  'prod',
  'impact',
  'impacted',
  'degraded',
  'degradation',
  'status',
  'investigating',
  'resolved',
  'fix',
  'fixed',
  'root',
  'cause',
  'observed',
  'reported',
  'started',
  'occurred',
  'multiple',
  'high',
  'critical',
  'unable',
  'cannot',
  'could',
  'would',
  'getting',
  'seeing',
  'returning',
  'returned',
  'fixture',
  'demo',
] as const;

export const DEFAULT_MATCHING_CONFIG: MatchingConfig = {
  algorithmVersion: INCIDENT_ENGINE_VERSION,
  weights: {
    summarySimilarity: 0.23,
    descriptionSimilarity: 0.21,
    componentOverlap: 0.20,
    technicalTermOverlap: 0.18,
    labelOverlap: 0.08,
    symptomOverlap: 0.10,
    issueLinkBonus: 0.12,
    issueTypeMatchBonus: 0.02,
    issueTypeMismatchPenalty: 0.10,
  },
  thresholds: {
    strong: 0.54,
    possible: 0.36,
    maxResults: 5,
    minSignalsForStrong: 2,
  },
  genericLabels: GENERIC_INCIDENT_LABELS,
  ignoredLabels: IGNORED_INCIDENT_LABELS,
  genericVocabulary: GENERIC_INCIDENT_VOCABULARY,
};
