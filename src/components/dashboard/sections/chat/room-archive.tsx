'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { NativeSelect } from '@/components/ui/native-select';
import { useId, useState, type ReactElement } from 'react';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useArchivedRooms, useRoomArchiveStatus, useSetRoomArchived, useDeleteArchivedRoom } from '@/hooks/use-room-archive';
import { useMatrixStore } from '@/lib/matrix-store';
import { MatrixRequestError, type ArchivedRoomFilters } from '@/lib/matrix-api';
import type { RoomInfo } from './room-info';

export function archiveError(error: unknown): string {
  return error instanceof MatrixRequestError && error.status === 404
    ? tr('当前服务尚未支持任务房间归档，请升级 Controller 和 Matrix 服务。')
    : error instanceof Error ? error.message : tr('操作失败，请重试');
}

export function ArchivedRoomsDialog({ onSelectRoom }: { onSelectRoom: (_id: string) => void }) {
  const { t: translate } = useDashboardLocale();
  const [open, setOpen] = useState(false);
  const userId = useMatrixStore(state => state.userId);
  const [role, setRole] = useState<'all' | 'team_admin' | 'human_member'>('all');
  const [account, setAccount] = useState('');
  const [filters, setFilters] = useState<ArchivedRoomFilters>({});
  const list = useArchivedRooms(filters, open);
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Archive className="size-4" />{translate('归档任务')}</Button>
    <DialogContent className="max-h-[80dvh] overflow-y-auto">
      <DialogTitle>{translate('归档任务')}</DialogTitle>
      <DialogDescription>{translate('保留历史消息和附件。取消归档后可继续协作。')}</DialogDescription>
      <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); setFilters(role === 'all' ? {} : { [role]: account.trim() || userId || '' }); }}>
        <NativeSelect aria-label={translate('按账号角色查询')} value={role} onChange={event => setRole(event.target.value as typeof role)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <option value="all">{translate('我可访问的全部')}</option><option value="team_admin">{translate('团队管理员')}</option><option value="human_member">{translate('人类成员')}</option>
        </NativeSelect>
        {role !== 'all' && <Input className="min-w-0 flex-1 basis-40" aria-label={translate('Matrix 账号')} placeholder={userId ?? translate('@账号:服务器')} value={account} onChange={event => setAccount(event.target.value)} />}
        <Button type="submit" variant="secondary" size="sm" className="h-9">{translate('查询')}</Button>
      </form>
      {list.isLoading && <p role="status">{translate('正在加载归档任务…')}</p>}
      {list.isError && <div role="alert">{archiveError(list.error)}<Button variant="ghost" size="sm" onClick={() => { void list.refetch(); }}>{translate('重试')}</Button></div>}
      {list.isSuccess && !list.data.rooms.length && <p className="text-sm text-muted-foreground">{translate('没有符合条件的归档任务')}</p>}
      <div className="space-y-1">{list.data?.rooms.map(room => <Button key={room.room_id} variant="ghost" className="h-auto w-full justify-start py-3 text-left" onClick={() => { setOpen(false); onSelectRoom(room.room_id); }}>
        <Archive className="size-4 shrink-0" /><span className="min-w-0"><span className="block truncate">{room.name || translate('任务房间')}</span><span className="block truncate text-xs text-muted-foreground">{room.room_meta?.teamName || room.room_id}</span></span>
      </Button>)}</div>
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
  const { t: translate } = useDashboardLocale();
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
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>{translate('取消')}</Button>
        <Button type="button" variant={destructive ? 'destructive' : 'default'} size="sm" onClick={() => {
          setOpen(false);
          onConfirm();
        }}>{translate(action)}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

export function TaskArchiveAction({ title, active = false, resolveRooms }: { title: string; active?: boolean; resolveRooms: () => Promise<string[]> }) {
  const { t: translate } = useDashboardLocale();
  const change = useSetRoomArchived();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archive = async () => {
    setBusy(true);
    setError(null);
    try {
      const rooms = [...new Set(await resolveRooms())];
      if (!rooms.length) throw new Error(tr('协作房间尚未创建，无法归档'));
      for (const roomId of rooms) await change.mutateAsync({ roomId, archived: true });
    } catch (error) {
      setError(archiveError(error));
    } finally {
      setBusy(false);
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-1" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" aria-label={translate('归档任务 {1}', { 1: String(title) })} title={translate('归档任务，保留历史消息和产物')} disabled={busy}><Archive className="size-3.5" />{busy ? translate('归档中…') : translate('归档')}</Button>}
      title={translate('归档任务？')}
      description={translate('{1}历史消息和产物会保留，所有成员将停止同步该任务的协作房间。', { 1: String(active ? translate('任务仍在进行。') : '') })}
      action={tr('确认归档')}
      onConfirm={() => void archive()}
    />
    {error && <span role="alert" className="text-xs text-destructive">{translate(error)}</span>}
  </span>;
}

export function RoomArchiveAction({ room }: { room: RoomInfo }) {
  const { t: translate } = useDashboardLocale();
  const status = useRoomArchiveStatus(room.id);
  const change = useSetRoomArchived();
  const remove = useDeleteArchivedRoom();
  if (!status.data?.is_task_room) return null;
  const { archived, can_archive: canArchive, can_delete: canDelete } = status.data;
  const busy = change.isPending || remove.isPending;
  return <div className="flex items-center gap-1">
    {archived && <span className="whitespace-nowrap text-xs text-muted-foreground">{translate('已归档')}<span className="hidden lg:inline"> {translate('· 只读')}</span></span>}
    {canArchive && (archived
      ? <Button variant="ghost" size="sm" aria-label={translate('取消归档')} title={translate('取消归档')} disabled={busy} onClick={() => change.mutate({ roomId: room.id, archived: false })}><ArchiveRestore className="size-4" />{translate('取消归档')}</Button>
      : <RoomActionConfirm
        trigger={<Button variant="ghost" size="sm" aria-label={translate('归档')} title={translate('归档')} disabled={busy}><Archive className="size-4" />{translate('归档')}</Button>}
        title={translate('归档任务房间？')}
        description={translate('归档后，所有成员将停止同步此房间。请确认任务已完成，且产物已同步到工作区。')}
        action={tr('确认归档')}
        onConfirm={() => change.mutate({ roomId: room.id, archived: true })}
      />)}
    {archived && canDelete && <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" aria-label={translate('删除房间')} title={translate('删除房间')} disabled={busy}><Trash2 className="size-4" /><span className="hidden xl:inline">{translate('删除房间')}</span></Button>}
      title={translate('永久删除房间？')}
      description={translate('房间消息和关联的任务文件将永久删除。需要保留的文件可以先保存到个人或团队文件区。')}
      action={translate('永久删除')}
      destructive
      onConfirm={() => remove.mutate(room.id)}
    />}
    {(change.isError || remove.isError) && <span role="alert" className="text-xs text-destructive">{archiveError(change.error || remove.error)}</span>}
  </div>;
}
