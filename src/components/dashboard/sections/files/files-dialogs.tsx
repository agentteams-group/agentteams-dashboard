'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  bytesToQuotaInput,
  movePath,
  needsUnsavedConfirm,
  quotaExactText,
  quotaFormValid,
  quotaValueToBytes,
  renamePath,
  resolveTargetDir,
  validateFileName,
  type QuotaUnit,
  type QuotaView,
} from '@/lib/files-model';
import { filesErrorText } from '@/lib/files-model';
import { humanFilesApi, HumanFilesError } from '@/lib/human-files-api';
import { $t } from '@/lib/i18n';

export interface FileOpTarget {
  path: string;
  name: string;
  isDir: boolean;
  size?: number;
}

interface ShellProps {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function DialogShell({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: ShellProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

function ErrorLine({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-xs text-destructive">
      {text}
    </p>
  );
}

// ── New folder ────────────────────────────────────────────────────
export function NewFolderDialog({
  open,
  onOpenChange,
  targetDir,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  targetDir: string;
  onCreate: (_name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setError('');
      setBusy(false);
    }
  }, [open]);

  const submit = async () => {
    const valid = validateFileName(name);
    if (!valid.ok) {
      setError(valid.issue === 'reserved' ? $t('components.dashboard.sections.files.files-dialogs.submit.1') : $t('components.dashboard.sections.files.files-dialogs.submit.2'));
      return;
    }
    setBusy(true);
    try {
      await onCreate(valid.path);
      onOpenChange(false);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={$t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.1')}
      description={targetDir ? $t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.2', targetDir) : $t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.3')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.4')}
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.5')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="hf-new-folder">{$t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.6')}</Label>
        <Input
          id="hf-new-folder"
          autoFocus
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder={$t('components.dashboard.sections.files.files-dialogs.NewFolderDialog.7')}
        />
        <ErrorLine text={error} />
      </div>
    </DialogShell>
  );
}

// ── Rename ────────────────────────────────────────────────────────
export function RenameDialog({
  open,
  onOpenChange,
  target,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  target: FileOpTarget | null;
  onSubmit: (_plan: { from: string; to: string }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && target) {
      setName(target.name);
      setError('');
      setBusy(false);
    }
  }, [open, target]);

  const submit = async () => {
    if (!target) return;
    const plan = renamePath(target.path, name);
    if (!plan.ok) {
      const text =
        plan.issue === 'same_name'
          ? $t('components.dashboard.sections.files.files-dialogs.submit.3')
          : plan.issue === 'invalid_name'
            ? $t('components.dashboard.sections.files.files-dialogs.submit.4')
            : $t('components.dashboard.sections.files.files-dialogs.submit.5');
      setError(text);
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ from: plan.plan.from, to: plan.plan.to });
      onOpenChange(false);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={$t('components.dashboard.sections.files.files-dialogs.RenameDialog.1')}
      description={target ? target.path : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.RenameDialog.2')}
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.RenameDialog.3')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="hf-rename">{$t('components.dashboard.sections.files.files-dialogs.RenameDialog.4')}</Label>
        <Input
          id="hf-rename"
          autoFocus
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
        />
        <ErrorLine text={error} />
      </div>
    </DialogShell>
  );
}

// ── Move ──────────────────────────────────────────────────────────
export function MoveDialog({
  open,
  onOpenChange,
  target,
  currentDir,
  knownDirs,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  target: FileOpTarget | null;
  currentDir: string;
  knownDirs: readonly string[];
  onSubmit: (_plan: { from: string; to: string }) => Promise<void>;
}) {
  const [dir, setDir] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && target) {
      setDir(currentDir);
      setError('');
      setBusy(false);
    }
  }, [open, target, currentDir]);

  const submit = async () => {
    if (!target) return;
    const plan = movePath(target.path, dir, { isDir: target.isDir });
    if (!plan.ok) {
      const text =
        plan.issue === 'into_self'
          ? $t('components.dashboard.sections.files.files-dialogs.submit.6')
          : plan.issue === 'same_dir'
            ? $t('components.dashboard.sections.files.files-dialogs.submit.7')
            : $t('components.dashboard.sections.files.files-dialogs.submit.8');
      setError(text);
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ from: plan.plan.from, to: plan.plan.to });
      onOpenChange(false);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={$t('components.dashboard.sections.files.files-dialogs.MoveDialog.1')}
      description={target ? $t('components.dashboard.sections.files.files-dialogs.MoveDialog.2', target.name) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.MoveDialog.3')}
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.MoveDialog.4')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="hf-move">{$t('components.dashboard.sections.files.files-dialogs.MoveDialog.5')}</Label>
        <Input
          id="hf-move"
          autoFocus
          value={dir}
          list="hf-move-dirs"
          onChange={(e) => {
            setDir(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="docs/archive"
        />
        <datalist id="hf-move-dirs">
          {knownDirs.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <ErrorLine text={error} />
      </div>
    </DialogShell>
  );
}

// ── Delete confirmation ───────────────────────────────────────────
export function DeleteConfirmDialog({
  open,
  onOpenChange,
  target,
  count = 1,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  target: FileOpTarget | null;
  count?: number;
  onConfirm: (_purge: boolean) => Promise<void>;
}) {
  const [soft, setSoft] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setSoft(true);
      setBusy(false);
      setError('');
    }
  }, [open]);

  const submit = async () => {
    setBusy(true);
    try {
      await onConfirm(count > 1 ? true : soft);
      onOpenChange(false);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={count > 1 ? $t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.1', count) : $t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.2')}
      description={target ? target.path : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.3')}
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.4')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={soft}
            disabled={count > 1}
            onChange={(e) => setSoft(e.target.checked)}
          />
          {$t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.5')}
        </label>
        {!soft && count === 1 && (
          <p className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {$t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.6')}
          </p>
        )}
        {count > 1 && (
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.files.files-dialogs.DeleteConfirmDialog.7')}
          </p>
        )}
        <ErrorLine text={error} />
      </div>
    </DialogShell>
  );
}

// ── Quota editing ─────────────────────────────────────────────────
export function QuotaDialog({
  open,
  onOpenChange,
  quota,
  canAdmin,
  onSave,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  quota: QuotaView | null;
  canAdmin: boolean;
  onSave: (_bytes: number | null) => Promise<void>;
}) {
  const [raw, setRaw] = useState('');
  const [unit, setUnit] = useState<QuotaUnit>('MB');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const hit = bytesToQuotaInput(quota?.quotaBytes ?? null);
    setRaw(hit.value === null ? '' : String(hit.value));
    setUnit(hit.unit);
    setError('');
    setBusy(false);
  }, [open, quota?.quotaBytes]);

  const parsed = raw.trim() === '' ? null : Number(raw);
  const invalid = parsed !== null && (!Number.isFinite(parsed) || parsed < 0);

  const submit = async () => {
    if (invalid) {
      setError($t('components.dashboard.sections.files.files-dialogs.submit.9'));
      return;
    }
    const form = { value: parsed, unit, files: null };
    if (!quotaFormValid(form)) {
      setError($t('components.dashboard.sections.files.files-dialogs.submit.10'));
      return;
    }
    setBusy(true);
    try {
      await onSave(quotaValueToBytes(parsed, unit));
      onOpenChange(false);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.1')}
      description={
        canAdmin ? $t('components.dashboard.sections.files.files-dialogs.QuotaDialog.2') : $t('components.dashboard.sections.files.files-dialogs.QuotaDialog.3')
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.4')}
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !canAdmin}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.5')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
          <div className="space-y-2">
            <Label htmlFor="hf-quota">{$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.6')}</Label>
            <Input
              id="hf-quota"
              inputMode="decimal"
              value={raw}
              disabled={!canAdmin}
              onChange={(e) => {
                setRaw(e.target.value);
                setError('');
              }}
              placeholder={$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.7')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hf-quota-unit">{$t('components.dashboard.sections.files.files-dialogs.QuotaDialog.8')}</Label>
            <NativeSelect
              id="hf-quota-unit"
              value={unit}
              disabled={!canAdmin}
              onChange={(e) => setUnit(e.target.value === 'GB' ? 'GB' : 'MB')}
              className="min-h-11 w-full rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
            >
              <option value="MB">MB</option>
              <option value="GB">GB</option>
            </NativeSelect>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {raw.trim() === '' ? $t('components.dashboard.sections.files.files-dialogs.QuotaDialog.9') : quotaExactText(parsed, unit)}
        </p>
        <ErrorLine text={error} />
      </div>
    </DialogShell>
  );
}

// ── Online text editing ───────────────────────────────────────────
export function TextEditorDialog({
  open,
  onOpenChange,
  humanName,
  target,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  humanName: string;
  target: FileOpTarget | null;
  onSaved: () => void;
}) {
  const [text, setText] = useState('');
  const [baseline, setBaseline] = useState('');
  const [etag, setEtag] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    if (!target) return;
    setLoading(true);
    setError('');
    setConflict(false);
    try {
      const r = await humanFilesApi.readText(humanName, target.path);
      setText(r.text);
      setBaseline(r.text);
      setEtag(r.etag);
    } catch (err) {
      setError(filesErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && target) {
      setText('');
      setBaseline('');
      setEtag(undefined);
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.path]);

  const save = async (force: boolean) => {
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      const r = await humanFilesApi.writeFile(humanName, target.path, text, {
        ifMatch: force ? undefined : etag,
      });
      setEtag(r.etag || undefined);
      setBaseline(text);
      setConflict(false);
      onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof HumanFilesError && err.status === 412) {
        setConflict(true);
        return;
      }
      setError(filesErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  const requestClose = (next: boolean) => {
    if (!next && needsUnsavedConfirm(text, baseline)) {
      if (!window.confirm($t('components.dashboard.sections.files.files-dialogs.requestClose.1'))) return;
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.1', target?.name ?? '')}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.2')}
          </DialogDescription>
        </DialogHeader>
        {conflict && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-status-waiting/40 bg-status-waiting/10 p-2 text-xs">
            <AlertTriangle className="size-4 shrink-0 text-status-waiting" />
            <span className="min-w-0 flex-1">{$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.3')}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.4')}
            </Button>
            <Button size="sm" variant="destructive" onClick={() => void save(true)}>
              {$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.5')}
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1">
          {loading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">{$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.6')}</p>
          ) : (
            <textarea
              aria-label={$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.7')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className={cn(
                'h-[45vh] w-full resize-none rounded-md border bg-background p-3 font-mono text-xs leading-5',
                'focus-visible:outline-2 focus-visible:outline-primary',
              )}
            />
          )}
        </div>
        <ErrorLine text={error} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => requestClose(false)} disabled={busy}>
            {$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.8')}
          </Button>
          <Button onClick={() => void save(false)} disabled={busy || loading}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {$t('components.dashboard.sections.files.files-dialogs.TextEditorDialog.9')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Size/type gate before opening the editor (≤1MiB and editable extension). */
export function editableReason(target: FileOpTarget | null, maxBytes: number): string | null {
  if (!target || target.isDir) return $t('components.dashboard.sections.files.files-dialogs.editableReason.1');
  if ((target.size ?? 0) > maxBytes) return $t('components.dashboard.sections.files.files-dialogs.editableReason.2');
  return null;
}

/** Target directory display (shared parsing for upload/new). */
export function displayTargetDir(uploadDir: string | null | undefined, dirPath: string): string {
  return resolveTargetDir(uploadDir, dirPath);
}
