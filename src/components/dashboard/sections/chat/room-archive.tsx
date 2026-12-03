'use client';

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
import { $t } from '@/lib/i18n';

export function archiveError(error: unknown): string {
  return error instanceof MatrixRequestError && error.status === 404
    ? $t('components.dashboard.sections.chat.room-archive.archiveError.1')
    : error instanceof Error ? error.message : $t('components.dashboard.sections.chat.room-archive.archiveError.2');
}

export function ArchivedRoomsDialog({ onSelectRoom }: { onSelectRoom: (_id: string) => void }) {
  const [open, setOpen] = useState(false);
  const userId = useMatrixStore(state => state.userId);
  const [role, setRole] = useState<'all' | 'team_admin' | 'human_member'>('all');
  const [account, setAccount] = useState('');
  const [filters, setFilters] = useState<ArchivedRoomFilters>({});
  const list = useArchivedRooms(filters, open);
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Archive className="size-4" />{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.1')}</Button>
    <DialogContent className="max-h-[80dvh] overflow-y-auto">
      <DialogTitle>{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.2')}</DialogTitle>
      <DialogDescription>{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.3')}</DialogDescription>
      <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); setFilters(role === 'all' ? {} : { [role]: account.trim() || userId || '' }); }}>
        <NativeSelect aria-label={$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.4')} value={role} onChange={event => setRole(event.target.value as typeof role)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <option value="all">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.5')}</option><option value="team_admin">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.6')}</option><option value="human_member">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.7')}</option>
        </NativeSelect>
        {role !== 'all' && <Input className="min-w-0 flex-1 basis-40" aria-label={$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.8')} placeholder={userId ?? $t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.9')} value={account} onChange={event => setAccount(event.target.value)} />}
        <Button type="submit" variant="secondary" size="sm" className="h-9">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.10')}</Button>
      </form>
      {list.isLoading && <p role="status">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.11')}</p>}
      {list.isError && <div role="alert">{archiveError(list.error)}<Button variant="ghost" size="sm" onClick={() => { void list.refetch(); }}>{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.12')}</Button></div>}
      {list.isSuccess && !list.data.rooms.length && <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.13')}</p>}
      <div className="space-y-1">{list.data?.rooms.map(room => <Button key={room.room_id} variant="ghost" className="h-auto w-full justify-start py-3 text-left" onClick={() => { setOpen(false); onSelectRoom(room.room_id); }}>
        <Archive className="size-4 shrink-0" /><span className="min-w-0"><span className="block truncate">{room.name || $t('components.dashboard.sections.chat.room-archive.ArchivedRoomsDialog.14')}</span><span className="block truncate text-xs text-muted-foreground">{room.room_meta?.teamName || room.room_id}</span></span>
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
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>{$t('components.dashboard.sections.chat.room-archive.RoomActionConfirm.1')}</Button>
        <Button type="button" variant={destructive ? 'destructive' : 'default'} size="sm" onClick={() => {
          setOpen(false);
          onConfirm();
        }}>{action}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

export function TaskArchiveAction({ title, active = false, resolveRooms }: { title: string; active?: boolean; resolveRooms: () => Promise<string[]> }) {
  const change = useSetRoomArchived();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archive = async () => {
    setBusy(true);
    setError(null);
    try {
      const rooms = [...new Set(await resolveRooms())];
      if (!rooms.length) throw new Error($t('components.dashboard.sections.chat.room-archive.archive.1'));
      for (const roomId of rooms) await change.mutateAsync({ roomId, archived: true });
    } catch (error) {
      setError(archiveError(error));
    } finally {
      setBusy(false);
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-1" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" aria-label={$t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.1', title)} title={$t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.2')} disabled={busy}><Archive className="size-3.5" />{busy ? $t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.3') : $t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.4')}</Button>}
      title={$t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.5')}
      description={$t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.7', active ? $t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.6') : '')}
      action={$t('components.dashboard.sections.chat.room-archive.TaskArchiveAction.8')}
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
    {archived && <span className="whitespace-nowrap text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.1')}<span className="hidden lg:inline">{$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.2')}</span></span>}
    {canArchive && (archived
      ? <Button variant="ghost" size="sm" aria-label={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.3')} title={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.4')} disabled={busy} onClick={() => change.mutate({ roomId: room.id, archived: false })}><ArchiveRestore className="size-4" />{$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.5')}</Button>
      : <RoomActionConfirm
        trigger={<Button variant="ghost" size="sm" aria-label={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.6')} title={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.7')} disabled={busy}><Archive className="size-4" />{$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.8')}</Button>}
        title={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.9')}
        description={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.10')}
        action={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.11')}
        onConfirm={() => change.mutate({ roomId: room.id, archived: true })}
      />)}
    {archived && canDelete && <RoomActionConfirm
      trigger={<Button variant="ghost" size="sm" aria-label={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.12')} title={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.13')} disabled={busy}><Trash2 className="size-4" /><span className="hidden xl:inline">{$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.14')}</span></Button>}
      title={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.15')}
      description={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.16')}
      action={$t('components.dashboard.sections.chat.room-archive.RoomArchiveAction.17')}
      destructive
      onConfirm={() => remove.mutate(room.id)}
    />}
    {(change.isError || remove.isError) && <span role="alert" className="text-xs text-destructive">{archiveError(change.error || remove.error)}</span>}
  </div>;
}
