'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, ChevronDown, ChevronRight, Send, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  type ReviewVerdict,
  type RuntimeReviewIssue,
  type RuntimeReviewReportBlock,
} from '@/lib/a2ui/protocol';
import {
  fetchRoomState,
  parseReleaseRecords,
  parseSpaceConfig,
  sendReleaseRecord,
  sendSpaceConfig,
} from '@/lib/release-record';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { $t } from '@/lib/i18n';

const VERDICT_META: Record<ReviewVerdict, { label: string; className: string }> = {
  pass: { get label() { return $t('components.dashboard.sections.chat.review-report-card.VERDICT_META.1'); }, className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  revision_needed: { get label() { return $t('components.dashboard.sections.chat.review-report-card.VERDICT_META.2'); }, className: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  blocked: { get label() { return $t('components.dashboard.sections.chat.review-report-card.VERDICT_META.3'); }, className: 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-400' },
};

const SEVERITY_LABELS: Record<RuntimeReviewIssue['severity'], string> = {
  get blocker() { return $t('components.dashboard.sections.chat.review-report-card.SEVERITY_LABELS.1'); },
  get suggestion() { return $t('components.dashboard.sections.chat.review-report-card.SEVERITY_LABELS.2'); },
};

const SEVERITY_STYLES: Record<RuntimeReviewIssue['severity'], string> = {
  blocker: 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-400',
  suggestion: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400',
};

interface ReviewReportCardProps {
  payload: RuntimeReviewReportBlock['payload'];
  /** Original report event id (referenced by the fix dispatch message). */
  eventId?: string;
  /** Degraded channel that sends dispatch/release notes back to the room as messages. */
  onSend?: (_text: string) => void;
}

/**
 * Structured review report card (PRD F3.1/F3.2/F3.4).
 *
 * - Report: verdict + round badge + issue list (severity/location/repro/responsible node),
 *   collapsible to a summary in one click; issues individually checkable.
 * - Fix dispatch (F3.2, G2 degradation): checked issues generate a structured instruction message sent back to the room
 *   (task creation depends on the upstream contract; dispatch is first consumed by the Manager as a message), with round noted.
 * - Release (F3.3): when verdict=pass the release action writes a room state event
 *   (com.agentteams.release) and an audit record, linked to the artifact card tri-state.
 * - Auto release (F3.4): admin enables explicitly per space (off by default); pass + enabled prompts
 *   the release entry (idempotent within a round).
 */
export function ReviewReportCard({ payload, eventId, onSend }: ReviewReportCardProps) {
  // The report card's room = current active room (rendered in the chat panel; same room for the thread panel).
  const roomId = useRoomMetaStore((s) => s.activeRoomId) ?? undefined;
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const currentUserId = useMatrixStore((s) => s.userId);
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const verdict = VERDICT_META[payload.verdict];
  const blockers = payload.issues.filter((i) => i.severity === 'blocker');
  const suggestions = payload.issues.filter((i) => i.severity === 'suggestion');

  // Release history + space config (same state query, 15s rate).
  const stateQuery = useQuery({
    queryKey: ['room-release-state', roomId],
    queryFn: () => fetchRoomState(roomId!),
    enabled: Boolean(roomId),
    refetchInterval: 15000,
    staleTime: 5000,
    retry: false,
  });
  const releaseRecords = roomId ? parseReleaseRecords(stateQuery.data) : [];
  const spaceConfig = roomId ? parseSpaceConfig(stateQuery.data) : null;
  const autoRelease = spaceConfig?.auto_release === true;
  const releasedThisRound = releaseRecords.some(
    (r) => r.action === 'release' && r.round === payload.round
  );

  const writeState = useMutation({
    mutationFn: async (action: 'release' | 'revoke' | 'toggle-auto') => {
      if (!roomId) throw new Error('no room');
      if (action === 'toggle-auto') {
        await sendSpaceConfig(roomId, { auto_release: !autoRelease, updated_by: currentUserId ?? 'unknown' });
      } else {
        await sendReleaseRecord(roomId, {
          action,
          ...(payload.project_id ? { project_id: payload.project_id } : {}),
          round: payload.round,
          actor: currentUserId ?? 'unknown',
        });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['room-release-state', roomId] });
    },
  });

  const toggleIssue = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const dispatchFix = () => {
    const picked = payload.issues.filter((i) => checked.has(i.id));
    if (picked.length === 0 || !onSend) return;
    const lines = picked.map((issue, i) => {
      const parts = [
        `${i + 1}. [${SEVERITY_LABELS[issue.severity]}] ${issue.anchor ?? issue.id}`,
        issue.repro ? $t('components.dashboard.sections.chat.review-report-card.dispatchFix.1', issue.repro) : null,
        issue.owner_node ? $t('components.dashboard.sections.chat.review-report-card.dispatchFix.2', issue.owner_node) : null,
      ].filter(Boolean);
      return (parts as string[]).join('\n');
    });
    const text = [
      $t('components.dashboard.sections.chat.review-report-card.dispatchFix.3', payload.round),
      $t('components.dashboard.sections.chat.review-report-card.dispatchFix.5', picked.length, eventId ? $t('components.dashboard.sections.chat.review-report-card.dispatchFix.4', eventId) : ''),
      '',
      ...lines,
    ].join('\n');
    onSend(text);
  };

  const autoReleaseHint = useMemo(
    () => autoRelease && payload.verdict === 'pass' && !releasedThisRound,
    [autoRelease, payload.verdict, releasedThisRound]
  );

  return (
    <Card className="my-2 w-[min(100%,56rem)] max-w-full border-l-4 border-l-sky-500 py-4">
      <CardHeader className="gap-2 px-4 py-0">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <ClipboardCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            {payload.title || $t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.1')}
            <Badge variant="outline" className="text-xs">
              {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.2', payload.round)}
            </Badge>
          </CardTitle>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className={`text-xs ${verdict.className}`}>
              {verdict.label}
            </Badge>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-muted-foreground hover:text-foreground transition-colors"
              title={expanded ? $t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.3') : $t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.4')}
              aria-expanded={expanded}
            >
              {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        {/* Summary line (visible when collapsed) */}
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.5', blockers.length, suggestions.length, payload.summary ? ` · ${payload.summary}` : '')}
        </p>
      </CardHeader>

      {expanded && (
        <CardContent className="space-y-2 px-4 pt-3">
          {payload.issues.map((issue) => {
            const checkedIssue = checked.has(issue.id);
            return (
              <label
                key={issue.id}
                className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                  checkedIssue ? 'border-sky-500/60 bg-sky-500/10' : 'border-border/60 hover:bg-accent/50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checkedIssue}
                  onChange={() => toggleIssue(issue.id)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-600"
                  aria-label={$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.6', issue.anchor ?? issue.id)}
                />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <Badge variant="outline" className={`text-xs shrink-0 ${SEVERITY_STYLES[issue.severity]}`}>
                      {SEVERITY_LABELS[issue.severity]}
                    </Badge>
                    <span className="font-medium">{issue.anchor ?? issue.id}</span>
                  </span>
                  {issue.repro && (
                    <span className="block text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.7', issue.repro)}</span>
                  )}
                  {issue.owner_node && (
                    <span className="block text-xs text-muted-foreground">
                      {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.8')}<span className="font-mono">{issue.owner_node}</span>
                    </span>
                  )}
                </span>
              </label>
            );
          })}

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-3 text-xs"
              onClick={dispatchFix}
              disabled={checked.size === 0 || !onSend}
              title={$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.9')}
            >
              <Send className="h-3 w-3" aria-hidden="true" />
              {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.11', checked.size > 0 ? $t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.10', checked.size) : '')}
            </Button>

            {roomId && userLevel >= 2 && (
              releasedThisRound ? (
                <Badge variant="outline" className="text-xs border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                  {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.12')}
                </Badge>
              ) : (
                payload.verdict === 'pass' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 px-3 text-xs"
                    onClick={() => writeState.mutate('release')}
                    disabled={writeState.isPending}
                    title={$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.13')}
                  >
                    {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.14')}
                  </Button>
                )
              )
            )}

            {roomId && userLevel >= 3 && (
              <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                <Zap className="h-3 w-3" aria-hidden="true" />
                {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.15')}
                <Switch
                  checked={autoRelease}
                  onCheckedChange={() => writeState.mutate('toggle-auto')}
                  disabled={writeState.isPending}
                  aria-label={$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.16')}
                />
              </span>
            )}
          </div>

          {writeState.isError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {writeState.error instanceof Error ? writeState.error.message : $t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.17')}
            </p>
          )}

          {autoReleaseHint && userLevel >= 2 && (
            <p className="rounded bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-700 dark:text-emerald-400">
              {$t('components.dashboard.sections.chat.review-report-card.ReviewReportCard.18')}
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
