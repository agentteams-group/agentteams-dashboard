import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardTask } from '@/hooks/use-task-board';
import { useContext, useState, type ReactNode } from 'react';
import { RoomActivityContext } from '../shared/room-activity-context';
import Development from './index';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/use-chat-room-access', () => ({
  useChatRoomAccess: () => ({ state: 'joined', joinedRooms: ['!joined:test'] }),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({ useWorkers: () => ({}) }));
vi.mock('@/hooks/use-agentteams-managers', () => ({ useManagers: () => ({}) }));
vi.mock('@/lib/open-chat-room', () => ({ openChatRoom: vi.fn() }));
vi.mock('../../chat/ChatStore', () => ({ ChatProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('../../chat/ChatPanel', () => ({
  ChatPanel() {
    const activity = useContext(RoomActivityContext);
    const [draft, setDraft] = useState('');
    const [action, setAction] = useState('');
    // Deliberately allocate both arrays on every render, including parent updates.
    return <>
      <input aria-label="输入消息" value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="button" onClick={() => setAction('选择文件')}>上传</button>
      <button type="button" onClick={() => setAction('查看目录')}>文件夹</button>
      <output>{action}</output>
      {activity?.renderActivity([], ['@dev:test'], 1234)}
    </>;
  },
}));
vi.mock('../../task-node-artifacts', () => ({ useNodeFiles: () => ({ files: [], queries: [] }) }));
vi.mock('../../task-detail-sheet', () => ({ StatusBadge: () => null, TASK_STATUS_COLUMNS: [] }));
vi.mock('../../../account-avatar', () => ({ AccountAvatar: () => null }));
vi.mock('../../chat/collapsible-text', () => ({ CollapsibleText: () => null }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function workbench(runId: string, roomId?: string) {
  const task = { runId, teamId: 'team', title: runId, status: 'completed', assignedTo: 'dev' } as BoardTask;
  return <Development roomId={roomId} task={task} plan={[]} reviewers={[]} onClose={() => {}} />;
}

it('loads one snapshot without chat and restores the room hint on task change with no data', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    version: 1, taskId: 'one', repositories: [{
      repo: 'org/web', base: 'main', branch: 'feat/web', head: 'abcdef0', status: 'candidate',
      files: [{ path: 'src/index.ts', additions: 1, deletions: 0 }],
    }],
  })).mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  const page = render(workbench('one'));
  expect(await screen.findByText('feat/web')).toBeTruthy();
  expect(screen.getByText('feat/web')).toBeTruthy();
  expect(screen.getByText('index.ts')).toBeTruthy();
  expect(screen.queryByText('等待任务房间连接')).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  await act(async () => { page.rerender(workbench('two')); });
  expect(screen.queryByText('feat/web')).toBeNull();
  expect(screen.getByText('等待分支上报')).toBeTruthy();
  fireEvent.click(screen.getByText('编辑动态'));
  expect(screen.getByText('等待任务房间连接')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
});

it('keeps joined chat interactive with fresh timeline arrays and a single snapshot request', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({
    version: 1, taskId: 'one', repositories: [{
      repo: 'org/web', base: 'main', branch: 'feat/web', head: 'abcdef0', status: 'local',
      files: [{ path: 'src/index.ts', additions: 1, deletions: 0 }],
    }],
  }));
  vi.stubGlobal('fetch', request);
  const page = render(workbench('one', '!joined:test'));
  const input = screen.getByLabelText('输入消息') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '草稿' } });
  expect(await screen.findByText('index.ts')).toBeTruthy();
  fireEvent.click(screen.getByText('上传'));
  expect(screen.getByText('选择文件')).toBeTruthy();
  fireEvent.click(screen.getByText('编辑动态'));
  expect(screen.getByText('等待文件编辑事件')).toBeTruthy();
  fireEvent.change(input, { target: { value: '继续输入' } });
  page.rerender(workbench('one', '!joined:test'));
  fireEvent.click(screen.getByText('文件夹'));
  expect(screen.getByText('查看目录')).toBeTruthy();
  fireEvent.click(screen.getByText('文件变更'));
  expect(screen.queryByText('等待文件编辑事件')).toBeNull();
  expect(screen.getByText('index.ts')).toBeTruthy();
  expect(screen.getByLabelText('输入消息')).toBe(input);
  expect(input.value).toBe('继续输入');
  expect(request).toHaveBeenCalledOnce();
});

it('allows switching to the joined feed when no snapshot exists', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  await act(async () => { render(workbench('one', '!joined:test')); });
  expect(screen.getByText('等待分支上报')).toBeTruthy();
  fireEvent.click(screen.getByText('编辑动态'));
  expect(screen.getByText('等待文件编辑事件')).toBeTruthy();
});

it('keeps both sidebars, branch, scroll position, details and draft across all three views', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('prefix=')
    ? Response.json({ objects: [] })
    : Response.json({ version: 1, taskId: 'one', repositories: [{
        repo: 'org/web', base: 'main', branch: 'feat/web', head: 'abcdef0', status: 'local',
        files: [{ path: 'src/index.ts', additions: 1, deletions: 0 }],
      }] })));
  const task = { runId: 'one', teamId: 'team', title: '任务', status: 'in_progress', assignedTo: 'dev' } as BoardTask;
  render(<QueryClientProvider client={new QueryClient()}><Development task={task} roomId="!joined:test"
    plan={[{ ...task, runId: 'child', title: '子任务' }]} reviewers={[]} onClose={() => {}} /></QueryClientProvider>);
  const branch = await screen.findByText('feat/web');
  const sidebar = branch.closest('aside')!;
  const details = sidebar.querySelector('details')!;
  details.open = true;
  sidebar.scrollTop = 61;
  const input = screen.getByLabelText('输入消息') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '草稿' } });
  for (const tab of ['编辑动态', '研发产物', '文件变更']) {
    fireEvent.click(screen.getByRole('button', { name: tab }));
    expect(screen.getByText('feat/web')).toBe(branch);
    expect(sidebar.scrollTop).toBe(61);
    expect(details.open && details.isConnected).toBe(true);
    expect(screen.getByLabelText('输入消息')).toBe(input);
    expect(input.value).toBe('草稿');
  }
});
