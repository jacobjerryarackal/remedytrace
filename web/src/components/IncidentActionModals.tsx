import React from 'react';
import type { EscalationIssueDraftPreview } from '@core/escalation-issue';
import type { GlobalCommentConfirmationPreview } from '@core/incident-remediation-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function IncidentCommentConfirmationModal({
  preview,
  submitting,
  errorMessage,
  alreadyCommented,
  onConfirm,
  onCancel,
}: {
  preview: GlobalCommentConfirmationPreview | null;
  submitting: boolean;
  errorMessage: string | null;
  alreadyCommented: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!preview) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="incident-comment-confirm-title"
        data-testid="comment-confirmation-dialog"
        className="w-full max-w-lg rounded-md border border-borderStrong bg-surface p-5 shadow-lg"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="incident-comment-confirm-title" className="text-base font-semibold text-ink">
            Confirm Jira comment on {preview.targetActionIssueKey}
          </h2>
          <Badge variant="neutral">{preview.targetActionStatus}</Badge>
        </div>

        <p className="mt-2 text-xs text-inkMuted">
          Operation: <strong className="font-medium text-ink">{preview.operationLabel}</strong>
        </p>
        <p className="mt-1 text-xs text-inkMuted">
          Target corrective action:{' '}
          <span className="font-mono text-ink">{preview.targetActionIssueKey}</span> —{' '}
          {preview.targetActionSummary}
        </p>

        {preview.isSampleDemoIssue && (
          <div className="mt-3 rounded border border-warnBorder bg-warnBg px-3 py-2 text-xs text-warnText">
            <strong>Simulated sample data warning:</strong> You are commenting on an issue linked to
            RemedyTrace simulated sample data, not a real production outage.
          </div>
        )}

        <div className="mt-3 space-y-1">
          <div className="text-[11px] font-medium uppercase tracking-wide text-inkSubtle">
            Exact Jira comment preview
          </div>
          <pre
            data-testid="comment-preview-body"
            className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-borderHairline bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink"
          >
            {preview.commentBody}
          </pre>
        </div>

        <p className="mt-3 text-xs text-inkMuted">
          Posts this comment as your signed-in Jira user only after you click Confirm and add comment.
        </p>

        {errorMessage && (
          <div
            role="alert"
            data-testid="comment-modal-error"
            className="mt-3 rounded border border-critBorder bg-critBg px-3 py-2 text-xs text-critText"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={onConfirm}
            disabled={submitting || alreadyCommented}
            data-testid="confirm-add-comment-button"
          >
            {submitting ? 'Posting comment...' : 'Confirm and add comment'}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function IncidentEscalationConfirmationModal({
  preview,
  submitting,
  errorMessage,
  duplicateExists,
  onConfirm,
  onCancel,
}: {
  preview: EscalationIssueDraftPreview | null;
  submitting: boolean;
  errorMessage: string | null;
  duplicateExists: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!preview) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="incident-escalation-confirm-title"
        data-testid="escalation-confirmation-dialog"
        className="w-full max-w-xl rounded-md border border-borderStrong bg-surface p-5 shadow-lg"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="incident-escalation-confirm-title" className="text-base font-semibold text-ink">
            Confirm Jira escalation issue in {preview.projectKey}
          </h2>
          <Badge variant="neutral">{preview.issueTypeName}</Badge>
        </div>

        <p className="mt-2 text-xs text-inkMuted">
          Operation: <strong className="font-medium text-ink">{preview.operationLabel}</strong>
        </p>

        {preview.isSampleDemoIssue && (
          <div className="mt-3 rounded border border-warnBorder bg-warnBg px-3 py-2 text-xs text-warnText">
            <strong>Simulated sample data warning:</strong> You are creating a Jira issue derived
            from RemedyTrace simulated sample data, not a real production incident.
          </div>
        )}

        <div className="mt-3 space-y-2 rounded border border-borderHairline bg-canvas p-3 text-xs">
          <div>
            <span className="font-medium text-inkSubtle">Summary: </span>
            <span data-testid="escalation-preview-summary" className="font-semibold text-ink">
              {preview.summary}
            </span>
          </div>
          <pre
            data-testid="escalation-preview-description"
            className="max-h-40 overflow-y-auto whitespace-pre-wrap border-t border-borderHairline pt-2 font-mono text-[11px] leading-relaxed text-inkMuted"
          >
            {preview.description}
          </pre>
        </div>

        <div className="mt-3 space-y-1 text-xs">
          <div className="font-medium text-inkSubtle">
            Intended issue links ({preview.linkTypeName ?? 'unavailable on site'}):
          </div>
          <ul className="space-y-0.5 font-mono text-[11px] text-ink">
            {preview.intendedLinks.map((link) => (
              <li key={link.targetKey}>
                {link.targetKey} — <span className="font-sans text-inkMuted">{link.roleLabel}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-3 text-xs text-inkMuted">
          Creates this Jira issue as your signed-in Jira user only after you click Confirm and create
          escalation issue.
        </p>

        {errorMessage && (
          <div
            role="alert"
            data-testid="escalation-modal-error"
            className="mt-3 rounded border border-critBorder bg-critBg px-3 py-2 text-xs text-critText"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={onConfirm}
            disabled={submitting || duplicateExists}
            data-testid="confirm-create-escalation-button"
          >
            {submitting ? 'Creating escalation issue...' : 'Confirm and create escalation issue'}
          </Button>
        </div>
      </div>
    </div>
  );
}
