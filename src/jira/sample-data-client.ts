import api, { route } from '@forge/api';
import type {
  BulkCreateIssueResult,
  CreateJiraIssuePayload,
  ExistingSampleIssueRecord,
  JiraIssueLinkTypeOption,
  JiraProjectOption,
  JiraSampleDataGateway,
  ProjectComponentOption,
  ProjectIssueTypeOption,
} from '../core/sample-data-loader';
import type { RequestJiraLike } from './jira-discovery-client';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeJqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function parseRetryAfterMs(response: { headers?: { get?: (name: string) => string | null } }): number | null {
  try {
    const headerVal = response.headers?.get?.('retry-after');
    if (!headerVal) return null;
    const seconds = Number(headerVal);
    if (!Number.isNaN(seconds) && seconds >= 0) {
      return Math.min(2000, Math.max(100, Math.round(seconds * 1000)));
    }
  } catch {
    // Ignore header parse errors
  }
  return null;
}

export async function executeWithRateLimitBackoff<
  TResp extends { status: number; headers?: { get?: (name: string) => string | null } },
>(
  callFn: () => Promise<TResp>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<TResp> {
  const maxRetries = options?.maxRetries ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 250;
  const maxDelayMs = options?.maxDelayMs ?? 2000;
  const sleepFn = options?.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let attempt = 0;
  while (true) {
    const response = await callFn();
    if (response.status !== 429 || attempt >= maxRetries) {
      return response;
    }

    const headerWait = parseRetryAfterMs(response);
    const expWait = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
    const delayMs = headerWait !== null ? Math.min(maxDelayMs, headerWait) : expWait;
    attempt += 1;
    await sleepFn(delayMs);
  }
}

async function readJiraWriteError(
  response: { status: number; statusText: string; text: () => Promise<string> },
  actionLabel: string,
): Promise<{ message: string; fieldErrors: Record<string, string> }> {
  const fieldErrors: Record<string, string> = {};
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {
        errorMessages?: unknown;
        errors?: unknown;
      };
      const errorsRec = asRecord(parsed.errors);
      if (errorsRec) {
        for (const [k, v] of Object.entries(errorsRec)) {
          if (typeof v === 'string') fieldErrors[k] = v;
        }
      }
      const messages: string[] = [];
      if (Array.isArray(parsed.errorMessages)) {
        for (const msg of parsed.errorMessages) {
          if (typeof msg === 'string' && msg.trim()) messages.push(msg.trim());
        }
      }
      for (const [k, v] of Object.entries(fieldErrors)) {
        messages.push(`${k}: ${v}`);
      }
      if (messages.length > 0) {
        return {
          message: `${actionLabel} (HTTP ${response.status}): ${messages.join('; ')}`,
          fieldErrors,
        };
      }
    } catch {
      // Fallback to raw text
    }
    return {
      message: `${actionLabel} (HTTP ${response.status}): ${raw.slice(0, 240)}`,
      fieldErrors,
    };
  }

  return {
    message: `${actionLabel} (HTTP ${response.status} ${response.statusText})`.trim(),
    fieldErrors,
  };
}

function stripUnsupportedOptionalFields(
  payload: CreateJiraIssuePayload,
  fieldErrors: Readonly<Record<string, string>>,
): { cleaned: CreateJiraIssuePayload; changed: boolean; strippedFields: string[] } {
  const fallbackFields: CreateJiraIssuePayload['fields'] = { ...payload.fields };
  const strippedFields: string[] = [];

  if (('duedate' in fieldErrors || Object.keys(fieldErrors).length === 0) && fallbackFields.duedate !== undefined) {
    delete fallbackFields.duedate;
    strippedFields.push('duedate');
  }
  if (('assignee' in fieldErrors || Object.keys(fieldErrors).length === 0) && fallbackFields.assignee !== undefined) {
    delete fallbackFields.assignee;
    strippedFields.push('assignee');
  }
  if (('components' in fieldErrors || Object.keys(fieldErrors).length === 0) && fallbackFields.components !== undefined) {
    delete fallbackFields.components;
    strippedFields.push('components');
  }

  return { cleaned: { fields: fallbackFields }, changed: strippedFields.length > 0, strippedFields };
}

export function createAsUserSampleDataGateway(
  requestJiraFn: RequestJiraLike = (url, options) => api.asUser().requestJira(url, options),
  backoffOptions?: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): JiraSampleDataGateway {
  const withRetry = <T extends Parameters<RequestJiraLike>>(
    url: T[0],
    options: T[1],
  ) => executeWithRateLimitBackoff(() => requestJiraFn(url, options), backoffOptions);

  async function listProjects(): Promise<JiraProjectOption[]> {
    const response = await withRetry(
      route`/rest/api/3/project/search?maxResults=50&orderBy=name`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      const err = await readJiraWriteError(response, 'Listing Jira projects');
      throw new Error(err.message);
    }

    const body = (await response.json()) as { values?: unknown };
    const values = Array.isArray(body?.values) ? body.values : [];
    const projects: JiraProjectOption[] = [];

    for (const item of values) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = readString(rec.id);
      const key = readString(rec.key);
      const name = readString(rec.name);
      if (!id || !key || !name) continue;
      projects.push({
        id,
        key,
        name,
        projectTypeKey: readString(rec.projectTypeKey),
      });
    }

    return projects;
  }

  async function getProjectIssueTypes(projectKey: string): Promise<ProjectIssueTypeOption[]> {
    const response = await withRetry(
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      const err = await readJiraWriteError(
        response,
        `Reading issue types for project ${projectKey}`,
      );
      throw new Error(err.message);
    }

    const body = (await response.json()) as {
      issueTypes?: unknown;
      values?: unknown;
    };
    const list = Array.isArray(body?.issueTypes)
      ? body.issueTypes
      : Array.isArray(body?.values)
        ? body.values
        : [];

    const types: ProjectIssueTypeOption[] = [];
    for (const item of list) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = readString(rec.id);
      const name = readString(rec.name);
      if (!id || !name) continue;
      types.push({
        id,
        name,
        subtask: Boolean(rec.subtask),
      });
    }
    return types;
  }

  async function getProjectComponents(projectKey: string): Promise<ProjectComponentOption[]> {
    const response = await withRetry(
      route`/rest/api/3/project/${projectKey}/components`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!response.ok) {
      return [];
    }

    const body = (await response.json()) as unknown;
    if (!Array.isArray(body)) return [];

    const components: ProjectComponentOption[] = [];
    for (const item of body) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = readString(rec.id);
      const name = readString(rec.name);
      if (id && name) components.push({ id, name });
    }
    return components;
  }

  async function getIssueLinkTypes(): Promise<JiraIssueLinkTypeOption[]> {
    const response = await withRetry(route`/rest/api/3/issueLinkType`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const err = await readJiraWriteError(response, 'Reading Jira issue link types');
      throw new Error(err.message);
    }

    const body = (await response.json()) as { issueLinkTypes?: unknown };
    const list = Array.isArray(body?.issueLinkTypes) ? body.issueLinkTypes : [];

    const out: JiraIssueLinkTypeOption[] = [];
    for (const item of list) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = readString(rec.id);
      const name = readString(rec.name);
      const inward = readString(rec.inward) ?? '';
      const outward = readString(rec.outward) ?? '';
      if (id && name) out.push({ id, name, inward, outward });
    }
    return out;
  }

  async function findSampleIssues(projectKey?: string): Promise<ExistingSampleIssueRecord[]> {
    const jql = projectKey
      ? `project = "${escapeJqlString(projectKey)}" AND labels = "remedytrace-demo" ORDER BY created ASC`
      : `labels = "remedytrace-demo" ORDER BY created ASC`;

    const records: ExistingSampleIssueRecord[] = [];
    let nextPageToken: string | undefined;

    for (let page = 0; page < 5; page += 1) {
      const response = await withRetry(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jql,
          fields: ['summary', 'labels', 'issuetype', 'status', 'issuelinks'],
          maxResults: 50,
          ...(nextPageToken ? { nextPageToken } : {}),
        }),
      });

      if (!response.ok) {
        const err = await readJiraWriteError(response, 'Searching remedytrace-demo issues');
        throw new Error(err.message);
      }

      const parsed = (await response.json()) as {
        issues?: unknown;
        nextPageToken?: unknown;
        isLast?: unknown;
      };
      const issues = Array.isArray(parsed.issues) ? parsed.issues : [];
      for (const raw of issues) {
        const rec = asRecord(raw);
        if (!rec) continue;
        const key = readString(rec.key);
        const fields = asRecord(rec.fields);
        if (!key || !fields) continue;

        const summary = readString(fields.summary) ?? key;
        const labels = Array.isArray(fields.labels)
          ? fields.labels.map((l) => readString(l)).filter((l): l is string => l !== null)
          : [];
        const issueTypeRec = asRecord(fields.issuetype);
        const issueType = issueTypeRec ? readString(issueTypeRec.name) : null;
        const statusRec = asRecord(fields.status);
        const statusCatRec = statusRec ? asRecord(statusRec.statusCategory) : null;
        const statusCategoryKey = statusCatRec ? readString(statusCatRec.key) : null;

        const linkedIssueKeys: string[] = [];
        if (Array.isArray(fields.issuelinks)) {
          for (const rawLink of fields.issuelinks) {
            const linkRec = asRecord(rawLink);
            if (!linkRec) continue;
            const inward = asRecord(linkRec.inwardIssue);
            const outward = asRecord(linkRec.outwardIssue);
            const inKey = inward ? readString(inward.key) : null;
            const outKey = outward ? readString(outward.key) : null;
            if (inKey) linkedIssueKeys.push(inKey);
            if (outKey) linkedIssueKeys.push(outKey);
          }
        }

        records.push({
          key,
          summary,
          labels,
          issueType,
          statusCategoryKey,
          linkedIssueKeys,
        });
      }

      const token = readString(parsed.nextPageToken);
      const isLast = parsed.isLast === true;
      if (!token || isLast) break;
      nextPageToken = token;
    }

    return records;
  }

  async function createIssue(payload: CreateJiraIssuePayload): Promise<{ key: string }> {
    const attemptCreate = async (bodyPayload: CreateJiraIssuePayload) => {
      const response = await withRetry(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (response.ok) {
        const json = (await response.json()) as { key?: unknown };
        const createdKey = readString(json?.key);
        if (!createdKey) {
          throw new Error('Jira issue creation succeeded but did not return an issue key.');
        }
        return { key: createdKey, retryableFieldErrors: null as Record<string, string> | null };
      }

      const err = await readJiraWriteError(
        response,
        `Creating issue "${payload.fields.summary.slice(0, 60)}"`,
      );
      if (response.status === 400 && Object.keys(err.fieldErrors).length > 0) {
        return { key: '', retryableFieldErrors: err.fieldErrors, errorMessage: err.message };
      }
      throw new Error(err.message);
    };

    const firstTry = await attemptCreate(payload);
    if (firstTry.key) {
      return { key: firstTry.key };
    }

    const { cleaned, changed } = stripUnsupportedOptionalFields(
      payload,
      firstTry.retryableFieldErrors ?? {},
    );
    if (!changed) {
      throw new Error(firstTry.errorMessage ?? 'Jira rejected create issue request.');
    }

    const retry = await attemptCreate(cleaned);
    if (retry.key) {
      return { key: retry.key };
    }
    throw new Error(retry.errorMessage ?? 'Jira rejected fallback create issue request.');
  }

  async function createIssuesBulk(
    payloads: readonly CreateJiraIssuePayload[],
  ): Promise<BulkCreateIssueResult> {
    if (payloads.length === 0) {
      return { createdKeys: [], errors: [] };
    }

    const attemptBulk = async (items: readonly CreateJiraIssuePayload[]) => {
      const response = await withRetry(route`/rest/api/3/issue/bulk`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          issueUpdates: items.map((item) => ({ fields: item.fields })),
        }),
      });

      if (response.status === 401 || response.status === 403 || response.status === 429) {
        const err = await readJiraWriteError(response, 'Bulk creating Jira issues');
        throw new Error(err.message);
      }

      if (!response.ok && response.status !== 400 && response.status !== 201) {
        const err = await readJiraWriteError(response, 'Bulk creating Jira issues');
        throw new Error(err.message);
      }

      const body = (await response.json()) as {
        issues?: Array<{ key?: unknown }>;
        errors?: Array<{
          failedElementNumber?: number;
          status?: number;
          elementErrors?: { errorMessages?: unknown[]; errors?: Record<string, string> };
        }>;
      };

      const createdKeys = (Array.isArray(body.issues) ? body.issues : [])
        .map((i) => readString(i?.key))
        .filter((k): k is string => k !== null);
      const rawErrors = Array.isArray(body.errors) ? body.errors : [];
      return { responseStatus: response.status, createdKeys, rawErrors };
    };

    const first = await attemptBulk(payloads);
    if (first.rawErrors.length === 0) {
      return { createdKeys: first.createdKeys, errors: [] };
    }

    // Retry failed items once with optional screen-restricted fields stripped
    const createdKeys = [...first.createdKeys];
    const retryPayloads: Array<{ origIdx: number; payload: CreateJiraIssuePayload }> = [];
    const terminalErrors: Array<{ index: number; message: string }> = [];
    const strippedFieldSet = new Set<string>();

    for (const errItem of first.rawErrors) {
      const idx = typeof errItem.failedElementNumber === 'number' ? errItem.failedElementNumber : -1;
      const elemFieldErrors = errItem.elementErrors?.errors ?? {};
      const elemMsgs = Array.isArray(errItem.elementErrors?.errorMessages)
        ? errItem.elementErrors.errorMessages.map(String)
        : [];
      const combinedMsg = [
        ...elemMsgs,
        ...Object.entries(elemFieldErrors).map(([k, v]) => `${k}: ${v}`),
      ].join('; ');

      const origPayload = idx >= 0 && idx < payloads.length ? payloads[idx] : null;
      if (origPayload && (errItem.status === 400 || Object.keys(elemFieldErrors).length > 0)) {
        const { cleaned, changed, strippedFields } = stripUnsupportedOptionalFields(
          origPayload,
          elemFieldErrors,
        );
        if (changed) {
          for (const f of strippedFields) strippedFieldSet.add(f);
          retryPayloads.push({ origIdx: idx, payload: cleaned });
          continue;
        }
      }
      terminalErrors.push({
        index: idx,
        message: combinedMsg || `Bulk element #${idx} failed with HTTP ${errItem.status ?? 400}`,
      });
    }

    if (retryPayloads.length > 0) {
      const retryRes = await attemptBulk(retryPayloads.map((r) => r.payload));
      createdKeys.push(...retryRes.createdKeys);
      for (const retryErr of retryRes.rawErrors) {
        const rIdx =
          typeof retryErr.failedElementNumber === 'number'
            ? retryPayloads[retryErr.failedElementNumber]?.origIdx ?? retryErr.failedElementNumber
            : -1;
        const elemMsgs = Array.isArray(retryErr.elementErrors?.errorMessages)
          ? retryErr.elementErrors.errorMessages.map(String)
          : [];
        const fieldMsgs = Object.entries(retryErr.elementErrors?.errors ?? {}).map(
          ([k, v]) => `${k}: ${v}`,
        );
        terminalErrors.push({
          index: rIdx,
          message:
            [...elemMsgs, ...fieldMsgs].join('; ') ||
            `Bulk retry failed for element #${rIdx}`,
        });
      }
    }

    const warnings =
      strippedFieldSet.size > 0
        ? [
            `Project Create screen did not permit optional field(s): ${Array.from(strippedFieldSet).sort().join(', ')}. Used RemedyTrace fallback labels/markers.`,
          ]
        : [];

    return { createdKeys, errors: terminalErrors, ...(warnings.length > 0 ? { warnings } : {}) };
  }

  async function createIssueLink(options: {
    linkTypeName: string;
    inwardIssueKey: string;
    outwardIssueKey: string;
  }): Promise<void> {
    const response = await withRetry(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: { name: options.linkTypeName },
        inwardIssue: { key: options.inwardIssueKey },
        outwardIssue: { key: options.outwardIssueKey },
      }),
    });

    if (!response.ok) {
      const err = await readJiraWriteError(
        response,
        `Linking ${options.outwardIssueKey} to ${options.inwardIssueKey}`,
      );
      throw new Error(err.message);
    }
  }

  async function transitionIssueToDone(issueKey: string): Promise<boolean> {
    const listResp = await withRetry(
      route`/rest/api/3/issue/${issueKey}/transitions`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    if (!listResp.ok) {
      return false;
    }

    const body = (await listResp.json()) as { transitions?: unknown };
    const transitions = Array.isArray(body?.transitions) ? body.transitions : [];

    let targetId: string | null = null;
    for (const item of transitions) {
      const rec = asRecord(item);
      if (!rec) continue;
      const id = readString(rec.id);
      const name = (readString(rec.name) ?? '').toLowerCase();
      const toRec = asRecord(rec.to);
      const toCat = toRec ? asRecord(toRec.statusCategory) : null;
      const toCatKey = toCat ? (readString(toCat.key) ?? '').toLowerCase() : '';
      if (
        id &&
        (toCatKey === 'done' ||
          name === 'done' ||
          name === 'resolved' ||
          name === 'complete' ||
          name === 'completed' ||
          name === 'closed')
      ) {
        targetId = id;
        break;
      }
    }

    if (!targetId) return false;

    const applyResp = await withRetry(
      route`/rest/api/3/issue/${issueKey}/transitions`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transition: { id: targetId } }),
      },
    );

    if (!applyResp.ok) {
      const err = await readJiraWriteError(applyResp, `Transitioning ${issueKey} to Done`);
      throw new Error(err.message);
    }
    return true;
  }

  async function deleteIssue(issueKey: string): Promise<void> {
    const response = await withRetry(route`/rest/api/3/issue/${issueKey}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const err = await readJiraWriteError(response, `Deleting sample issue ${issueKey}`);
      throw new Error(err.message);
    }
  }

  return {
    listProjects,
    getProjectIssueTypes,
    getProjectComponents,
    getIssueLinkTypes,
    findSampleIssues,
    createIssue,
    createIssuesBulk,
    createIssueLink,
    transitionIssueToDone,
    deleteIssue,
  };
}
