import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ArchivedRoomsDialog, TaskArchiveAction, RoomArchiveAction } from './room-archive';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MatrixRequestError } from '@/lib/matrix-api';
const mocks = vi.hoisted(() => ({ records: vi.fn(), save: vi.fn(), list: vi.fn(), status: vi.fn(), change: vi.fn(), remove: vi.fn() }));
vi.mock('@/hooks/use-room-archive', () => ({ useArchivedTaskRecords: mocks.records, useTaskRecordAction: () => ({mutateAsync:mocks.save}), useArchivedRooms: mocks.list, useRoomArchiveStatus: mocks.status, useSetRoomArchived: () => ({ mutate: mocks.change, mutateAsync: mocks.change }), useDeleteArchivedRoom: () => ({ mutate: mocks.remove, mutateAsync: mocks.remove }) }));
vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: (selector: (_state: { userId: string }) => unknown) => selector({ userId: '@me:test' }) }));
const room = { id: '!task:test', name: '任务', type: 'project' as const, members: [] };
function status(archived = false, canArchive = false, canDelete = false) {
  mocks.status.mockReturnValue({ data: { is_task_room: true, archived, can_archive: canArchive, can_delete: canDelete } });
}
beforeEach(() => { mocks.records.mockReturnValue({data: []}); mocks.list.mockReturnValue({ data: { rooms: [] }, isSuccess: true }); status(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.restoreAllMocks(); });
describe('Controller-authorized task room controls', () => {
  it('opens archived history as a read-only snapshot even with stale lifecycle rights', async () => {
    const record = { task_kind: 'history', task_id: 'legacy-a', team_id: 'alpha', title: '旧任务',
      legacy_status: 'active', can_archive: true, can_delete: true };
    mocks.records.mockReturnValue({ data: [record] });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...record, tasks: null })));
    render(<QueryClientProvider client={new QueryClient()}><ArchivedRoomsDialog onSelectRoom={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', {name: '归档任务'}));
    fireEvent.click(screen.getByRole('button', {name: /旧任务/}));
    expect(await screen.findByText(/原状态 active/)).toBeVisible();
    expect(screen.queryByRole('button', {name: /取消归档|删除/})).toBeNull();
  });

  function confirmArchive() {
    fireEvent.click(screen.getByRole('button', { name: '归档任务 示例任务' }));
    fireEvent.click(screen.getByRole('button', { name: '确认归档' }));
  }
  it('persists archive requests without a collaboration room', async () => {
    render(<TaskArchiveAction title="示例任务" record={{id:"cancelled",team:"alpha"}} resolveRooms={async () => []} />);
    for (let i = 0; i < 2; i++) {
      confirmArchive();
      await vi.waitFor(() => expect(screen.getByRole('button', { name: '归档任务 示例任务' })).toBeEnabled());
      expect(screen.queryByRole('alert')).toBeNull();
    }
    expect(mocks.save).toHaveBeenCalledWith({id:"cancelled",team:"alpha",action:"archive"});
    expect(mocks.change).not.toHaveBeenCalled();
  });
  it('skips a deleted room and still archives remaining rooms', async () => {
    mocks.change.mockRejectedValueOnce(new MatrixRequestError('gone', 'M_NOT_FOUND', 404));
    render(<TaskArchiveAction title="示例任务" resolveRooms={async () => ['!gone:test', '!existing:test']} />);
    confirmArchive();
    await vi.waitFor(() => expect(mocks.change).toHaveBeenCalledWith({ roomId: '!existing:test', archived: true }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it.each([['M_FORBIDDEN', 403], ['M_UNRECOGNIZED', 404], ['M_UNKNOWN', 500]] as const)(
    'keeps real archive errors visible for %s', async (code, status) => {
      mocks.change.mockRejectedValueOnce(new MatrixRequestError('request failed', code, status));
      render(<TaskArchiveAction title="示例任务" resolveRooms={async () => ['!one:test']} />);
      confirmArchive();
      expect(await screen.findByRole('alert')).toBeInTheDocument();
    });
  it('archives every execution room of a completed task without opening chat', async () => {
    render(<TaskArchiveAction title="示例任务" resolveRooms={async () => ['!one:test', '!two:test', '!one:test']} />);
    const trigger = screen.getByRole('button', { name: '归档任务 示例任务' });
    fireEvent.click(trigger);
    const confirmation = screen.getByRole('alertdialog', { name: '归档任务？' });
    expect(confirmation).toHaveTextContent('历史消息和产物会保留');
    expect(mocks.change).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认归档' }));
    await vi.waitFor(() => expect(mocks.change).toHaveBeenCalledTimes(2));
    expect(mocks.change).toHaveBeenCalledWith({ roomId: '!one:test', archived: true });
    expect(mocks.change).toHaveBeenCalledWith({ roomId: '!two:test', archived: true });
  });
  it('hides all lifecycle actions for an ineligible room', () => {
    mocks.status.mockReturnValue({ data: { is_task_room: false } });
    render(<RoomArchiveAction room={room} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('uses Controller capabilities rather than client role or room metadata guesses', () => {
    status(false, false, false);
    render(<RoomArchiveAction room={room} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('archives an authorized task with the artifact reminder', () => {
    status(false, true, false);
    render(<RoomArchiveAction room={room} />);
    fireEvent.click(screen.getByRole('button', { name: '归档' }));
    const confirmation = screen.getByRole('alertdialog', { name: '归档任务房间？' });
    expect(confirmation).toHaveTextContent('产物已同步到工作区');
    expect(mocks.change).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认归档' }));
    expect(mocks.change).toHaveBeenCalledWith({ roomId: room.id, archived: true });
  });
  it('lets an authorized Leader restore without offering deletion', () => {
    status(true, true, false);
    render(<RoomArchiveAction room={{ ...room, archived: true }} />);
    fireEvent.click(screen.getByRole('button', { name: '取消归档' }));
    expect(mocks.change).toHaveBeenCalledWith({ roomId: room.id, archived: false });
    expect(screen.queryByRole('button', { name: '删除房间' })).toBeNull();
  });
  it('requires confirmation before deleting a task authorized by Controller', () => {
    status(true, true, true);
    render(<RoomArchiveAction room={{ ...room, archived: true }} />);
    fireEvent.click(screen.getByRole('button', { name: '删除房间' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '取消' }));
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '删除房间' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '永久删除' }));
    expect(mocks.remove).toHaveBeenCalledWith(room.id);
  });
  it('submits team admin and human member account filters separately', () => {
    render(<ArchivedRoomsDialog onSelectRoom={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '归档任务' }));
    expect(screen.getByRole('heading', { name: '归档任务' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('按账号角色查询'), { target: { value: 'team_admin' } });
    fireEvent.change(screen.getByLabelText('Matrix 账号'), { target: { value: '@admin:test' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    expect(mocks.list).toHaveBeenLastCalledWith({ team_admin: '@admin:test' }, true);
    fireEvent.change(screen.getByLabelText('按账号角色查询'), { target: { value: 'human_member' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    expect(mocks.list).toHaveBeenLastCalledWith({ human_member: '@admin:test' }, true);
  });
  it('confirms bulk deletion only for authorized selections and retains failed rooms for retry', async () => {
    mocks.list.mockReturnValue({ isSuccess: true, data: { rooms: [
      { room_id: '!one:test', name: '任务一', can_delete: true },
      { room_id: '!read:test', name: '只读任务', can_delete: false },
      { room_id: '!two:test', name: '任务二', can_delete: true },
    ] } });
    mocks.remove.mockImplementation(async (roomId: string) => {
      if (roomId === '!two:test') throw new Error('暂时无法删除');
    });
    const openRoom = vi.fn();
    render(<ArchivedRoomsDialog onSelectRoom={openRoom} />);
    fireEvent.click(screen.getByRole('button', { name: '归档任务' }));
    expect(screen.queryByRole('checkbox', { name: '选择 只读任务' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '全选可删除任务' }));
    const trigger = screen.getByRole('button', { name: '批量删除（2）' });
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '取消' }));
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '永久删除' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('1 个任务房间删除失败');
    expect(mocks.remove.mock.calls).toEqual([['!one:test'], ['!two:test']]);
    expect(screen.getByRole('checkbox', { name: '选择 任务一' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '选择 任务二' })).toBeChecked();
    expect(openRoom).not.toHaveBeenCalled();
  });
  it('reports an unsupported deployment without pretending the list is empty', () => {
    mocks.list.mockReturnValue({ isError: true, error: new MatrixRequestError('not found', 'M_UNRECOGNIZED', 404) });
    render(<ArchivedRoomsDialog onSelectRoom={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '归档任务' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请升级 Controller 和 Matrix 服务');
  });
});
