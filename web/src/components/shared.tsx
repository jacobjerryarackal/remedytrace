import React from 'react';
import { ArrowUpRight, AlertCircle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import type { CorrectiveActionStatus } from '@core/corrective-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { isRunningInsideForgeIframe, openJiraUrlSafe } from '@/lib/forge-bridge';

export function formatShortDate(iso: string | null): string {
  if (!iso) return 'Not set';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toISOString().slice(0, 10);
}

export function formatDisplayDate(
  actualIso: string | null | undefined,
  simulatedIso?: string | null,
): string {
  if (simulatedIso) {
    return `${formatShortDate(simulatedIso)} (simulated)`;
  }
  return formatShortDate(actualIso ?? null);
}

export function TierBadge({ tier }: { tier: 'Strong' | 'Possible' | 'No strong match' }) {
  if (tier === 'Strong') {
    return <Badge variant="accent">Strong match</Badge>;
  }
  if (tier === 'Possible') {
    return <Badge variant="warning">Possible match</Badge>;
  }
  return <Badge variant="neutral">No strong match</Badge>;
}

export function ActionStatusBadge({
  classification,
  isOverdue,
}: {
  classification: CorrectiveActionStatus;
  isOverdue: boolean;
}) {
  if (classification === 'Completed') {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Completed
      </Badge>
    );
  }
  if (isOverdue) {
    return (
      <Badge variant="critical">
        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
        {classification} · Overdue
      </Badge>
    );
  }
  if (classification === 'Blocked') {
    return (
      <Badge variant="warning">
        <AlertCircle className="h-3 w-3" aria-hidden="true" />
        Blocked
      </Badge>
    );
  }
  if (classification === 'In progress' || classification === 'Open') {
    return (
      <Badge variant="accent">
        <Clock className="h-3 w-3" aria-hidden="true" />
        {classification}
      </Badge>
    );
  }
  return <Badge variant="neutral">Unknown</Badge>;
}

export function JiraExternalLink({
  issueKey,
  issueUrl,
  isSyntheticDemo,
}: {
  issueKey: string;
  issueUrl: string | null;
  isSyntheticDemo: boolean;
}) {
  if (isSyntheticDemo || !issueUrl || issueUrl.startsWith('#')) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-borderHairline bg-surfaceSubtle px-1.5 py-0.5 font-mono text-xs font-medium text-ink"
        title="Synthetic demo record (not stored in Jira)"
      >
        {issueKey}
      </span>
    );
  }

  const handleOpen = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (isRunningInsideForgeIframe()) {
      event.preventDefault();
      void openJiraUrlSafe(issueUrl);
    }
  };

  return (
    <a
      href={issueUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleOpen}
      className="inline-flex items-center gap-1 rounded border border-borderHairline bg-surface px-1.5 py-0.5 font-mono text-xs font-medium text-accent hover:border-accentBorder hover:bg-accentSoft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {issueKey}
      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

export function EmptyStatePanel({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-md border border-borderHairline bg-surface px-6 py-8">
      <div className="max-w-xl">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-inkMuted">{description}</p>
        {actionLabel && onAction && (
          <div className="mt-4">
            <Button variant="outline" size="sm" onClick={onAction}>
              {actionLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
