'use client';

import { TaskHistoryPage } from '../task-history-page';
import { NativeSelect } from '@/components/ui/native-select';
import { useId, useState, type ReactElement } from 'react';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useArchivedTaskRecords, useTaskRecordAction, useArchivedRooms, useRoomArchiveStatus, useSetRoomArchived, useDeleteArchivedRoom } from '@/hooks/use-room-archive';
import { useMatrixStore } from '@/lib/matrix-store';
import { MatrixRequestError, type ArchivedRoomFilters } from '@/lib/matrix-api';
import type { RoomInfo } from './room-info';

export function archiveError(error: unknown): string {
  return error instanceof MatrixRequestError && error.status === 404
    ? '当前服务尚未支持任务房间归档，请升级 Controller 和 Matrix 服务。'
    : error instanceof Error ? error.message : '操作失败，请重试';
}

export function ArchivedRoomsDialog({ onSelectRoom }: { onSelectRoom: (_id: string) => void }) {
  const [open, setOpen] = useState(false);
  const userId = useMatrixStore(state => state.userId);
  const [role, setRole] = useState<'all' | 'team_admin' | 'human_member'>('all');
  const [account, setAccount] = useState('');
  const [filters, setFilters] = useState<ArchivedRoomFilters>({});
  const [reading, setReading] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const list = useArchivedRooms(filters, open);
  const remove = useDeleteArchivedRoom();
  const records = useArchivedTaskRecords(open && !Object.keys(filters).length);
  const recordAction = useTaskRecordAction();
  const entries = Object.keys(filters).length ? [] : records.data ?? [];
  const rooms = list.data?.rooms ?? [];
  const deletable = rooms.filter(room => room.can_delete).map(room => room.room_id);
  const selectedIds = deletable.filter(id => selected.includes(id));
  const allSelected = deletable.length > 0 && selectedIds.length === deletable.length;
  const changeOpen = (next: boolean) => {
    if (deleting) return;
    setOpen(next);
    if (!next) {
      setReading(undefined);
      setSelected([]);
      setDeleteError('');
    }
  };
  const deleteSelected = async () => {
    setDeleting(true);
    setDeleteError('');
    const failed: string[] = [];
    let reason = '';
    for (const id of selectedIds) {
      try {
        await remove.mutateAsync(id);
      } catch (error) {
        failed.push(id);
        reason ||= archiveError(error);
      }
    }
    setSelected(failed);
    setDeleting(false);
    if (failed.length) setDeleteError(`${failed.length} 个任务房间删除失败。 ${reason}`);
  };
  return <Dialog open={open} onOpenChange={changeOpen}>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Archive className="size-4" />归档任务</Button>
    <DialogContent className="max-h-[80dvh] overflow-y-auto">
      <DialogTitle>归档任务</DialogTitle>
      <DialogDescription>保留历史消息和附件。取消归档后可继续协作。</DialogDescription>
      <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        if (deleting) return;
        setSelected([]);
        setDeleteError('');
        setFilters(role === 'all' ? {} : { [role]: account.trim() || userId || '' });
      }}>
        <NativeSelect aria-label="按账号角色查询" value={role} disabled={deleting} onChange={event => setRole(event.target.value as typeof role)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <option value="all">我可访问的全部</option><option value="team_admin">团队管理员</option><option value="human_member">人类成员</option>
        </NativeSelect>
        {role !== 'all' && <Input className="min-w-0 flex-1 basis-40" aria-label="Matrix 账号" placeholder={userId ?? '@账号:服务器'} value={account} disabled={deleting} onChange={event => setAccount(event.target.value)} />}
        <Button type="submit" variant="secondary" size="sm" className="h-9" disabled={deleting}>查询</Button>
      </form>
      {list.isLoading && <p role="status">正在加载归档任务…</p>}
      {list.isError && <div role="alert">{archiveError(list.error)}<Button variant="ghost" size="sm" onClick={() => { void list.refetch(); }}>重试</Button></div>}
      {list.isSuccess && !records.isFetching && !records.isError && !entries.length && !list.data.rooms.length && <p className="text-sm text-muted-foreground">没有符合条件的归档任务</p>}
      {records.isError && <p role="alert">{archiveError(records.error)}</p>}
      {entries.map(t => {
        const key = t.team_id + '/' + t.task_id;
        if (t.task_kind === 'history') return <div key={key} className="space-y-2 rounded-lg border p-3">
          <button type="button" className="w-full text-left text-sm" aria-expanded={reading === key}
            onClick={() => setReading(reading === key ? undefined : key)}>
            <span className="block break-words font-medium">{t.title}</span>
            <span className="text-xs text-muted-foreground">{t.team_id} · 历史只读 · {t.legacy_status || '未知'}</span>
          </button>
          {reading === key && <TaskHistoryPage task={{
            teamId: t.team_id, runId: t.task_id, title: t.title, legacyStatus: t.legacy_status,
          }} />}
        </div>;
        const target = {id: t.task_id, team: t.team_id};
        return <div key={t.team_id + '/' + t.task_id} className="flex items-center gap-2 rounded-lg border p-3">
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={t.title}>{t.title}</p>
            <p className="text-xs text-muted-foreground">{t.team_id} · 未创建协作房间</p></div>
          {t.can_archive && <Button size="sm" variant="ghost" disabled={recordAction.isPending}
            onClick={() => recordAction.mutate({...target, action:'unarchive'})}>取消归档</Button>}
          {t.can_delete && <RoomActionConfirm title="永久删除任务？" description={`“${t.title}”及其任务文件将永久删除，来源会话不受影响。`}
            trigger={<Button size="sm" variant="ghost" className="text-destructive" disabled={recordAction.isPending}>删除</Button>}
            destructive action="永久删除" onConfirm={() => recordAction.mutate({...target,action:'delete'})} />}
        </div>;
      })}
      {recordAction.isError && <p role="alert" className="text-sm text-destructive">{archiveError(recordAction.error)}</p>}
      {deletable.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" aria-label="全选可删除任务" checked={allSelected} disabled={deleting} className="size-4 accent-primary"
            ref={input => { if (input) input.indeterminate = !allSelected && selectedIds.length > 0; }}
            onChange={event => setSelected(event.target.checked ? deletable : [])} />
          全选
        </label>
        <RoomActionConfirm
          trigger={<Button variant="outline" size="sm" className="text-destructive" disabled={deleting || !selectedIds.length}>
            <Trash2 className="size-4" />{deleting ? '删除中…' : `批量删除（${selectedIds.length}）`}
          </Button>}
          title={`永久删除 ${selectedIds.length} 个任务房间？`}
          description="所选房间的消息和关联任务文件将永久删除。"
          action="永久删除"
          destructive
          onConfirm={() => void deleteSelected()}
        />
      </div>}
      {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
      <div className="space-y-1">{rooms.map(room => {
        const name = room.name || '任务房间';
        return <div key={room.room_id} className="flex items-center">
          {room.can_delete && <input type="checkbox" aria-label={`选择 ${name}`} checked={selectedIds.includes(room.room_id)}
            className="size-4 shrink-0 accent-primary" disabled={deleting}
            onChange={event => setSelected(event.target.checked ? [...selected, room.room_id] : selected.filter(id => id !== room.room_id))} />}
          <Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start py-3 text-left" disabled={deleting} onClick={() => { changeOpen(false); onSelectRoom(room.room_id); }}>
            <Archive className="size-4 shrink-0" /><span className="min-w-0"><span className="block truncate">{name}</span><span className="block truncate text-xs text-muted-foreground">{room.room_meta?.teamName || room.room_id}</span></span>
          </Button>
        </div>;
      })}</div>
    </DialogContent>
  </Dialog>;
}

function RoomActionConfirm({ trigger, title, description, action, destructive, onConfirm }: {
  trigger: ReactElement;
  title: string;
  description: string;
  action: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const descriptionId = useId();

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent role="alertdialog" aria-labelledby={titleId} aria-describedby={descriptionId} side="top" align="end" sideOffset={8} collisionPadding={12}
      className="w-72 max-w-[calc(100vw-1.5rem)] space-y-3 rounded-xl shadow-lg"
      onClick={event => event.stopPropagation()}>
      <h3 id={titleId} className="text-sm font-semibold">{title}</h3>
      <p id={descriptionId} className="text-xs leading-5 text-muted-foreground">{description}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>取消</Button>
        <Button type="button" variant={destructive ? 'destructive' : 'default'} size="sm" onClick={() => {
          setOpen(false);
          onConfirm();
        }}>{action}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

export function TaskArchiveAction({ title, active = false, resolveRooms, record, onArchived }: { record?: {id: string; team?: string}; onArchived?: () => void; title: string; active?: boolean; resolveRooms: () => Promise<string[]> }) {
  const change = useSetRoomArchived();
  const save = useTaskRecordAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archive = async () => {
    setBusy(true);
    setError(null);
    try {
      const rooms = [...new Set(await resolveRooms())];
      if (!rooms.length) {
        if (!record) throw new Error('无法确定归档目标，请刷新任务后重试');
        await save.mutateAsync({...record, action: 'archive'});
      }
      let saved = false;
      for (const roomId of rooms) {
        try {
          await change.mutateAsync({ roomId, archived: true });
          saved = true;
        } catch (error) {
          // The room may have been removed since resolving the task.
          if (error instanceof MatrixRequestError && error.status === 404 && error.errcode === 'M_NOT_FOUND') continue;
          throw error;
        }
      }
      if (rooms.length && !saved) throw new Error('协作房间已不存在，请刷新任务列表');
      onArchived?.();
    } catch (error) {
      setError(archiveError(error));
    } finally {
      setBusy(false);
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-1" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" aria-label={`归档任务 ${title}`} title="归档任务，保留历史消息和产物" disabled={busy}><Archive className="size-3.5" />{busy ? '归档中…' : '归档'}</Button>}
      title="归档任务？"
      description={record ? '任务将移至「归档任务」，保留任务记录和产物，可随时恢复。' : `${active ? '任务仍在进行。' : ''}历史消息和产物会保留，所有成员将停止同步该任务的协作房间。`}
      action="确认归档"
      onConfirm={() => void archive()}
    />
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </span>;
}

export function RoomArchiveAction({ room }: { room: RoomInfo }) {
  const status = useRoomArchiveStatus(room.id);
  const change = useSetRoomArchived();
  const remove = useDeleteArchivedRoom();
  if (!status.data?.is_task_room) return null;
  const { archived, can_archive: canArchive, can_delete: canDelete } = status.data;
  const busy = change.isPending || remove.isPending;
  return <div className="flex items-center gap-1">
    {archived && <span className="whitespace-nowrap text-xs text-muted-foreground">已归档<span className="hidden lg:inline"> · 只读</span></span>}
    {canArchive && (archived
      ? <Button variant="ghost" size="sm" aria-label="取消归档" title="取消归档" disabled={busy} onClick={() => change.mutate({ roomId: room.id, archived: false })}><ArchiveRestore className="size-4" />取消归档</Button>
      : <RoomActionConfirm
        trigger={<Button variant="ghost" size="sm" aria-label="归档" title="归档" disabled={busy}><Archive className="size-4" />归档</Button>}
        title="归档任务房间？"
        description="归档后，所有成员将停止同步此房间。请确认任务已完成，且产物已同步到工作区。"
        action="确认归档"
        onConfirm={() => change.mutate({ roomId: room.id, archived: true })}
      />)}
    {archived && canDelete && <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" aria-label="删除房间" title="删除房间" disabled={busy}><Trash2 className="size-4" /><span className="hidden xl:inline">删除房间</span></Button>}
      title="永久删除房间？"
      description="房间消息和关联的任务文件将永久删除。需要保留的文件可以先保存到个人或团队文件区。"
      action="永久删除"
      destructive
      onConfirm={() => remove.mutate(room.id)}
    />}
    {(change.isError || remove.isError) && <span role="alert" className="text-xs text-destructive">{archiveError(change.error || remove.error)}</span>}
  </div>;
}
