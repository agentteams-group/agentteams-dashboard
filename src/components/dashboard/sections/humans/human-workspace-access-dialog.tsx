'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale, type DashboardTranslator } from '@/lib/dashboard-locale';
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

const GRANT_MODES: AccessMode[] = ['read', 'readwrite'];
const RESTRICTION_MODES: AccessMode[] = ['none', 'read'];

function modeLabel(mode: AccessMode): string {
  if (mode === 'read') return tr('只读');
  if (mode === 'readwrite') return tr('读写');
  return tr('无权限');
}

function issueText(issue: AccessIssue, translate: DashboardTranslator): string {
  switch (issue.kind) {
    case 'bad_path':
      return translate('路径非法：{1}', { 1: issue.detail ?? '' });
    case 'bad_mode':
      return translate('模式越界：{1}（此列表允许 {2}）', { 1: issue.detail ?? '', 2: issue.list === 'grants' ? 'read / readwrite' : 'none / read' });
    case 'dup_team':
      return translate('同一团队在列表中重复');
    case 'unknown_team':
      return translate('团队不存在：{1}', { 1: issue.detail ?? '' });
    case 'empty_team':
      return translate('团队不可为空');
    case 'no_paths':
      return translate('至少需要一条路径');
    case 'too_many_rules':
      return translate('每列表至多 {1} 条规则（当前 {2}）', { 1: MAX_RULES_PER_LIST, 2: issue.detail ?? '' });
    case 'too_many_paths':
      return translate('每规则至多 {1} 条路径（当前 {2}）', { 1: MAX_PATHS_PER_RULE, 2: issue.detail ?? '' });
  }
}

/** validateAccessPath 的原因码 → 行内提示（与保存门的校验同一来源）。 */
function pathProblemText(reason: string): string {
  switch (reason) {
    case 'not_files':
      return tr('路径必须在 files/ 下（例如 files/docs/**）');
    case 'absolute':
      return tr('不能用绝对路径');
    case 'backslash':
      return tr('不能包含反斜杠');
    case 'control':
      return tr('不能包含控制字符');
    case 'trailing_slash':
      return tr('结尾不能带 /');
    case 'empty_segment':
      return tr('路径中不能有空段');
    case 'dot_segment':
      return tr('路径中不能出现 . 或 ..');
    case 'reserved':
      return tr('顶层保留目录（.trash/.sync/.control）不可授权');
    default:
      return tr('路径非法');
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
  const { t: translate } = useDashboardLocale();
  const [input, setInput] = useState('');
  const [hint, setHint] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const atLimit = paths.length >= MAX_PATHS_PER_RULE;

  const add = () => {
    const path = input.trim();
    if (!path) return;
    if (paths.includes(path)) {
      setHint(tr('该路径已在列表中'));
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
              aria-label={translate('移除路径 {1}', { 1: String(path) })}
              disabled={disabled}
              onClick={() => onChange(paths.filter((_, i) => i !== index))}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        {paths.length === 0 && <span className="text-xs text-muted-foreground">{translate('未配置路径')}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          value={input}
          placeholder={translate('添加路径（支持 * 和 **）')}
          aria-label={translate('添加路径')}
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
          aria-label={translate('浏览目录')}
          title={translate('浏览目录')}
          disabled={disabled || atLimit}
          onClick={() => setPickerOpen(true)}
        >
          <FolderOpen className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {translate('浏览…')}
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={disabled || atLimit || input.trim() === ''}
          onClick={add}
        >
          {translate('添加')}
        </Button>
      </div>
      {hint && (
        <p role="alert" className="text-xs text-destructive">
          {translate(hint)}
        </p>
      )}
      {atLimit && (
        <p className="text-xs text-status-waiting">
          {translate('每规则至多')} {MAX_PATHS_PER_RULE} {translate('条路径，已达上限。')}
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
  const { t: translate } = useDashboardLocale();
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
            <SelectTrigger className="w-[170px]" aria-label={translate('团队')}>
              <SelectValue placeholder={translate('团队')} />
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
            aria-label={translate('团队（自由输入）')}
            placeholder={translate('团队名（自由输入）')}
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
          <SelectTrigger className="w-[110px]" aria-label={translate('模式')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {modes.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {translate(modeLabel(mode))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto min-h-11 min-w-11 text-destructive hover:text-destructive"
          aria-label={translate('删除规则')}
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
              {issueText(issue, translate)}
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
  const { t: translate } = useDashboardLocale();
  const [draft, setDraft] = useState<WorkspaceAccess>(
    () => extractWorkspaceAccess(record) ?? { grants: [], restrictions: [] },
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');

  const grants = draft.grants ?? [];
  const restrictions = draft.restrictions ?? [];
  // 团队列表读不到时不做 unknown_team 判定（缓存不完整 ≠ 团队不存在）。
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
        toast.success(translate('工作区访问已保存'));
        onSaved();
        onOpenChange(false);
      } else {
        onSaved();
        setWarning(tr('已提交保存，但控制器未回读 workspaceAccess（旧版本不支持或新版本不回显），请核对控制器版本。'));
      }
    } catch (err) {
      const prefix = err instanceof ApiError && err.status === 403 ? translate('403 无权限：') : translate('保存失败：');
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
          <span className="text-xs font-semibold">{list === 'grants' ? translate('授予规则') : translate('限制规则')}</span>
          <span className="text-xs text-muted-foreground">
            {list === 'grants'
              ? translate('为非成员团队加授 files/** 访问')
              : translate('收窄默认范围（none = 撤销 / read = 降级）')}
          </span>
        </div>
        {rules.length === 0 && (
          <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            {translate('未配置（')}{list === 'grants' ? translate('继承默认') : translate('不收窄')}）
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
            {issueText(issue, translate)}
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
          {list === 'grants' ? translate('添加授予规则') : translate('添加限制规则')}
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
            {translate('工作区访问 ·')} {humanName}
          </DialogTitle>
          <DialogDescription>
            {translate('只修改 spec.workspaceAccess；路径必须在 files/ 下，支持 *（单段）与 **（多段），每规则至多')} {MAX_PATHS_PER_RULE} {translate('条。可手输或用「浏览…」选目录。保存后 re-GET 验证。')}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-3 overflow-y-auto py-1">
          {!canManage && (
            <p role="status" className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {translate('只读（403）：需要 L1 管理员权限才能修改工作区访问。')}
            </p>
          )}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
              {translate(error)}
            </p>
          )}
          {warning && (
            <p role="status" className="break-words rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {translate(warning)}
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
              <span className="text-xs font-semibold">{translate('默认访问')}</span>
              <Badge variant="outline" className="text-xs">{translate('读写 files/**')}</Badge>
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
                  {translate('无默认团队（无成员关系且未配置 accessibleTeams）')}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {translate('默认访问由成员关系派生，不写字段；限制规则优先于授予规则。')}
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
            {translate('取消')}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => void save()}
            disabled={!canManage || busy || issues.length > 0 || !dirty}
          >
            {busy ? translate('保存中…') : translate('保存')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
