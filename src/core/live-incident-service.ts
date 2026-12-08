import {
  REMEDYTRACE_ESCALATION_PROPERTY_KEY,
  validateEscalationCandidateForIncident,
  type DiscoveredEscalationIssue,
} from './escalation-signature';
import {
  CORRECTIVE_ACTION_FETCH_FIELDS,
  extractExplicitIssueRelationships,
  resolveLinkedCorrectiveActions,
  type DiscoveredCorrectiveAction,
} from './corrective-actions';
export type { DiscoveredEscalationIssue };
import {
  buildBoundedIncidentSearchJql,
  classifyIncidentEligibility,
  DEFAULT_ELIGIBILITY_CONFIG,
  resolveAvailableIncidentTypeNames,
  type IncidentEligibilityConfig,
  type IncidentEligibilityResult,
} from './incident-eligibility';
import { detectSampleIssueSignals } from './sample-chronology';
import {
  DEFAULT_MATCHING_CONFIG,
  findSimilarIncidents,
  mapJiraIssueToIncident,
  type Incident,
  type IncidentEvidence,
  type MatchingConfig,
  type SimilarityExplanation,
} from './incident-intelligence';
import type { JiraIssueTypeInfo } from './jira-discovery';

export const LIVE_HISTORY_MAX_RESULTS = 25;
export const LIVE_HISTORY_MAX_PAGES = 4;
export const LIVE_HISTORY_MAX_TOTAL = LIVE_HISTORY_MAX_RESULTS * LIVE_HISTORY_MAX_PAGES;

export interface RawJiraIssue {
  id?: string;
  key: string;
  fields?: Record<string, unknown>;
}

export interface JiraCandidateSearchResult {
  issues: RawJiraIssue[];
  pagesFetched: number;
  limitReached: boolean;
  jql: string;
}

export interface JiraReadDataSource {
  getIssue(issueKey: string): Promise<RawJiraIssue>;
  getIssueTypes(): Promise<JiraIssueTypeInfo[]>;
  searchIssues(options: {
    jql: string;
    fields: readonly string[];
    maxResults: number;
    maxPages: number;
  }): Promise<JiraCandidateSearchResult>;
  fetchIssuesByKeys(
    keys: readonly string[],
    fields: readonly string[],
  ): Promise<ReadonlyMap<string, RawJiraIssue>>;
}

export interface LiveCorrectiveActionView extends DiscoveredCorrectiveAction {
  issueUrl: string;
  ageDays?: number | null;
}

export interface LiveMatchedHistoricalIncident {
  historicalIssueKey: string;
  historicalIssueUrl: string;
  summary: string;
  status: string | null;
  created: string | null;
  simulatedOccurredAt?: string | null;
  isSampleDemo?: boolean;
  score: number;
  tier: 'Strong' | 'Possible';
  evidence: IncidentEvidence;
  explanation: SimilarityExplanation;
  correctiveActions: LiveCorrectiveActionView[];
  correctiveActionsMessage: string;
  inaccessibleLinkedKeys: string[];
}

export type ExistingEscalationStatus = 'found' | 'none-found' | 'lookup-failed';

export interface LiveIssueAnalysis {
  assessment: {
    issueKey: string;
    issueUrl: string;
    summary: string;
    issueType: string | null;
    status: string | null;
    created?: string | null;
    simulatedOccurredAt?: string | null;
    projectKey?: string | null;
    isSampleDemoIssue?: boolean;
    eligibility: IncidentEligibilityResult;
    analysisStatus: 'matched' | 'no-match' | 'no-historical-incidents' | 'not-eligible';
    algorithmVersion: string;
    searchWindowLabel: string;
    evaluatedCandidateCount: number;
    candidateLimitReached: boolean;
    nonCausationNote: string;
  };
  matches: LiveMatchedHistoricalIncident[];
  noMatchExplanation: string | null;
  limitations: string[];
  existingEscalation?: DiscoveredEscalationIssue | null;
  existingEscalations?: DiscoveredEscalationIssue[];
  existingEscalationStatus?: ExistingEscalationStatus;
  existingEscalationLookupError?: string | null;
}

export interface GlobalIncidentMatchRow {
  incidentKey: string;
  incidentUrl: string;
  incidentSummary: string;
  matchedHistoricalKey: string;
  matchedHistoricalUrl: string;
  tier: 'Strong' | 'Possible';
  score: number;
  openActionCount: number;
  actions: LiveCorrectiveActionView[];
}

export interface GlobalIncidentOverview {
  windowLabel: string;
  retrievalLimit: number;
  algorithmVersion: string;
  eligibleIncidentCount: number;
  limitReached: boolean;
  incidentsWithMatchesCount: number;
  openLinkedCorrectiveActionsCount: number;
  recentMatches: GlobalIncidentMatchRow[];
  emptyStateReason: string | null;
  dataScopeNote: string;
}

function getEligibilityInput(incident: Incident) {
  return {
    key: incident.key,
    issueType: incident.issueType,
    labels: incident.labels,
    projectKey: incident.project?.key ?? null,
  };
}

export function getEffectiveChronologyIso(incident: Incident): string | null {
  return incident.metadata?.simulatedOccurredAt ?? incident.created ?? null;
}

export function isCandidateChronologicallyBefore(candidate: Incident, current: Incident): boolean {
  if (candidate.key.trim().toUpperCase() === current.key.trim().toUpperCase()) {
    return false;
  }
  const curIso = getEffectiveChronologyIso(current);
  const candIso = getEffectiveChronologyIso(candidate);
  const curMs = curIso ? Date.parse(curIso) : Number.NaN;
  const candMs = candIso ? Date.parse(candIso) : Number.NaN;
  if (Number.isNaN(curMs) || Number.isNaN(candMs)) {
    return true;
  }
  if (candMs !== curMs) {
    return candMs < curMs;
  }
  return candidate.key.localeCompare(current.key, undefined, { numeric: true }) < 0;
}

function computeActionAgeDays(action: DiscoveredCorrectiveAction, nowIso?: string): number | null {
  const effectiveOpened = action.simulatedOpenedAt ?? action.created;
  if (!effectiveOpened) return null;
  const openedMs = Date.parse(effectiveOpened);
  const refMs = nowIso ? Date.parse(nowIso) : Date.now();
  if (Number.isNaN(openedMs) || Number.isNaN(refMs)) return null;
  return Math.max(0, Math.floor((refMs - openedMs) / 86_400_000));
}

function buildBrowseUrl(issueKey: string): string {
  return `/browse/${encodeURIComponent(issueKey)}`;
}

const ESCALATION_DISCOVERY_FIELDS = CORRECTIVE_ACTION_FETCH_FIELDS;

async function resolveActionsForHistoricalMatches(options: {
  matchedRawByKey: ReadonlyMap<string, RawJiraIssue>;
  matchedKeys: readonly string[];
  dataSource: JiraReadDataSource;
  eligibilityConfig: IncidentEligibilityConfig;
  nowIso?: string;
  fetchedLinkedOut?: Map<string, RawJiraIssue>;
}): Promise<
  Map<
    string,
    {
      actions: LiveCorrectiveActionView[];
      emptyMessage: string | null;
      inaccessibleLinkedKeys: string[];
    }
  >
> {
  const relsByHistoricalKey = new Map<string, ReturnType<typeof extractExplicitIssueRelationships>>();
  const linkedKeysToFetch = new Set<string>();

  for (const histKey of options.matchedKeys) {
    const rawHist = options.matchedRawByKey.get(histKey);
    const rels = rawHist ? extractExplicitIssueRelationships(rawHist) : [];
    relsByHistoricalKey.set(histKey, rels);
    for (const rel of rels) {
      if (rel.key.toUpperCase() !== histKey.toUpperCase()) {
        linkedKeysToFetch.add(rel.key);
      }
    }
  }

  const fetchedLinked =
    linkedKeysToFetch.size > 0
      ? await options.dataSource.fetchIssuesByKeys(
          Array.from(linkedKeysToFetch),
          CORRECTIVE_ACTION_FETCH_FIELDS,
        )
      : new Map<string, RawJiraIssue>();

  if (options.fetchedLinkedOut) {
    for (const [key, val] of fetchedLinked.entries()) {
      options.fetchedLinkedOut.set(key.toUpperCase(), val);
    }
  }

  const result = new Map<
    string,
    {
      actions: LiveCorrectiveActionView[];
      emptyMessage: string | null;
      inaccessibleLinkedKeys: string[];
    }
  >();

  for (const histKey of options.matchedKeys) {
    const rels = relsByHistoricalKey.get(histKey) ?? [];
    const resolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: histKey,
      relationships: rels,
      issuesByKey: fetchedLinked,
      nowIso: options.nowIso,
      eligibilityConfig: options.eligibilityConfig,
    });

    result.set(histKey, {
      actions: resolved.actions.map((action) => ({
        ...action,
        issueUrl: buildBrowseUrl(action.issueKey),
        ageDays: computeActionAgeDays(action, options.nowIso),
      })),
      emptyMessage: resolved.emptyMessage,
      inaccessibleLinkedKeys: resolved.inaccessibleLinkedKeys,
    });
  }

  return result;
}

async function discoverExistingEscalationsForAnalysis(options: {
  rawCurrent: RawJiraIssue;
  currentIncident: Incident;
  matches: readonly LiveMatchedHistoricalIncident[];
  rawByKey: ReadonlyMap<string, RawJiraIssue>;
  fetchedLinkedByKey: ReadonlyMap<string, RawJiraIssue>;
  dataSource: JiraReadDataSource;
  eligibilityConfig: IncidentEligibilityConfig;
  limitations: string[];
}): Promise<{
  existingEscalations: DiscoveredEscalationIssue[];
  status: ExistingEscalationStatus;
  lookupError: string | null;
}> {
  const currentKey = options.currentIncident.key.trim().toUpperCase();
  const currentProjectKey = options.currentIncident.project?.key?.trim().toUpperCase() || null;
  const matchedHistoricalKeys = new Set(
    options.matches.map((m) => m.historicalIssueKey.trim().toUpperCase()),
  );
  if (matchedHistoricalKeys.size === 0 || !currentProjectKey) {
    return { existingEscalations: [], status: 'none-found', lookupError: null };
  }

  const knownCorrectiveActionKeys = new Set(
    options.matches.flatMap((m) =>
      m.correctiveActions.map((a) => a.issueKey.trim().toUpperCase()),
    ),
  );

  const discovered: DiscoveredEscalationIssue[] = [];
  const seenKeys = new Set<string>();
  const lookupErrors: string[] = [];

  const addIfValid = (
    rawCandidate: unknown,
    basis: DiscoveredEscalationIssue['discoveryBasis'],
    requireRelationshipOrLabel: boolean,
  ) => {
    const validated = validateEscalationCandidateForIncident({
      rawIssue: rawCandidate,
      currentIncidentKey: currentKey,
      currentProjectKey,
      matchedHistoricalKeys,
      knownCorrectiveActionKeys,
      discoveryBasis: basis,
      requireRelationshipOrLabel,
      eligibilityConfig: options.eligibilityConfig,
    });
    if (validated && !seenKeys.has(validated.issueKey)) {
      seenKeys.add(validated.issueKey);
      discovered.push(validated);
    }
  };

  // 1. Prefer inspecting Jira issue links already returned on the current incident
  const currentLinks = extractExplicitIssueRelationships(options.rawCurrent);
  const linkCandidateKeys = Array.from(
    new Set(
      currentLinks
        .map((rel) => rel.key.trim().toUpperCase())
        .filter((k) => k !== currentKey && !matchedHistoricalKeys.has(k)),
    ),
  );

  const missingLinkKeys: string[] = [];
  const reusedCandidates: RawJiraIssue[] = [];
  for (const key of linkCandidateKeys) {
    const known =
      options.fetchedLinkedByKey.get(key) ?? options.rawByKey.get(key) ?? null;
    if (known) {
      reusedCandidates.push(known);
    } else {
      missingLinkKeys.push(key);
    }
  }

  let fetchedCurrentLinks: ReadonlyMap<string, RawJiraIssue> = new Map<string, RawJiraIssue>();
  if (missingLinkKeys.length > 0) {
    try {
      fetchedCurrentLinks = await options.dataSource.fetchIssuesByKeys(
        missingLinkKeys,
        ESCALATION_DISCOVERY_FIELDS,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected Jira issue lookup failure.';
      lookupErrors.push(`Linked escalation lookup failed: ${msg}`);
      options.limitations.push(
        `Linked existing-escalation lookup for ${currentKey} did not complete: ${msg}`,
      );
    }
  }

  for (const rawCand of reusedCandidates) {
    addIfValid(rawCand, 'issue-link', false);
  }
  for (const rawCand of fetchedCurrentLinks.values()) {
    addIfValid(rawCand, 'issue-link', false);
  }

  // 2. Check Jira issue property pointer on rawCurrent (strongly consistent across tabs)
  const rawProps = (options.rawCurrent as { properties?: Record<string, unknown> }).properties;
  const propValue = rawProps?.[REMEDYTRACE_ESCALATION_PROPERTY_KEY] as
    | { escalationIssueKey?: unknown }
    | undefined;
  const propKey =
    typeof propValue?.escalationIssueKey === 'string'
      ? propValue.escalationIssueKey.trim().toUpperCase()
      : '';
  if (propKey && !seenKeys.has(propKey)) {
    const cached =
      options.fetchedLinkedByKey.get(propKey) ??
      fetchedCurrentLinks.get(propKey) ??
      options.rawByKey.get(propKey);
    if (cached) {
      addIfValid(cached, 'issue-property', true);
    } else {
      try {
        const fetchedProp = await options.dataSource.fetchIssuesByKeys(
          [propKey],
          ESCALATION_DISCOVERY_FIELDS,
        );
        const target = fetchedProp.get(propKey) ?? Array.from(fetchedProp.values())[0];
        if (target) {
          addIfValid(target, 'issue-property', true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected Jira property lookup failure.';
        lookupErrors.push(`Property-referenced escalation lookup failed: ${msg}`);
      }
    }
  }

  // 3. Fallback: bounded, permission-aware JQL lookup if no verified escalation was found via links/property
  if (discovered.length === 0) {
    const safeProject = currentProjectKey.replace(/"/g, '\\"');
    const escalationJql = `project = "${safeProject}" AND created >= -365d AND (labels = "remedytrace-escalation" OR summary ~ "Escalation") ORDER BY created DESC`;
    try {
      const searchResult = await options.dataSource.searchIssues({
        jql: escalationJql,
        fields: ESCALATION_DISCOVERY_FIELDS,
        maxResults: LIVE_HISTORY_MAX_RESULTS,
        maxPages: 1,
      });
      for (const item of searchResult.issues) {
        addIfValid(item, 'jql-fallback', true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected Jira search failure.';
      lookupErrors.push(`Fallback existing-escalation search failed: ${msg}`);
      options.limitations.push(
        `Fallback existing-escalation lookup for ${currentKey} did not complete: ${msg}`,
      );
    }
  }

  if (discovered.length > 0) {
    return {
      existingEscalations: discovered,
      status: 'found',
      lookupError: null,
    };
  }
  if (lookupErrors.length > 0) {
    return {
      existingEscalations: [],
      status: 'lookup-failed',
      lookupError: lookupErrors.join(' | '),
    };
  }
  return {
    existingEscalations: [],
    status: 'none-found',
    lookupError: null,
  };
}

export const LIVE_CANDIDATE_FIELDS = [
  'summary',
  'description',
  'status',
  'labels',
  'components',
  'issuetype',
  'created',
  'project',
  'issuelinks',
  'subtasks',
] as const;

export async function analyzeLiveJiraIssue(options: {
  issueKey: string;
  dataSource: JiraReadDataSource;
  eligibilityConfig?: IncidentEligibilityConfig;
  matchingConfig?: MatchingConfig;
  nowIso?: string;
}): Promise<LiveIssueAnalysis> {
  const eligibilityConfig = options.eligibilityConfig ?? DEFAULT_ELIGIBILITY_CONFIG;
  const matchingConfig = options.matchingConfig ?? DEFAULT_MATCHING_CONFIG;
  const windowLabel = `Last ${eligibilityConfig.lookbackDays} days`;

  const rawCurrent = await options.dataSource.getIssue(options.issueKey);
  const currentIncident = mapJiraIssueToIncident(rawCurrent);
  const eligibility = classifyIncidentEligibility(
    getEligibilityInput(currentIncident),
    eligibilityConfig,
  );

  const nonCausationNote =
    'Deterministic similarity score reflects shared text and metadata evidence, not probability or proof of causation.';

  if (!eligibility.eligible) {
    return {
      assessment: {
        issueKey: currentIncident.key,
        issueUrl: buildBrowseUrl(currentIncident.key),
        summary: currentIncident.summary,
        issueType: currentIncident.issueType,
        status: currentIncident.status,
        created: currentIncident.created,
        simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        projectKey: currentIncident.project?.key ?? null,
        isSampleDemoIssue: detectSampleIssueSignals({
          labels: currentIncident.labels,
          summary: currentIncident.summary,
          simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        }).isSampleDemo,
        eligibility,
        analysisStatus: 'not-eligible',
        algorithmVersion: matchingConfig.algorithmVersion,
        searchWindowLabel: windowLabel,
        evaluatedCandidateCount: 0,
        candidateLimitReached: false,
        nonCausationNote,
      },
      matches: [],
      noMatchExplanation: eligibility.reason,
      limitations: [...eligibility.warnings],
      existingEscalation: null,
      existingEscalations: [],
      existingEscalationStatus: 'none-found',
      existingEscalationLookupError: null,
    };
  }

  const siteTypes = await options.dataSource.getIssueTypes();
  const availableIncidentTypeNames = resolveAvailableIncidentTypeNames(siteTypes, eligibilityConfig);
  const searchJql = buildBoundedIncidentSearchJql({
    availableIncidentTypeNames,
    config: eligibilityConfig,
  });

  const searchResult = await options.dataSource.searchIssues({
    jql: searchJql,
    fields: LIVE_CANDIDATE_FIELDS,
    maxResults: LIVE_HISTORY_MAX_RESULTS,
    maxPages: LIVE_HISTORY_MAX_PAGES,
  });

  const historicalIncidents: Incident[] = [];
  const rawByKey = new Map<string, RawJiraIssue>();
  const currentKeyNorm = currentIncident.key.trim().toUpperCase();

  for (const rawCandidate of searchResult.issues) {
    const candidateIncident = mapJiraIssueToIncident(rawCandidate);
    if (candidateIncident.key.trim().toUpperCase() === currentKeyNorm) {
      continue;
    }
    const candidateEligibility = classifyIncidentEligibility(
      getEligibilityInput(candidateIncident),
      eligibilityConfig,
    );
    if (!candidateEligibility.eligible) {
      continue;
    }
    if (!isCandidateChronologicallyBefore(candidateIncident, currentIncident)) {
      continue;
    }
    historicalIncidents.push(candidateIncident);
    rawByKey.set(candidateIncident.key, rawCandidate);
  }

  const limitations: string[] = [];
  if (searchResult.limitReached) {
    limitations.push(
      `Historical scan reached the bounded limit of ${LIVE_HISTORY_MAX_TOTAL} issues in the ${windowLabel.toLowerCase()} window; older incidents may exist outside this sample.`,
    );
  }
  if (currentIncident.metadata && !currentIncident.metadata.isComplete) {
    const svcLabels = currentIncident.labels.filter(
      (label) => label.trim().toLowerCase().startsWith('svc-') && label.trim().length > 4,
    );
    const missingDescriptors = currentIncident.metadata.missingFields.map((field) => {
      if (field === 'components' && svcLabels.length > 0) {
        return `components (Jira components field is empty; using svc-* label fallback from fields.labels: ${svcLabels.join(', ')})`;
      }
      return field;
    });
    limitations.push(
      `Current issue ${currentIncident.key} is missing: ${missingDescriptors.join(', ')}.`,
    );
  }

  if (historicalIncidents.length === 0) {
    return {
      assessment: {
        issueKey: currentIncident.key,
        issueUrl: buildBrowseUrl(currentIncident.key),
        summary: currentIncident.summary,
        issueType: currentIncident.issueType,
        status: currentIncident.status,
        created: currentIncident.created,
        simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        projectKey: currentIncident.project?.key ?? null,
        isSampleDemoIssue: detectSampleIssueSignals({
          labels: currentIncident.labels,
          summary: currentIncident.summary,
          simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        }).isSampleDemo,
        eligibility,
        analysisStatus: 'no-historical-incidents',
        algorithmVersion: matchingConfig.algorithmVersion,
        searchWindowLabel: windowLabel,
        evaluatedCandidateCount: 0,
        candidateLimitReached: searchResult.limitReached,
        nonCausationNote,
      },
      matches: [],
      noMatchExplanation: `No earlier eligible historical incidents were found before ${currentIncident.key} in Jira within the ${windowLabel.toLowerCase()} window.`,
      limitations,
      existingEscalation: null,
      existingEscalations: [],
      existingEscalationStatus: 'none-found',
      existingEscalationLookupError: null,
    };
  }

  const incidentByKey = new Map<string, Incident>(
    historicalIncidents.map((inc) => [inc.key, inc]),
  );
  const matchResponse = findSimilarIncidents(
    currentIncident,
    historicalIncidents,
    matchingConfig,
  );

  if (!matchResponse.hasMatch || matchResponse.matches.length === 0) {
    return {
      assessment: {
        issueKey: currentIncident.key,
        issueUrl: buildBrowseUrl(currentIncident.key),
        summary: currentIncident.summary,
        issueType: currentIncident.issueType,
        status: currentIncident.status,
        created: currentIncident.created,
        simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        projectKey: currentIncident.project?.key ?? null,
        isSampleDemoIssue: detectSampleIssueSignals({
          labels: currentIncident.labels,
          summary: currentIncident.summary,
          simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        }).isSampleDemo,
        eligibility,
        analysisStatus: 'no-match',
        algorithmVersion: matchingConfig.algorithmVersion,
        searchWindowLabel: windowLabel,
        evaluatedCandidateCount: matchResponse.evaluatedCandidateCount,
        candidateLimitReached: searchResult.limitReached,
        nonCausationNote,
      },
      matches: [],
      noMatchExplanation:
        matchResponse.noMatchReason ??
        `Compared against ${matchResponse.evaluatedCandidateCount} historical incidents without reaching similarity thresholds.`,
      limitations,
      existingEscalation: null,
      existingEscalations: [],
      existingEscalationStatus: 'none-found',
      existingEscalationLookupError: null,
    };
  }

  const qualifyingMatches = matchResponse.matches.filter(
    (m): m is typeof m & { tier: 'Strong' | 'Possible' } =>
      m.tier === 'Strong' || m.tier === 'Possible',
  );

  const fetchedLinkedByKey = new Map<string, RawJiraIssue>();
  const resolvedActionsMap = await resolveActionsForHistoricalMatches({
    matchedRawByKey: rawByKey,
    matchedKeys: qualifyingMatches.map((m) => m.historicalIncidentKey),
    dataSource: options.dataSource,
    eligibilityConfig,
    nowIso: options.nowIso,
    fetchedLinkedOut: fetchedLinkedByKey,
  });

  const matches: LiveMatchedHistoricalIncident[] = qualifyingMatches.map((m) => {
    const histIncident = incidentByKey.get(m.historicalIncidentKey);
    const actionBundle = resolvedActionsMap.get(m.historicalIncidentKey) ?? {
      actions: [],
      emptyMessage: 'No linked corrective action found.',
      inaccessibleLinkedKeys: [],
    };
    const histIsSample = histIncident
      ? detectSampleIssueSignals({
          labels: histIncident.labels,
          summary: histIncident.summary,
          simulatedOccurredAt: histIncident.metadata?.simulatedOccurredAt ?? null,
        }).isSampleDemo ||
        actionBundle.actions.some((a) => Boolean(a.isSimulatedChronology || a.isDueDateSimulated))
      : actionBundle.actions.some((a) => Boolean(a.isSimulatedChronology || a.isDueDateSimulated));
    return {
      historicalIssueKey: m.historicalIncidentKey,
      historicalIssueUrl: buildBrowseUrl(m.historicalIncidentKey),
      summary: histIncident?.summary ?? m.historicalIncidentKey,
      status: histIncident?.status ?? null,
      created: histIncident?.created ?? null,
      simulatedOccurredAt: histIncident?.metadata?.simulatedOccurredAt ?? null,
      isSampleDemo: histIsSample,
      score: m.score,
      tier: m.tier,
      evidence: m.evidence,
      explanation: m.explanation,
      correctiveActions: actionBundle.actions,
      correctiveActionsMessage:
        actionBundle.emptyMessage ??
        `${actionBundle.actions.length} linked corrective action${actionBundle.actions.length === 1 ? '' : 's'} found.`,
      inaccessibleLinkedKeys: actionBundle.inaccessibleLinkedKeys,
    };
  });

  const escalationDiscovery = await discoverExistingEscalationsForAnalysis({
    rawCurrent,
    currentIncident,
    matches,
    rawByKey,
    fetchedLinkedByKey,
    dataSource: options.dataSource,
    eligibilityConfig,
    limitations,
  });

  return {
    assessment: {
      issueKey: currentIncident.key,
      issueUrl: buildBrowseUrl(currentIncident.key),
      summary: currentIncident.summary,
      issueType: currentIncident.issueType,
      status: currentIncident.status,
      created: currentIncident.created,
      simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
      projectKey: currentIncident.project?.key ?? null,
      isSampleDemoIssue:
        detectSampleIssueSignals({
          labels: currentIncident.labels,
          summary: currentIncident.summary,
          simulatedOccurredAt: currentIncident.metadata?.simulatedOccurredAt ?? null,
        }).isSampleDemo || matches.some((m) => Boolean(m.isSampleDemo)),
      eligibility,
      analysisStatus: 'matched',
      algorithmVersion: matchingConfig.algorithmVersion,
      searchWindowLabel: windowLabel,
      evaluatedCandidateCount: matchResponse.evaluatedCandidateCount,
      candidateLimitReached: searchResult.limitReached,
      nonCausationNote,
    },
    matches,
    noMatchExplanation: null,
    limitations,
    existingEscalation: escalationDiscovery.existingEscalations[0] ?? null,
    existingEscalations: escalationDiscovery.existingEscalations,
    existingEscalationStatus: escalationDiscovery.status,
    existingEscalationLookupError: escalationDiscovery.lookupError,
  };
}

export async function buildGlobalIncidentOverview(options: {
  dataSource: JiraReadDataSource;
  eligibilityConfig?: IncidentEligibilityConfig;
  matchingConfig?: MatchingConfig;
  nowIso?: string;
}): Promise<GlobalIncidentOverview> {
  const eligibilityConfig = options.eligibilityConfig ?? DEFAULT_ELIGIBILITY_CONFIG;
  const matchingConfig = options.matchingConfig ?? DEFAULT_MATCHING_CONFIG;
  const windowLabel = `Last ${eligibilityConfig.lookbackDays} days`;

  const siteTypes = await options.dataSource.getIssueTypes();
  const availableIncidentTypeNames = resolveAvailableIncidentTypeNames(siteTypes, eligibilityConfig);
  const searchJql = buildBoundedIncidentSearchJql({
    availableIncidentTypeNames,
    config: eligibilityConfig,
  });

  const searchResult = await options.dataSource.searchIssues({
    jql: searchJql,
    fields: LIVE_CANDIDATE_FIELDS,
    maxResults: LIVE_HISTORY_MAX_RESULTS,
    maxPages: LIVE_HISTORY_MAX_PAGES,
  });

  const rawByKey = new Map<string, RawJiraIssue>();
  const eligibleIncidents: Incident[] = [];

  for (const rawIssue of searchResult.issues) {
    const incident = mapJiraIssueToIncident(rawIssue);
    const eligibility = classifyIncidentEligibility(
      getEligibilityInput(incident),
      eligibilityConfig,
    );
    if (!eligibility.eligible) {
      continue;
    }
    eligibleIncidents.push(incident);
    rawByKey.set(incident.key, rawIssue);
  }

  const dataScopeNote = searchResult.limitReached
    ? `Retrieved up to ${LIVE_HISTORY_MAX_TOTAL} eligible issues in ${windowLabel} (retrieval cap reached; not a site-wide total).`
    : `Evaluated ${eligibleIncidents.length} eligible incident${eligibleIncidents.length === 1 ? '' : 's'} in ${windowLabel} (bounded retrieval limit: ${LIVE_HISTORY_MAX_TOTAL}).`;

  if (eligibleIncidents.length === 0) {
    return {
      windowLabel,
      retrievalLimit: LIVE_HISTORY_MAX_TOTAL,
      algorithmVersion: matchingConfig.algorithmVersion,
      eligibleIncidentCount: 0,
      limitReached: searchResult.limitReached,
      incidentsWithMatchesCount: 0,
      openLinkedCorrectiveActionsCount: 0,
      recentMatches: [],
      emptyStateReason: `No eligible incidents (issue type ${eligibilityConfig.incidentIssueTypes.join(' / ')} or label "${eligibilityConfig.incidentLabels.join('", "')}") were found in the ${windowLabel.toLowerCase()} window.`,
      dataScopeNote,
    };
  }

  if (eligibleIncidents.length === 1) {
    return {
      windowLabel,
      retrievalLimit: LIVE_HISTORY_MAX_TOTAL,
      algorithmVersion: matchingConfig.algorithmVersion,
      eligibleIncidentCount: 1,
      limitReached: searchResult.limitReached,
      incidentsWithMatchesCount: 0,
      openLinkedCorrectiveActionsCount: 0,
      recentMatches: [],
      emptyStateReason: `Only 1 eligible incident (${eligibleIncidents[0].key}) exists in the ${windowLabel.toLowerCase()} window; at least 2 eligible incidents are needed to compare historical matches.`,
      dataScopeNote,
    };
  }

  // Pairwise comparison in the bounded window; each incident compares against all other eligible
  // incidents that were created on or before it (or if created dates missing, other incidents).
  const candidatePairs: Array<{
    incident: Incident;
    topMatchKey: string;
    tier: 'Strong' | 'Possible';
    score: number;
  }> = [];

  for (const current of eligibleIncidents) {
    const curMs = current.created ? Date.parse(current.created) : Number.NaN;
    const pool = eligibleIncidents.filter((other) => {
      if (other.key === current.key) return false;
      if (Number.isNaN(curMs) || !other.created) return true;
      const otherMs = Date.parse(other.created);
      return Number.isNaN(otherMs) || otherMs <= curMs;
    });

    if (pool.length === 0) continue;
    const res = findSimilarIncidents(current, pool, matchingConfig);
    if (!res.hasMatch || res.matches.length === 0) continue;
    const top = res.matches[0];
    if (top.tier === 'Strong' || top.tier === 'Possible') {
      candidatePairs.push({
        incident: current,
        topMatchKey: top.historicalIncidentKey,
        tier: top.tier,
        score: top.score,
      });
    }
  }

  const uniqueMatchedHistKeys = Array.from(
    new Set(candidatePairs.map((pair) => pair.topMatchKey)),
  );
  const actionsByHistKey =
    uniqueMatchedHistKeys.length > 0
      ? await resolveActionsForHistoricalMatches({
          matchedRawByKey: rawByKey,
          matchedKeys: uniqueMatchedHistKeys,
          dataSource: options.dataSource,
          eligibilityConfig,
          nowIso: options.nowIso,
        })
      : new Map();

  const seenOpenActionKeys = new Set<string>();
  const recentMatches: GlobalIncidentMatchRow[] = candidatePairs.slice(0, 10).map((pair) => {
    const bundle = actionsByHistKey.get(pair.topMatchKey);
    const actions: LiveCorrectiveActionView[] = bundle?.actions ?? [];
    const openActions = actions.filter((a) => a.isUnfinished);
    for (const openAct of openActions) {
      seenOpenActionKeys.add(openAct.issueKey);
    }
    return {
      incidentKey: pair.incident.key,
      incidentUrl: buildBrowseUrl(pair.incident.key),
      incidentSummary: pair.incident.summary,
      matchedHistoricalKey: pair.topMatchKey,
      matchedHistoricalUrl: buildBrowseUrl(pair.topMatchKey),
      tier: pair.tier,
      score: pair.score,
      openActionCount: openActions.length,
      actions,
    };
  });

  // Also count open actions across any pairs beyond top 10 preview
  for (const pair of candidatePairs.slice(10)) {
    const bundle = actionsByHistKey.get(pair.topMatchKey);
    for (const action of (bundle?.actions ?? []) as LiveCorrectiveActionView[]) {
      if (action.isUnfinished) {
        seenOpenActionKeys.add(action.issueKey);
      }
    }
  }

  return {
    windowLabel,
    retrievalLimit: LIVE_HISTORY_MAX_TOTAL,
    algorithmVersion: matchingConfig.algorithmVersion,
    eligibleIncidentCount: eligibleIncidents.length,
    limitReached: searchResult.limitReached,
    incidentsWithMatchesCount: candidatePairs.length,
    openLinkedCorrectiveActionsCount: seenOpenActionKeys.size,
    recentMatches,
    emptyStateReason:
      candidatePairs.length === 0
        ? `No historical matches exceeded similarity thresholds across the ${eligibleIncidents.length} eligible incidents in ${windowLabel.toLowerCase()}.`
        : null,
    dataScopeNote,
  };
}
