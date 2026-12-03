'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, MessageSquareText, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import {
  commentAnchorLabel,
  parseArtifactComments,
  resolveCommentThreads,
  sendArtifactComment,
  sendCommentDispatch,
} from '@/lib/artifact-comment';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixProxyFetch } from '@/lib/matrix-write';
import { $t, getLocale } from '@/lib/i18n';

// Note: comments are read via the /messages chunk (including the custom content key), polled every 15s.
async function fetchRoomMessages(roomId: string): Promise<unknown> {
  const res = await matrixProxyFetch(
    `/api/matrix/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=200`,
    { method: 'GET' },
  );
  if (!res.ok) throw new Error($t('components.dashboard.sections.projects.artifact-comment-panel.fetchRoomMessages.1', res.status));
  return res.json();
}

interface ArtifactCommentPanelProps {
  roomId?: string;
  artifact: string;
  /** Current anchor line (set when a line number is clicked in the preview). */
  anchorLine: number | null;
  /** Current coordinate anchor (set when an image is clicked in the preview, E-1). */
  anchorCoordinate?: { x: number; y: number } | null;
  /** Assignee for the task dimension (the @ target of F6.3 dispatch messages, e.g. the responsible Agent). */
  defaultAssignee?: string;
}

/**
 * Artifact anchored comments (PRD F6.2/F6.3):
 * - list (author/time/line anchor/resolved state) + add (line anchors for text artifacts);
 * - comments are room messages (body enters the timeline); resolved state is traced back via appended events;
 * - batch dispatch (G2 downgrade): select comments to generate a structured fix instruction sent back to the room.
 */
export function ArtifactCommentPanel({
  roomId,
  artifact,
  anchorLine,
  anchorCoordinate,
  defaultAssignee,
}: ArtifactCommentPanelProps) {
  const queryClient = useQueryClient();
  const currentUserId = useMatrixStore((s) => s.userId) ?? 'unknown';
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [assignee, setAssignee] = useState(defaultAssignee ?? '');

  const commentsQuery = useQuery({
    queryKey: ['artifact-comments', roomId],
    queryFn: () => fetchRoomMessages(roomId!),
    enabled: Boolean(roomId),
    refetchInterval: 15000,
    staleTime: 5000,
    retry: false,
  });

  const mine = useMemo(() => {
    const threads = resolveCommentThreads(parseArtifactComments(commentsQuery.data));
    return threads.filter((t) => t.artifact === artifact);
  }, [commentsQuery.data, artifact]);

  const post = async (action: 'comment' | 'resolve', resolvesTs?: number) => {
    if (!roomId) {
      toast.error($t('components.dashboard.sections.projects.artifact-comment-panel.post.1'));
      return;
    }
    try {
      await sendArtifactComment({
        roomId,
        artifact,
        body: action === 'resolve' ? '' : text.trim(),
        author: currentUserId,
        ...(anchorLine !== null ? { line: anchorLine } : {}),
        ...(anchorCoordinate ? { coordinate: anchorCoordinate } : {}),
        action,
        resolvesTs,
      });
      if (action === 'comment') setText('');
      await queryClient.invalidateQueries({ queryKey: ['artifact-comments', roomId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.projects.artifact-comment-panel.post.2'));
    }
  };

  const dispatchSelected = async () => {
    if (!roomId) return;
    const picked = mine.filter((t) => checked.has(t.ts));
    if (picked.length === 0 || !assignee.trim()) {
      toast.error($t('components.dashboard.sections.projects.artifact-comment-panel.dispatchSelected.1'));
      return;
    }
    try {
      await sendCommentDispatch({
        roomId,
        artifact,
        assignee,
        comments: picked,
        dispatchedBy: currentUserId,
      });
      setChecked(new Set());
      toast.success($t('components.dashboard.sections.projects.artifact-comment-panel.dispatchSelected.2', picked.length, assignee.trim()));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.projects.artifact-comment-panel.dispatchSelected.3'));
    }
  };

  return (
    <div className="rounded-md border bg-muted/20 p-2.5 space-y-2" data-testid="artifact-comments">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
        {$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.1', mine.length)}
        {!roomId && <span className="text-xs">{$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.2')}</span>}
      </p>

      <div className="space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
        {mine.map((t) => (
          <label key={t.ts} className="flex items-start gap-2 rounded border border-border/50 px-2 py-1 text-xs">
            <input
              type="checkbox"
              className="mt-0.5 h-3 w-3 accent-sky-600"
              checked={checked.has(t.ts)}
              onChange={() =>
                setChecked((prev) => {
                  const next = new Set(prev);
                  if (next.has(t.ts)) next.delete(t.ts);
                  else next.add(t.ts);
                  return next;
                })
              }
              aria-label={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.3', t.body.slice(0, 12))}
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 flex-wrap">
                {(t.line !== undefined || t.coordinate) && (
                  <Badge variant="outline" className="text-xs px-1">
                    {commentAnchorLabel(t)}
                  </Badge>
                )}
                <span>{t.body}</span>
              </span>
              <span className="block text-xs text-muted-foreground">
                {t.author} · {new Date(t.ts).toLocaleTimeString(getLocale(), { hour12: false })}
                {t.resolvedBy && (
                  <Badge variant="outline" className="ml-1 text-xs border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                    {$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.4', t.resolvedBy)}
                  </Badge>
                )}
              </span>
            </span>
            {!t.resolvedBy && roomId && (
              <Button
                variant="ghost"
                size="sm"
                className="h-4 px-1 text-xs text-muted-foreground"
                onClick={() => void post('resolve', t.ts)}
                title={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.5')}
              >
                <CheckCheck className="h-2.5 w-2.5" aria-hidden="true" />
                {$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.6')}
              </Button>
            )}
          </label>
        ))}
        {mine.length === 0 && (
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.7')}</p>
        )}
      </div>

      {roomId && (
        <div className="flex items-center gap-1.5">
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              anchorCoordinate
                ? $t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.8', Math.round(anchorCoordinate.x * 100), Math.round(anchorCoordinate.y * 100))
                : anchorLine !== null
                  ? $t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.9', anchorLine)
                  : $t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.10')
            }
            className="h-7 flex-1 text-xs"
            aria-label={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.11')}
          />
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => void post('comment')}
            disabled={!text.trim()}
          >
            <Send className="h-3 w-3" aria-hidden="true" />
          </Button>
        </div>
      )}

      {roomId && mine.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Input
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            placeholder={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.12')}
            className="h-7 w-40 text-xs"
            aria-label={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.13')}
          />
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => void dispatchSelected()}
            disabled={checked.size === 0 || !assignee.trim()}
            title={$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.14')}
          >
            {$t('components.dashboard.sections.projects.artifact-comment-panel.ArtifactCommentPanel.15', checked.size)}
          </Button>
        </div>
      )}
    </div>
  );
}
