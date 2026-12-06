'use client';

// Project/task meta (meta.json) edit dialog — shared by project cards / workflow details / task rows,
// one implementation (aligned with workbench plugin 16.113 MetaEditorModal).
//
// Behavior:
//   - On open, GET the raw text + ETag (pretty display; empty meta shows {}),
//   - Save = PUT + If-Match; success → toast + onSaved (caller refreshes) → close;
//   - 409 conflict → keep edited content, auto re-read once for a new ETag, prompt "modified by someone else,
//     reload/overwrite" (reload = discard changes, overwrite = save again with the new ETag);
//   - 400/403 etc. show the server error as is;
//   - 405/404 (route not deployed on an old Controller / target gone) → close silently + hide the entry point.

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  META_MAX_BYTES,
  classifyMetaError,
  formatMetaText,
  isMetaEndpointUnavailable,
  validateMetaJson,
  type MetaValidationError,
} from '@/lib/meta-api';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

export type MetaKind = 'project' | 'task';

const VALIDATION_TEXT: Record<MetaValidationError, string> = {
  get empty() { return $t('components.dashboard.sections.projects.meta-editor.VALIDATION_TEXT.1'); },
  get invalid_json() { return $t('components.dashboard.sections.projects.meta-editor.VALIDATION_TEXT.2'); },
  get not_object() { return $t('components.dashboard.sections.projects.meta-editor.VALIDATION_TEXT.3'); },
  get oversize() { return $t('components.dashboard.sections.projects.meta-editor.VALIDATION_TEXT.4', META_MAX_BYTES / 1024); },
};

interface Notice {
  tone: 'ok' | 'error' | 'warn';
  text: string;
}

const NOTICE_TONE: Record<Notice['tone'], string> = {
  ok: 'text-status-done',
  warn: 'text-status-waiting',
  error: 'text-status-failed',
};

type Phase = 'loading' | 'ready' | 'error';

export interface MetaEditorModalProps {
  open: boolean;
  kind: MetaKind;
  /** Project id or task id. */
  id: string;
  /** Display name in the dialog title (defaults to id). */
  title?: string;
  /** Team disambiguation key for task meta (?team=). */
  teamId?: string;
  onOpenChange: (_next: boolean) => void;
  /** Endpoint unavailable (405/404) → parent hides the entry point (silently). */
  onUnsupported?: () => void;
  /** Save succeeded → caller refreshes project/task data. */
  onSaved?: () => void;
}

export function MetaEditorModal({
  open,
  kind,
  id,
  title,
  teamId,
  onOpenChange,
  onUnsupported,
  onSaved,
}: MetaEditorModalProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [text, setText] = useState('');
  const [etag, setEtag] = useState('');
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const kindLabel = kind === 'task' ? $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.1') : $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.2');

  // keepText = automatic re-read on conflict (only gets a new ETag, doesn't overwrite the user's edited text).
  const read = useCallback(
    async (opts?: { keepText?: boolean; keepNotice?: boolean }) => {
      setPhase('loading');
      if (!opts?.keepNotice) setNotice(null);
      try {
        const res =
          kind === 'project'
            ? await agentteamsApi.getProjectMeta(id)
            : await agentteamsApi.getTaskMeta(id, teamId);
        if (!opts?.keepText) {
          setText(formatMetaText(res.raw));
          setConflict(false);
        }
        setEtag(res.etag);
        setPhase('ready');
      } catch (e) {
        if (isMetaEndpointUnavailable(e)) {
          onUnsupported?.();
          onOpenChange(false);
          return;
        }
        if (classifyMetaError(e) === 'ambiguous') {
          setPhase('error');
          setNotice({
            tone: 'error',
            text: $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.3'),
          });
          return;
        }
        setPhase('error');
        setNotice({
          tone: 'error',
          text:
            classifyMetaError(e) === 'forbidden'
              ? $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.4')
              : e instanceof Error
                ? e.message
                : $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.5'),
        });
      }
    },
    [kind, id, teamId, onUnsupported, onOpenChange],
  );

  // Open / switch target → reset and GET again (ETag may have changed; must be a fresh read).
  useEffect(() => {
    if (!open) return;
    setText('');
    setEtag('');
    setSaving(false);
    setConflict(false);
    setNotice(null);
    void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, id, teamId]);

  const validation = useMemo(() => validateMetaJson(text), [text]);

  const save = useCallback(async () => {
    if (phase !== 'ready' || !validation.ok || !etag || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const res =
        kind === 'project'
          ? await agentteamsApi.saveProjectMeta(id, text, etag)
          : await agentteamsApi.saveTaskMeta(id, text, etag, teamId);
      setEtag(res.etag || etag);
      toast.success($t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.6'));
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      if (isMetaEndpointUnavailable(e)) {
        onUnsupported?.();
        onOpenChange(false);
        return;
      }
      const why = classifyMetaError(e);
      if (why === 'conflict') {
        setConflict(true);
        setNotice({
          tone: 'warn',
          text: $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.7'),
        });
        // Auto re-read once: refresh only the ETag, keep the user's text as is.
        void read({ keepText: true, keepNotice: true });
        return;
      }
      if (why === 'ambiguous') {
        setNotice({
          tone: 'error',
          text: $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.8'),
        });
        return;
      }
      // 400 / 403 / 428 / 5xx: show the server error as is.
      setNotice({
        tone: 'error',
        text: e instanceof Error ? e.message : $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.9'),
      });
    } finally {
      setSaving(false);
    }
  }, [
    phase,
    validation.ok,
    etag,
    saving,
    kind,
    id,
    text,
    teamId,
    onSaved,
    onOpenChange,
    onUnsupported,
    read,
  ]);

  const canSave = phase === 'ready' && validation.ok && !!etag && !saving;

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {kindLabel} — {title || id}
          </DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.10')}
          </DialogDescription>
        </DialogHeader>

        {phase === 'loading' && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {$t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.11')}
          </div>
        )}

        {phase === 'error' && (
          <div className="space-y-2">
            <p className={cn('text-xs', NOTICE_TONE.error)}>{notice?.text ?? $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.12')}</p>
            <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={() => void read()}>
              {$t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.13')}
            </Button>
          </div>
        )}

        {phase === 'ready' && (
          <div className="space-y-2">
            <Textarea
              aria-label={`${kindLabel} JSON`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={14}
              spellCheck={false}
              className="font-mono text-xs"
            />
            {!validation.ok && (
              <p className={cn('text-xs', NOTICE_TONE.error)}>{VALIDATION_TEXT[validation.error]}</p>
            )}
            {notice && <p className={cn('text-xs', NOTICE_TONE[notice.tone])}>{notice.text}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-11 sm:h-8"
                onClick={() => void read()}
                disabled={saving}
              >
                {$t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.14')}
              </Button>
              <span className="text-xs text-muted-foreground font-mono break-all">
                ETag: {etag || $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.15')}
              </span>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 sm:h-8"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {$t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.16')}
          </Button>
          <Button
            size="sm"
            className="h-11 sm:h-8"
            onClick={() => void save()}
            disabled={!canSave}
          >
            {saving && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
            {conflict ? $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.17') : $t('components.dashboard.sections.projects.meta-editor.MetaEditorModal.18')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 405/404 → no longer render the entry for this target in this session (stays hidden across remounts).
const unsupportedMetaTargets = new Set<string>();
const targetKey = (kind: MetaKind, id: string) => `${kind}:${id}`;

export interface MetaEditorEntryProps {
  kind: MetaKind;
  id: string;
  title?: string;
  teamId?: string;
  label?: string;
  className?: string;
  onSaved?: () => void;
  /** Stop event bubbling when the card/row itself is clickable (avoids also triggering select/expand). */
  stopPropagation?: boolean;
}

/** "Edit meta" entry: rendered by default, silently hidden after GET/PUT returns 405/404 (visible only when supported). */
export function MetaEditorEntry({
  kind,
  id,
  title,
  teamId,
  label = $t('components.dashboard.sections.projects.meta-editor.MetaEditorEntry.1'),
  className,
  onSaved,
  stopPropagation = true,
}: MetaEditorEntryProps) {
  const [supported, setSupported] = useState(
    () => !unsupportedMetaTargets.has(targetKey(kind, id)),
  );
  const [open, setOpen] = useState(false);

  if (!supported) return null;

  const handleOpen = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) event.stopPropagation();
    setOpen(true);
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (stopPropagation) event.stopPropagation();
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn('h-11 gap-1 text-xs', className)}
        onClick={handleOpen}
        onKeyDown={handleKeyDown}
        title={$t('components.dashboard.sections.projects.meta-editor.MetaEditorEntry.4', kind === 'task' ? $t('components.dashboard.sections.projects.meta-editor.MetaEditorEntry.2') : $t('components.dashboard.sections.projects.meta-editor.MetaEditorEntry.3'))}
      >
        <Pencil className="h-3 w-3" />
        {label}
      </Button>
      <MetaEditorModal
        open={open}
        kind={kind}
        id={id}
        title={title}
        teamId={teamId}
        onOpenChange={setOpen}
        onUnsupported={() => {
          unsupportedMetaTargets.add(targetKey(kind, id));
          setSupported(false);
        }}
        onSaved={onSaved}
      />
    </>
  );
}
