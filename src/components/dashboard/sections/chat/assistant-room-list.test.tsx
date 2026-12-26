import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantRoomList } from './assistant-room-list';
import { TeamRoomList } from './team-room-list';
import type { RoomInfo } from './room-info';

afterEach(cleanup);
describe('Assistant private room picker', () => {
  it('shows only joined room counts and removes badges after a read update', () => {
    const rooms: RoomInfo[] = [
      { id: 'ops', name: '平台', type: 'manager', agentRole: 'operations', members: [], access: 'joined', unreadCount: 3 },
      { id: 'dm', name: '设计助手', type: 'manager', agentRole: 'leader', members: [], access: 'joined', unreadCount: 104 },
      { id: 'private', name: '研发助手', type: 'manager', agentRole: 'leader', members: [], access: 'not-joined', unreadCount: 7 },
    ];
    const props = { selectedRoomId: null, onSelectRoom: vi.fn() };
    const { rerender } = render(<AssistantRoomList rooms={rooms} {...props} />);
    expect(within(screen.getByRole('button', { name: /平台/ })).getByLabelText('3 条未读消息')).toHaveTextContent('3');
    expect(within(screen.getByRole('button', { name: /设计助手/ })).getByLabelText('104 条未读消息')).toHaveTextContent('99+');
    expect(screen.queryByLabelText('7 条未读消息')).toBeNull();
    rerender(<AssistantRoomList rooms={rooms.map(room => ({ ...room, unreadCount: 0 }))} {...props} />);
    expect(screen.queryByLabelText(/条未读消息/)).toBeNull();
  });

  it('uses the same badge on the matching team chat', () => {
    render(<TeamRoomList rooms={[
      { id: 'team', name: '设计', type: 'team', members: [], access: 'joined', unreadCount: 5 },
      { id: 'other', name: '研发', type: 'team', members: [], access: 'joined' },
    ]} selectedRoomId={null} onSelectRoom={vi.fn()} isLoading={false} attention={{}} />);
    expect(within(screen.getByRole('button', { name: /设计/ })).getByLabelText('5 条未读消息')).toBeVisible();
    expect(within(screen.getByRole('button', { name: /研发/ })).queryByLabelText(/未读/)).toBeNull();
  });

  it('separates AT and team assistants and requires confirmed room membership', () => {
    const choose = vi.fn();
    const rooms: RoomInfo[] = [
      { id: '!ops:test', name: 'AgentTeams助手', type: 'manager', agentRole: 'operations', workerName: 'manager', members: [], access: 'joined' },
      { id: '!leader:test', name: '设计团队助手', type: 'manager', agentRole: 'leader', members: [], access: 'not-joined' },
      { id: '!group:test', name: '设计团队群聊', type: 'team', members: [], access: 'joined' },
    ];
    render(<AssistantRoomList rooms={rooms} selectedRoomId="!ops:test" onSelectRoom={choose} />);
    const platform = within(screen.getByRole('region', { name: 'AgentTeams助手' }));
    const at = platform.getByRole('button', { name: 'AgentTeams助手' });
    expect(platform.queryByRole('heading')).toBeNull();
    expect(platform.getAllByText('AgentTeams助手')).toHaveLength(1);
    expect(within(at).getByTitle('AgentTeams助手')).toHaveClass('size-4');
    fireEvent.pointerEnter(at, { pointerType: 'mouse' });
    expect(choose).not.toHaveBeenCalled();
    fireEvent.click(at);
    expect(choose).toHaveBeenCalledWith('!ops:test');
    expect(screen.getByRole('button', { name: /设计团队助手/ })).toBeDisabled();
    expect(screen.getByText('尚未加入私聊，请联系团队管理员')).toBeInTheDocument();
    expect(screen.queryByText('设计团队群聊')).not.toBeInTheDocument();
  });

  it('explains unavailable assistant types without exposing private room identifiers', () => {
    render(<AssistantRoomList rooms={[]} selectedRoomId={null} onSelectRoom={vi.fn()} />);
    expect(screen.getByText('当前账号没有可用的 AgentTeams助手私聊。')).toBeInTheDocument();
    expect(screen.getByText('团队助手仅对你担任 Team Admin 的团队开放。')).toBeInTheDocument();
  });
});
