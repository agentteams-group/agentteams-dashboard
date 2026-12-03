'use client';

import { useState } from 'react';
import { DoorOpen, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { agentteamsApi, type HumanConfigRecord } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  MAX_PATHS_PER_RULE,
  MAX_RULES_PER_LIST,
  buildWorkspaceAccessPayload,
  extractWorkspaceAccess,
  validateAccess,
  validateAccessPath,
  type AccessIssue,
  type AccessMode,
  type WorkspaceAccess,
  type WorkspaceAccessRule,
} from '@/lib/workspace-access';
import { toast } from 'sonner';
import { DirectoryPickerDialog } from './directory-picker-dialog';
import { TeamSourceNotice } from './team-access-field';
import { $t } from '@/lib/i18n';

const GRANT_MODES: AccessMode[] = ['read', 'readwrite'];
const RESTRICTION_MODES: AccessMode[] = ['none', 'read'];

function modeLabel(mode: AccessMode): string {
  if (mode === 'read') return $t('components.dashboard.sections.humans.human-workspace-access-dialog.modeLabel.1');
  if (mode === 'readwrite') return $t('components.dashboard.sections.humans.human-workspace-access-dialog.modeLabel.2');
  return $t('components.dashboard.sections.humans.human-workspace-access-dialog.modeLabel.3');
}

function issueText(issue: AccessIssue): string {
  switch (issue.kind) {
    case 'bad_path':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.1', issue.detail ?? '');
    case 'bad_mode':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.2', issue.detail ?? '', issue.list === 'grants' ? 'read / readwrite' : 'none / read');
    case 'dup_team':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.3');
    case 'unknown_team':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.4', issue.detail ?? '');
    case 'empty_team':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.5');
    case 'no_paths':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.6');
    case 'too_many_rules':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.7', MAX_RULES_PER_LIST, issue.detail ?? '');
    case 'too_many_paths':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.issueText.8', MAX_PATHS_PER_RULE, issue.detail ?? '');
  }
}

/** validateAccessPath reason codes → inline hints (same source as the save gate validation). */
function pathProblemText(reason: string): string {
  switch (reason) {
    case 'not_files':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.1');
    case 'absolute':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.2');
    case 'backslash':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.3');
    case 'control':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.4');
    case 'trailing_slash':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.5');
    case 'empty_segment':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.6');
    case 'dot_segment':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.7');
    case 'reserved':
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.8');
    default:
      return $t('components.dashboard.sections.humans.human-workspace-access-dialog.pathProblemText.9');
  }
}

function PathChips({
  paths,
  disabled,
  humanName,
  onChange,
}: {
  paths: string[];
  disabled: boolean;
  humanName: string;
  onChange: (_next: string[]) => void;
}) {
  const [input, setInput] = useState('');
  const [hint, setHint] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const atLimit = paths.length >= MAX_PATHS_PER_RULE;

  const add = () => {
    const path = input.trim();
    if (!path) return;
    if (paths.includes(path)) {
      setHint($t('components.dashboard.sections.humans.human-workspace-access-dialog.add.1'));
      return;
    }
    const problem = validateAccessPath(path);
    if (problem) {
      setHint(pathProblemText(problem));
      return;
    }
    if (atLimit) return;
    onChange([...paths, path]);
    setInput('');
    setHint('');
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {paths.map((path, index) => (
          <span
            key={`${path}-${index}`}
            className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-md border bg-muted/40 px-1.5 py-0.5 font-mono text-xs sm:min-h-6"
          >
            <span className="min-w-0 break-all">{path}</span>
            <button
              type="button"
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-4"
              aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.1', path)}
              disabled={disabled}
              onClick={() => onChange(paths.filter((_, i) => i !== index))}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        {paths.length === 0 && <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.2')}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          value={input}
          placeholder={$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.3')}
          aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.4')}
          className="min-w-[160px] flex-1"
          disabled={disabled || atLimit}
          onChange={(event) => {
            setInput(event.target.value);
            setHint('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button
          variant="outline"
          className="min-h-11"
          aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.5')}
          title={$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.6')}
          disabled={disabled || atLimit}
          onClick={() => setPickerOpen(true)}
        >
          <FolderOpen className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.7')}
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={disabled || atLimit || input.trim() === ''}
          onClick={add}
        >
          {$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.8')}
        </Button>
      </div>
      {hint && (
        <p role="alert" className="text-xs text-destructive">
          {hint}
        </p>
      )}
      {atLimit && (
        <p className="text-xs text-status-waiting">
          {$t('components.dashboard.sections.humans.human-workspace-access-dialog.PathChips.9', MAX_PATHS_PER_RULE)}
        </p>
      )}
      {pickerOpen && (
        <DirectoryPickerDialog
          open
          humanName={humanName}
          onOpenChange={(next) => !next && setPickerOpen(false)}
          onPick={(path) => {
            setInput(path);
            setHint('');
          }}
        />
      )}
    </div>
  );
}

function RuleRow({
  rule,
  list,
  teamNames,
  humanName,
  disabled,
  issues,
  onChange,
  onRemove,
}: {
  rule: WorkspaceAccessRule;
  list: 'grants' | 'restrictions';
  teamNames: string[];
  humanName: string;
  disabled: boolean;
  issues: AccessIssue[];
  onChange: (_next: WorkspaceAccessRule) => void;
  onRemove: () => void;
}) {
  const modes = list === 'grants' ? GRANT_MODES : RESTRICTION_MODES;
  const teams = rule.team && !teamNames.includes(rule.team) ? [...teamNames, rule.team] : teamNames;
  return (
    <div className="space-y-2 rounded-md border border-dashed p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {teams.length > 0 ? (
          <Select
            value={rule.team || undefined}
            onValueChange={(value) => onChange({ ...rule, team: value })}
            disabled={disabled}
          >
            <SelectTrigger className="w-[170px]" aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.1')}>
              <SelectValue placeholder={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.2')} />
            </SelectTrigger>
            <SelectContent>
              {teams.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            value={rule.team}
            aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.3')}
            placeholder={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.4')}
            className="w-[170px]"
            disabled={disabled}
            onChange={(event) => onChange({ ...rule, team: event.target.value })}
          />
        )}
        <Select
          value={rule.mode}
          onValueChange={(value) => onChange({ ...rule, mode: value as AccessMode })}
          disabled={disabled}
        >
          <SelectTrigger className="w-[110px]" aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.5')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {modes.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {modeLabel(mode)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto min-h-11 min-w-11 text-destructive hover:text-destructive"
          aria-label={$t('components.dashboard.sections.humans.human-workspace-access-dialog.RuleRow.6')}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <PathChips
        paths={rule.paths}
        disabled={disabled}
        humanName={humanName}
        onChange={(paths) => onChange({ ...rule, paths })}
      />
      {issues.length > 0 && (
        <div className="space-y-0.5">
          {issues.map((issue, index) => (
            <p key={index} className="text-xs text-destructive">
              {issueText(issue)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

export function HumanWorkspaceAccessDialog({
  open,
  humanName,
  record,
  teamNames,
  defaultTeams,
  teamsLoading,
  teamsError,
  teamsErrorMessage,
  onRetryTeams,
  canManage,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  humanName: string;
  record: HumanConfigRecord | null;
  teamNames: string[];
  defaultTeams: string[];
  teamsLoading?: boolean;
  teamsError?: boolean;
  teamsErrorMessage?: string;
  onRetryTeams?: () => void;
  canManage: boolean;
  onOpenChange: (_open: boolean) => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<WorkspaceAccess>(
    () => extractWorkspaceAccess(record) ?? { grants: [], restrictions: [] },
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');

  const grants = draft.grants ?? [];
  const restrictions = draft.restrictions ?? [];
  // No unknown_team check when the team list cannot be read (incomplete cache ≠ team does not exist).
  const teamCatalog =
    teamsLoading || teamsError ? null : teamNames.length > 0 ? teamNames : null;
  const issues = validateAccess(draft, teamCatalog);
  const listIssues = (list: 'grants' | 'restrictions') =>
    issues.filter((issue) => issue.list === list && issue.index === -1);

  const setList = (list: 'grants' | 'restrictions', rules: WorkspaceAccessRule[]) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, [list]: rules }));
  };

  const save = async () => {
    if (!canManage || busy || issues.length > 0) return;
    setBusy(true);
    setError('');
    setWarning('');
    try {
      const result = await agentteamsApi.saveHumanWorkspaceAccess(humanName, draft);
      const submitted = buildWorkspaceAccessPayload(draft);
      if (result.verified || Object.keys(submitted).length === 0) {
        toast.success($t('components.dashboard.sections.humans.human-workspace-access-dialog.save.1'));
        onSaved();
        onOpenChange(false);
      } else {
        onSaved();
        setWarning($t('components.dashboard.sections.humans.human-workspace-access-dialog.save.2'));
      }
    } catch (err) {
      const prefix = err instanceof ApiError && err.status === 403 ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.save.3') : $t('components.dashboard.sections.humans.human-workspace-access-dialog.save.4');
      setError(`${prefix}${formatErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const ruleList = (list: 'grants' | 'restrictions') => {
    const rules = list === 'grants' ? grants : restrictions;
    return (
      <div className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-xs font-semibold">{list === 'grants' ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.1') : $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.2')}</span>
          <span className="text-xs text-muted-foreground">
            {list === 'grants'
              ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.3')
              : $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.4')}
          </span>
        </div>
        {rules.length === 0 && (
          <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            {$t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.7', list === 'grants' ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.5') : $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.6'))}
          </p>
        )}
        {rules.map((rule, index) => (
          <RuleRow
            key={index}
            rule={rule}
            list={list}
            teamNames={teamNames}
            humanName={humanName}
            disabled={!canManage || busy}
            issues={issues.filter((issue) => issue.list === list && issue.index === index)}
            onChange={(next) => setList(list, rules.map((item, i) => (i === index ? next : item)))}
            onRemove={() => setList(list, rules.filter((_, i) => i !== index))}
          />
        ))}
        {listIssues(list).map((issue, index) => (
          <p key={index} className="text-xs text-destructive">
            {issueText(issue)}
          </p>
        ))}
        <Button
          variant="outline"
          className="min-h-11"
          disabled={!canManage || busy || rules.length >= MAX_RULES_PER_LIST}
          onClick={() =>
            setList(list, [
              ...rules,
              { team: '', paths: [], mode: list === 'grants' ? 'read' : 'none' },
            ])
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {list === 'grants' ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.8') : $t('components.dashboard.sections.humans.human-workspace-access-dialog.ruleList.9')}
        </Button>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <DoorOpen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.1', humanName)}
          </DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.2', MAX_PATHS_PER_RULE)}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-3 overflow-y-auto py-1">
          {!canManage && (
            <p role="status" className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.3')}
            </p>
          )}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
              {error}
            </p>
          )}
          {warning && (
            <p role="status" className="break-words rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {warning}
            </p>
          )}

          {(teamsError || (teamsLoading && teamNames.length > 0)) && (
            <TeamSourceNotice
              source={{
                names: teamNames,
                isLoading: teamsLoading,
                isError: teamsError,
                errorMessage: teamsErrorMessage,
                onRetry: onRetryTeams,
              }}
            />
          )}

          <div className="space-y-1.5 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold">{$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.4')}</span>
              <Badge variant="outline" className="text-xs">{$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.5')}</Badge>
            </div>
            <div className="flex flex-wrap gap-1">
              {defaultTeams.length > 0 ? (
                defaultTeams.map((name) => (
                  <Badge key={name} variant="secondary" className="text-xs">
                    {name}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.6')}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.7')}
            </p>
          </div>

          {ruleList('grants')}
          {ruleList('restrictions')}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {$t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.8')}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => void save()}
            disabled={!canManage || busy || issues.length > 0 || !dirty}
          >
            {busy ? $t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.9') : $t('components.dashboard.sections.humans.human-workspace-access-dialog.HumanWorkspaceAccessDialog.10')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
