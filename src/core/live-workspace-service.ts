import {
  CORRECTIVE_ACTION_FETCH_FIELDS,
  extractExplicitIssueRelationships,
  resolveLinkedCorrectiveActions,
} from './corrective-actions';
import { SAMPLE_DATA_LABEL } from './sample-data-loader';
import {
  buildBoundedIncidentSearchJql,
  classifyIncidentEligibility,
  DEFAULT_ELIGIBILITY_CONFIG,
  resolveAvailableIncidentTypeNames,
  type IncidentEligibilityConfig,
} from './incident-eligibility';
import {
  DEFAULT_MATCHING_CONFIG,
  findSimilarIncidents,
  mapJiraIssueToIncident,
  runAdversarialHoldoutEvaluation,
  runIncidentIntelligenceEvaluation,
  type Incident,
  type MatchingConfig,
} from './incident-intelligence';
import {
  getEffectiveChronologyIso,
  isCandidateChronologicallyBefore,
  LIVE_CANDIDATE_FIELDS,
  LIVE_HISTORY_MAX_PAGES,
  LIVE_HISTORY_MAX_RESULTS,
  LIVE_HISTORY_MAX_TOTAL,
  type JiraReadDataSource,
  type LiveMatchedHistoricalIncident,
  type RawJiraIssue,
} from './live-incident-service';
import {
  ROVO_AGENT_CAPABILITIES,
  type WorkspaceIncidentRecord,
  type WorkspaceRemediationRecord,
  type WorkspaceSnapshot,
} from './workspace-types';

function extractPrimaryService(incident: Incident): string {
  if (incident.components[0]) {
    return incident.components[0];
  }
  const svcLabel = incident.labels.find((l) => l.trim().toLowerCase().startsWith('svc-') && l.trim().length > 4);
  return svcLabel ? svcLabel.trim().slice(4).toLowerCase() : 'unassigned-service';
}

function computeAgeDays(createdIso: string | null, nowMs: number): number | null {
  if (!createdIso) return null;
  const createdMs = Date.parse(createdIso);
  if (Number.isNaN(createdMs)) return null;
  return Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000));
}

/**
 * Builds the complete read-only Live Jira workspace snapshot strictly from real
 * authenticated Jira REST API v3 responses. Never falls back to synthetic fixtures.
 */
export async function buildLiveWorkspaceSnapshot(options: {
  dataSource: JiraReadDataSource;
  eligibilityConfig?: IncidentEligibilityConfig;
  matchingConfig?: MatchingConfig;
  nowIso?: string;
}): Promise<WorkspaceSnapshot> {
  const eligibilityConfig = options.eligibilityConfig ?? DEFAULT_ELIGIBILITY_CONFIG;
  const matchingConfig = options.matchingConfig ?? DEFAULT_MATCHING_CONFIG;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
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
      {
        key: incident.key,
        issueType: incident.issueType,
        labels: incident.labels,
        projectKey: incident.project?.key ?? null,
      },
      eligibilityConfig,
    );
    if (!eligibility.eligible) continue;
    eligibleIncidents.push(incident);
    rawByKey.set(incident.key, rawIssue);
  }

  const incidentByKey = new Map<string, Incident>(eligibleIncidents.map((i) => [i.key, i]));

  // Pre-compute pairwise matches within the bounded window
  const matchesByIncidentKey = new Map<
    string,
    {
      evaluatedCount: number;
      matches: ReturnType<typeof findSimilarIncidents>['matches'];
      noMatchReason: string | null;
    }
  >();
  const allMatchedHistoricalKeys = new Set<string>();
  const laterRecurrencesByHistKey = new Map<string, string[]>();

  for (const current of eligibleIncidents) {
    const pool = eligibleIncidents.filter((other) =>
      isCandidateChronologicallyBefore(other, current),
    );

    if (pool.length === 0) {
      matchesByIncidentKey.set(current.key, {
        evaluatedCount: 0,
        matches: [],
        noMatchReason:
          eligibleIncidents.length === 1
            ? `Only 1 eligible incident (${current.key}) exists in the ${windowLabel.toLowerCase()} window.`
            : `No earlier eligible historical incidents exist before ${current.key} in the ${windowLabel.toLowerCase()} window.`,
      });
      continue;
    }

    const res = findSimilarIncidents(current, pool, matchingConfig);
    const qualifying = res.matches.filter(
      (m) => m.tier === 'Strong' || m.tier === 'Possible',
    );
    for (const q of qualifying) {
      allMatchedHistoricalKeys.add(q.historicalIncidentKey);
      const list = laterRecurrencesByHistKey.get(q.historicalIncidentKey) ?? [];
      if (!list.includes(current.key)) {
        list.push(current.key);
        laterRecurrencesByHistKey.set(q.historicalIncidentKey, list);
      }
    }

    matchesByIncidentKey.set(current.key, {
      evaluatedCount: res.evaluatedCandidateCount,
      matches: qualifying,
      noMatchReason: res.noMatchReason,
    });
  }

  // Batch-fetch all explicitly linked corrective-action issues referenced by eligible incidents
  const relsByIncidentKey = new Map<string, ReturnType<typeof extractExplicitIssueRelationships>>();
  const linkedKeysToFetch = new Set<string>();

  for (const inc of eligibleIncidents) {
    const raw = rawByKey.get(inc.key);
    const rels = raw ? extractExplicitIssueRelationships(raw) : [];
    relsByIncidentKey.set(inc.key, rels);
    for (const rel of rels) {
      if (rel.key.toUpperCase() !== inc.key.toUpperCase()) {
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

  const actionsByHistKey = new Map<
    string,
    {
      actions: WorkspaceRemediationRecord[];
      emptyMessage: string | null;
      inaccessibleLinkedKeys: string[];
    }
  >();
  const uniqueRemediationMap = new Map<string, WorkspaceRemediationRecord>();

  for (const inc of eligibleIncidents) {
    const rels = relsByIncidentKey.get(inc.key) ?? [];
    const resolved = resolveLinkedCorrectiveActions({
      historicalIncidentKey: inc.key,
      relationships: rels,
      issuesByKey: fetchedLinked,
      nowIso,
      eligibilityConfig,
    });

    const laterKeys = (laterRecurrencesByHistKey.get(inc.key) ?? []).sort();
    const mapped: WorkspaceRemediationRecord[] = resolved.actions.map((action) => {
      const rec: WorkspaceRemediationRecord = {
        ...action,
        issueUrl: `/browse/${encodeURIComponent(action.issueKey)}`,
        ageDays: computeAgeDays(action.simulatedOpenedAt ?? action.created, nowMs),
        service: extractPrimaryService(inc),
        linkedHistoricalIncidentSummary: inc.summary,
        laterRecurrenceKeys: laterKeys,
        laterRecurrenceCount: laterKeys.length,
        isSyntheticDemo: false,
      };
      uniqueRemediationMap.set(`${inc.key}:${action.issueKey}`, rec);
      return rec;
    });

    actionsByHistKey.set(inc.key, {
      actions: mapped,
      emptyMessage: resolved.emptyMessage,
      inaccessibleLinkedKeys: resolved.inaccessibleLinkedKeys,
    });
  }

  const workspaceIncidents: WorkspaceIncidentRecord[] = eligibleIncidents.map((inc) => {
    const eligibility = classifyIncidentEligibility(
      {
        key: inc.key,
        issueType: inc.issueType,
        labels: inc.labels,
        projectKey: inc.project?.key ?? null,
      },
      eligibilityConfig,
    );
    const matchInfo = matchesByIncidentKey.get(inc.key)!;

    const mappedMatches: LiveMatchedHistoricalIncident[] = matchInfo.matches.map((m) => {
      const hist = incidentByKey.get(m.historicalIncidentKey);
      const actionBundle = actionsByHistKey.get(m.historicalIncidentKey) ?? {
        actions: [],
        emptyMessage: 'No linked corrective action found.',
        inaccessibleLinkedKeys: [],
      };
      return {
        historicalIssueKey: m.historicalIncidentKey,
        historicalIssueUrl: `/browse/${encodeURIComponent(m.historicalIncidentKey)}`,
        summary: hist?.summary ?? m.historicalIncidentKey,
        status: hist?.status ?? null,
        created: hist?.created ?? null,
        simulatedOccurredAt: hist?.metadata?.simulatedOccurredAt ?? null,
        score: m.score,
        tier: m.tier as 'Strong' | 'Possible',
        evidence: m.evidence,
        explanation: m.explanation,
        correctiveActions: actionBundle.actions.map((a) => ({
          ...a,
          issueUrl: `/browse/${encodeURIComponent(a.issueKey)}`,
        })),
        correctiveActionsMessage:
          actionBundle.emptyMessage ??
          `${actionBundle.actions.length} linked corrective action(s) found.`,
        inaccessibleLinkedKeys: actionBundle.inaccessibleLinkedKeys,
      };
    });

    const analysisStatus =
      mappedMatches.length > 0
        ? 'matched'
        : matchInfo.evaluatedCount === 0
          ? 'no-historical-incidents'
          : 'no-match';

    const limitations: string[] = [];
    if (searchResult.limitReached) {
      limitations.push(
        `Historical search reached bounded limit (${LIVE_HISTORY_MAX_TOTAL} issues in ${windowLabel.toLowerCase()}).`,
      );
    }
    if (inc.metadata && !inc.metadata.isComplete) {
      limitations.push(`Missing fields: ${inc.metadata.missingFields.join(', ')}.`);
    }

    return {
      key: inc.key,
      issueUrl: `/browse/${encodeURIComponent(inc.key)}`,
      summary: inc.summary,
      description: inc.description,
      status: inc.status,
      issueType: inc.issueType,
      labels: inc.labels,
      components: inc.components,
      created: inc.created,
      simulatedOccurredAt: inc.metadata?.simulatedOccurredAt ?? null,
      projectKey: inc.project?.key ?? null,
      missingFields: inc.metadata?.missingFields ?? [],
      isSyntheticDemo: false,
      analysis: {
        assessment: {
          issueKey: inc.key,
          issueUrl: `/browse/${encodeURIComponent(inc.key)}`,
          summary: inc.summary,
          issueType: inc.issueType,
          status: inc.status,
          created: inc.created,
          simulatedOccurredAt: inc.metadata?.simulatedOccurredAt ?? null,
          eligibility,
          analysisStatus,
          algorithmVersion: matchingConfig.algorithmVersion,
          searchWindowLabel: windowLabel,
          evaluatedCandidateCount: matchInfo.evaluatedCount,
          candidateLimitReached: searchResult.limitReached,
          nonCausationNote:
            'Deterministic similarity score reflects shared text and metadata evidence, not probability or proof of causation.',
        },
        matches: mappedMatches,
        noMatchExplanation: mappedMatches.length === 0 ? matchInfo.noMatchReason : null,
        limitations,
      },
    };
  });

  // Sort newest effective incident chronology first (preserves real Jira created timestamp on record)
  const incidentOrderMap = new Map<string, string | null>(
    eligibleIncidents.map((inc) => [inc.key, getEffectiveChronologyIso(inc)]),
  );
  workspaceIncidents.sort((a, b) =>
    (incidentOrderMap.get(b.key) ?? '').localeCompare(incidentOrderMap.get(a.key) ?? ''),
  );

  const remediationActions = Array.from(uniqueRemediationMap.values()).sort(
    (a, b) =>
      Number(b.isUnfinished) - Number(a.isUnfinished) ||
      b.laterRecurrenceCount - a.laterRecurrenceCount ||
      (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
      a.issueKey.localeCompare(b.issueKey),
  );

  const incidentsWithMatchesCount = workspaceIncidents.filter(
    (i) => i.analysis.matches.length > 0,
  ).length;
  const openCount = remediationActions.filter((a) => a.isUnfinished).length;
  const completedCount = remediationActions.filter((a) => !a.isUnfinished).length;
  const overdueCount = remediationActions.filter((a) => a.isOverdue).length;

  let emptyStateReason: string | null = null;
  if (workspaceIncidents.length === 0) {
    emptyStateReason = `No eligible incidents were found in Jira within ${windowLabel.toLowerCase()}. Ordinary Tasks, Bugs, and Requests are excluded unless typed as Incident / [System] Incident or labeled "incident".`;
  } else if (workspaceIncidents.length === 1) {
    emptyStateReason = `Only 1 eligible incident (${workspaceIncidents[0].key}) exists in Jira within ${windowLabel.toLowerCase()}. At least 2 eligible incidents are required to compare historical matches.`;
  } else if (incidentsWithMatchesCount === 0) {
    emptyStateReason = `Compared ${workspaceIncidents.length} eligible Jira incidents within ${windowLabel.toLowerCase()}, and none met historical similarity thresholds.`;
  }

  const dataScopeNote = searchResult.limitReached
    ? `Retrieved up to ${LIVE_HISTORY_MAX_TOTAL} eligible incidents in ${windowLabel} (retrieval cap reached; not a site-wide total).`
    : `Retrieved ${workspaceIncidents.length} eligible incident${workspaceIncidents.length === 1 ? '' : 's'} from ${windowLabel} (bounded retrieval limit: ${LIVE_HISTORY_MAX_TOTAL}).`;

  const sampleDataCount = eligibleIncidents.filter((inc) =>
    inc.labels.some((label) => label.trim().toLowerCase() === SAMPLE_DATA_LABEL),
  ).length;

  return {
    mode: 'live',
    isDemoData: false,
    bannerNotice: null,
    generatedAtIso: nowIso,
    windowLabel,
    retrievalLimit: LIVE_HISTORY_MAX_TOTAL,
    limitReached: searchResult.limitReached,
    dataScopeNote,
    algorithmVersion: matchingConfig.algorithmVersion,
    sampleDataCount,
    summary: {
      eligibleIncidentCount: workspaceIncidents.length,
      incidentsWithMatchesCount,
      openCorrectiveActionsCount: openCount,
      completedCorrectiveActionsCount: completedCount,
      overdueCorrectiveActionsCount: overdueCount,
    },
    incidents: workspaceIncidents,
    remediationActions,
    emptyStateReason,
    errorNotice: null,
    rovoCapabilities: ROVO_AGENT_CAPABILITIES,
    evaluation: runIncidentIntelligenceEvaluation(),
    holdoutEvaluation: runAdversarialHoldoutEvaluation(),
  };
}
