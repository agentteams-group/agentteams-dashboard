import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import type { HumanResponse, ManagerResponse, TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import {
  buildRooms,
  extractMessagePreview,
  filterRooms,
  groupRoomsByType,
  sortRoomsByRecency,
} from './room-builders';
import type { RoomInfo } from './room-info';

const team = (overrides: Partial<TeamResponse> = {}): TeamResponse => ({
  name: 't1',
  teamName: 'T1',
  description: '',
  phase: 'Active',
  admin: null,
  humanMembers: [],
  leaderName: '',
  leaderHeartbeat: null,
  workerIdleTimeout: '30m',
  teamRoomID: '!team:matrix',
  leaderDMRoomID: '',
  leaderReady: true,
  readyWorkers: 0,
  totalWorkers: 0,
  message: '',
  workerNames: [],
  workerExposedPorts: {},
  ...overrides,
});

const worker = (overrides: Partial<WorkerResponse> = {}): WorkerResponse => ({
  name: 'w1',
  phase: 'Running',
  state: 'Running',
  runtime: 'openclaw',
  containerManaged: false,
  model: '',
  image: '',
  containerState: '',
  matrixUserID: '@w1:matrix',
  roomID: '!w1:matrix',
  message: '',
  team: 't1',
  role: '',
  ...overrides,
});

const manager = (overrides: Partial<ManagerResponse> = {}): ManagerResponse => ({
  name: 'm1',
  phase: 'Running',
  state: 'Running',
  model: 'gpt-4',
  runtime: 'openclaw',
  image: '',
  matrixUserID: '@m1:matrix',
  roomID: '!m1:matrix',
  version: '',
  message: '',
  welcomeSent: false,
  ...overrides,
});

const human = (overrides: Partial<HumanResponse> = {}): HumanResponse => ({
  name: 'admin',
  phase: 'Active',
  displayName: 'Admin',
  matrixUserID: '@admin:matrix',
  initialPassword: '',
  rooms: ['!admin-dm:matrix'],
  message: '',
  ...overrides,
});

const workflow = (overrides: Partial<WorkflowResponse> = {}): WorkflowResponse => ({
  project_id: 'project-1',
  title: '网站改版',
  status: 'active',
  nodes: [],
  edges: [],
  next: [],
  interrupts: [],
  ...overrides,
});

describe('buildRooms', () => {
  it('builds the Team Leader DM without access to the global managers list', () => {
    const rooms = buildRooms([], [team({ name: 'design', teamName: '设计团队', leaderName: 'design-leader', leaderDMRoomID: '!leader:test' })], undefined);
    expect(rooms.find((room) => room.id === '!leader:test')).toMatchObject({
      type: 'manager', agentRole: 'leader', parentTeam: 'design', name: '设计团队助手',
    });
  });

  it('keeps leader DM unique when the Manager resource references the same conversation', () => {
    const rooms = buildRooms([], [team({ leaderName: 'm1', leaderDMRoomID: '!leader:test' })], [manager({ leaderDMRoomID: '!leader:test' })]);
    expect(rooms.filter((room) => room.id === '!leader:test')).toHaveLength(1);
    expect(rooms.find((room) => room.id === '!leader:test')?.agentRole).toBe('leader');
  });

  it('resolves a Worker-based Leader identity for mentions, activity and workspace files', () => {
    const rooms = buildRooms([worker({ name: 'leader', matrixUserID: '@leader:test', runtime: 'qwenpaw' })], [team({ leaderName: 'leader', leaderDMRoomID: '!leader:test' })], undefined);
    expect(rooms.find((room) => room.id === '!leader:test')).toMatchObject({
      workerName: 'leader', matrixUserId: '@leader:test', workerMatrixUserIds: ['@leader:test'], runtime: 'qwenpaw',
    });
  });

  it('returns empty when no data', () => {
    expect(buildRooms(undefined, undefined, undefined)).toEqual([]);
  });

  it('builds team rooms', () => {
    const rooms = buildRooms(undefined, [team({ name: 'alpha', teamRoomID: '!t1:matrix' })], undefined);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].type).toBe('team');
    expect(rooms[0].parentTeam).toBe('alpha');
  });

  it('includes a separately registered Leader as a group execution target', () => {
    const workers = [worker(), worker({ name: 'lead', roomID: '!lead:test', matrixUserID: '@lead:test' })];
    const rooms = buildRooms(workers, [team({ leaderName: 'lead', workerNames: ['w1'] })], undefined);
    expect(rooms.find((room) => room.type === 'team')?.workerMatrixUserIds).toEqual(['@w1:matrix', '@lead:test']);
  });

  it('skips teams without teamRoomID', () => {
    const rooms = buildRooms(undefined, [team({ teamRoomID: '' })], undefined);
    expect(rooms).toEqual([]);
  });

  it('builds worker rooms with matrixUserID, phase and runtime', () => {
    const rooms = buildRooms(
      [worker({ name: 'w1', roomID: '!w:matrix', matrixUserID: '@w:matrix', runtime: 'qwenpaw' })],
      undefined,
      undefined,
    );
    expect(rooms).toHaveLength(1);
    expect(rooms[0].type).toBe('worker');
    expect(rooms[0].members).toEqual(['@w:matrix']);
    expect(rooms[0].runtime).toBe('qwenpaw');
    expect(rooms[0].phase).toBe('Running');
  });

  it('uses the identity display name for Worker chats and keeps their original identifiers', () => {
    const first = worker({ identity: '- **Name:** 月见·研究助手' });
    const second = worker({ name: 'w2', roomID: '!w2:matrix' });
    const meta = { [first.roomID]: { roomName: 'w1 房间' }, [second.roomID]: { roomName: 'Existing Matrix room' } };
    const rooms = buildRooms([first, second], undefined, undefined, meta);
    expect(rooms[0]).toMatchObject({ name: '月见·研究助手', id: first.roomID, workerName: first.name, matrixUserId: first.matrixUserID });
    expect(rooms[1]?.name).toBe('Existing Matrix room');
  });

  it('copies lastMessagePreview from room meta', () => {
    const rooms = buildRooms(
      [worker({ roomID: '!w:matrix' })],
      undefined,
      undefined,
      { '!w:matrix': { lastMessagePreview: '你好', lastMessageTs: 9 } },
    );
    expect(rooms[0].lastMessagePreview).toBe('你好');
    expect(rooms[0].lastMessageTs).toBe(9);
  });

  it('skips workers without roomID', () => {
    const rooms = buildRooms([worker({ roomID: '' })], undefined, undefined);
    expect(rooms).toEqual([]);
  });

  it('builds manager rooms', () => {
    const rooms = buildRooms(undefined, undefined, [manager({ name: 'm1' })]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].type).toBe('manager');
    expect(rooms[0].name).toBe('AgentTeams助手');
  });

  it('distinguishes named platform assistants when multiple Managers exist', () => {
    const rooms = buildRooms([], [], [
      manager({ name: 'default', roomID: '!default:matrix' }),
      manager({ name: 'second', roomID: '!second:matrix' }),
    ]);
    expect(rooms.map(room => room.name)).toEqual(['AgentTeams助手 · default', 'AgentTeams助手 · second']);
  });

  it('gives manager rooms a workerName so the files sidebar opens the manager workspace (#87)', () => {
    const rooms = buildRooms(undefined, undefined, [manager({ name: 'm1', runtime: 'openclaw' })]);
    expect(rooms[0].workerName).toBe('m1');
    expect(rooms[0].runtime).toBe('openclaw');
  });

  it('lists both manager roomID and leaderDMRoomID without dropping the admin DM', () => {
    const rooms = buildRooms(undefined, undefined, [
      manager({ name: 'default', roomID: '!admin-dm:matrix', leaderDMRoomID: '!leader-dm:matrix' }),
    ]);
    expect(rooms.map((r) => r.id)).toEqual(['!admin-dm:matrix', '!leader-dm:matrix']);
    expect(rooms.map((r) => r.name)).toEqual(['AgentTeams助手', 'default 对话']);
    expect(rooms.every((r) => r.type === 'manager')).toBe(true);
  });

  it('dedupes manager rooms when roomID and leaderDMRoomID are the same', () => {
    const rooms = buildRooms(undefined, undefined, [
      manager({ roomID: '!same:matrix', leaderDMRoomID: '!same:matrix' }),
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].id).toBe('!same:matrix');
  });

  it('displays the new assistant name for a retained room with the old default label', () => {
    const rooms = buildRooms(undefined, undefined, [
      manager({ roomID: '!admin:matrix', leaderDMRoomID: '!retained:matrix' }),
    ], { '!retained:matrix': { roomName: 'AT助手' } });
    expect(rooms.find(room => room.id === '!retained:matrix')?.name).toBe('AgentTeams助手');
  });

  it('keeps the platform assistant name consistent with the header', () => {
    const rooms = buildRooms(
      undefined,
      undefined,
      [manager({ name: 'default', roomID: '!sv0d:matrix' })],
      { '!sv0d:matrix': { roomName: 'Manager: default' } },
    );
    expect(rooms[0].name).toBe('AgentTeams助手');
  });

  it('builds human rooms from human.rooms', () => {
    const rooms = buildRooms(undefined, undefined, undefined, undefined, [
      human({ name: 'alice', displayName: 'Alice', rooms: ['!h1:matrix', '!h2:matrix'] }),
    ]);
    expect(rooms).toHaveLength(2);
    expect(rooms.map((r) => r.id)).toEqual(['!h1:matrix', '!h2:matrix']);
    expect(rooms.every((r) => r.type === 'human')).toBe(true);
    expect(rooms[0].name).toBe('Alice');
  });

  it('does not duplicate a human room that is already a manager room', () => {
    const rooms = buildRooms(
      undefined,
      undefined,
      [manager({ name: 'default', roomID: '!admin-dm:matrix' })],
      undefined,
      [human({ rooms: ['!admin-dm:matrix'] })],
    );
    expect(rooms.filter((r) => r.id === '!admin-dm:matrix')).toHaveLength(1);
    expect(rooms[0].type).toBe('manager');
  });

  it('combines all sources in order', () => {
    const rooms = buildRooms(
      [worker({ name: 'w' })],
      [team({ name: 't' })],
      [manager({ name: 'm' })],
      undefined,
      [human({ rooms: ['!h:matrix'] })],
    );
    expect(rooms.map((r) => r.type)).toEqual(['team', 'worker', 'manager', 'human']);
  });

  it('includes sync-only rooms (project rooms) as unknown', () => {
    const rooms = buildRooms(undefined, undefined, undefined, {
      '!proj:matrix': { roomName: '项目群', lastMessageTs: 123, unreadCount: 2 },
      '!noname:matrix': { lastMessageTs: 55 },
    });
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      id: '!proj:matrix',
      name: '项目群',
      type: 'unknown',
      lastMessageTs: 123,
      unreadCount: 2,
    });
  });

  it('does not duplicate resource rooms that carry a roomName', () => {
    const workers = [worker({ roomID: '!w1:matrix' })];
    const rooms = buildRooms(workers, undefined, undefined, {
      '!w1:matrix': { roomName: 'w1 房间' },
    });
    expect(rooms.filter((r) => r.id === '!w1:matrix')).toHaveLength(1);
    expect(rooms[0].type).toBe('worker');
    expect(rooms[0].name).toBe('w1 房间');
  });

  it('adds a project room from a workflow source_room_id without any Matrix room meta', () => {
    const rooms = buildRooms(undefined, undefined, undefined, undefined, undefined, [
      workflow({ source_room_id: '!proj:matrix', team_id: 'design' }),
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      id: '!proj:matrix',
      name: '网站改版',
      type: 'project',
      members: [],
      parentTeam: 'design',
      projectId: 'project-1',
      teamId: 'design',
    });
  });

  it('projects actual task execution rooms even when the origin is an external conversation', () => {
    const rooms = buildRooms(undefined, undefined, undefined, undefined, undefined, [
      workflow({ source_room_id: 'dingtalk-session', tasks_detail: [
        { task_id: 'task-1', room_id: '!execution:matrix' },
        { task_id: 'task-2', room_id: '!execution:matrix' },
        { task_id: 'task-3', room_id: '!another:matrix' },
      ] }),
    ]);
    expect(rooms.map(room => room.id)).toEqual(['!execution:matrix', '!another:matrix']);
    expect(rooms[0]).toMatchObject({ type: 'project', projectId: 'project-1' });
  });

  it('falls back to 项目 <id> when the workflow has no title', () => {
    const rooms = buildRooms(undefined, undefined, undefined, undefined, undefined, [
      workflow({ source_room_id: '!proj:matrix', title: '', project_id: 'p-42' }),
    ]);
    expect(rooms[0].name).toBe('项目 p-42');
  });

  it('keeps Matrix roomName over the workflow title and enriches meta', () => {
    const rooms = buildRooms(
      undefined,
      undefined,
      undefined,
      { '!proj:matrix': { roomName: '项目群 · 设计', lastMessageTs: 123, unreadCount: 2 } },
      undefined,
      [workflow({ source_room_id: '!proj:matrix' })],
    );
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      id: '!proj:matrix',
      name: '项目群 · 设计',
      type: 'project',
      lastMessageTs: 123,
      unreadCount: 2,
    });
  });

  it('dedupes workflows sharing the same source_room_id and skips empty ones', () => {
    const rooms = buildRooms(undefined, undefined, undefined, undefined, undefined, [
      workflow({ source_room_id: '!proj:matrix' }),
      workflow({ project_id: 'project-2', title: '二期', source_room_id: '!proj:matrix' }),
      workflow({ project_id: 'project-3', title: '无房间' }),
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ id: '!proj:matrix', name: '网站改版' });
  });

  it('never overwrites real team, worker or manager rooms with a workflow room', () => {
    const rooms = buildRooms(
      [worker({ roomID: '!w:matrix' })],
      [team({ name: 'alpha', teamRoomID: '!team:matrix' })],
      [manager({ name: 'default', roomID: '!ops:matrix' })],
      undefined,
      undefined,
      [
        workflow({ source_room_id: '!team:matrix', title: 'Workflow Team' }),
        workflow({ source_room_id: '!w:matrix', title: 'Workflow Worker' }),
        workflow({ source_room_id: '!ops:matrix', title: 'Workflow Manager' }),
      ],
    );
    expect(rooms.filter((r) => r.id === '!team:matrix')).toHaveLength(1);
    expect(rooms.find((r) => r.id === '!team:matrix')).toMatchObject({ type: 'team', name: 'alpha 团队房间' });
    expect(rooms.find((r) => r.id === '!w:matrix')).toMatchObject({ type: 'worker', name: 'w1 房间' });
    expect(rooms.find((r) => r.id === '!ops:matrix')).toMatchObject({ type: 'manager', name: 'AgentTeams助手' });
  });
});

describe('filterRooms', () => {
  const rooms: RoomInfo[] = [
    { id: '!a:matrix', name: 'Alpha Team', type: 'team', members: ['@alice:matrix'], parentTeam: 'alpha', phase: 'Active' },
    { id: '!b:matrix', name: 'Bob Worker', type: 'worker', members: ['@bob:matrix'], parentTeam: 'b', phase: 'Running' },
    { id: '!c:matrix', name: 'Charlie Manager', type: 'manager', members: ['@charlie:matrix'], matrixUserId: '@charlie:matrix', phase: 'Active' },
  ];

  it('returns all when filter empty', () => {
    expect(filterRooms(rooms, '')).toEqual(rooms);
  });

  it('matches by name case-insensitively', () => {
    expect(filterRooms(rooms, 'ALPHA')).toHaveLength(1);
  });

  it('matches by id', () => {
    expect(filterRooms(rooms, '!b:matrix')).toHaveLength(1);
  });

  it('matches by member', () => {
    expect(filterRooms(rooms, 'charlie')).toHaveLength(1);
  });

  it('matches by parentTeam and workerName', () => {
    const extra: RoomInfo[] = [
      { id: '!d:matrix', name: 'Manager: default', type: 'manager', members: [], workerName: 'default', parentTeam: 'ops' },
    ];
    expect(filterRooms(extra, 'default')).toHaveLength(1);
    expect(filterRooms(extra, 'ops')).toHaveLength(1);
    expect(filterRooms(extra, 'Manager')).toHaveLength(1);
  });

  it('returns empty for no match', () => {
    expect(filterRooms(rooms, 'zzz')).toEqual([]);
  });
});

describe('sortRoomsByRecency', () => {
  const make = (overrides: Partial<RoomInfo>): RoomInfo => ({
    id: overrides.id ?? '!r:m',
    name: overrides.name ?? 'r',
    type: overrides.type ?? 'team',
    members: overrides.members ?? [],
    ...overrides,
  });

  it('returns empty for empty input', () => {
    expect(sortRoomsByRecency([])).toEqual([]);
  });

  it('unread state does not float rooms above read rooms (time wins)', () => {
    const read = make({ id: 'a', name: 'A', lastMessageTs: 5000 });
    const unread = make({ id: 'b', name: 'B', lastMessageTs: 100, unreadCount: 1 });
    const out = sortRoomsByRecency([read, unread]);
    expect(out.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('unread highlight does not pin rooms above rooms without highlights', () => {
    const plain = make({ id: 'p', name: 'P', lastMessageTs: 5000, unreadCount: 5 });
    const highlight = make({ id: 'h', name: 'H', lastMessageTs: 100, unreadCount: 1, unreadHighlightCount: 1 });
    const out = sortRoomsByRecency([plain, highlight]);
    expect(out.map((r) => r.id)).toEqual(['p', 'h']);
  });

  it('sort by lastMessageTs desc, regardless of unread state', () => {
    const older = make({ id: 'o', name: 'O', lastMessageTs: 100 });
    const newer = make({ id: 'n', name: 'N', lastMessageTs: 200, unreadCount: 3 });
    const noTs = make({ id: 'x', name: 'X' });
    const out = sortRoomsByRecency([noTs, older, newer]);
    expect(out.map((r) => r.id)).toEqual(['n', 'o', 'x']);
  });

  it('clearing unread does not change a room position in the list', () => {
    const unread = make({ id: 'u', name: 'U', lastMessageTs: 100, unreadCount: 2 });
    const cleared = make({ id: 'u', name: 'U', lastMessageTs: 100 });
    const other = make({ id: 'o', name: 'O', lastMessageTs: 50 });
    expect(sortRoomsByRecency([unread, other]).map((r) => r.id)).toEqual(['u', 'o']);
    expect(sortRoomsByRecency([cleared, other]).map((r) => r.id)).toEqual(['u', 'o']);
  });

  it('ties on lastMessageTs break alphabetically', () => {
    const b = make({ id: 'b', name: 'Beta', lastMessageTs: 100 });
    const a = make({ id: 'a', name: 'Alpha', lastMessageTs: 100 });
    const out = sortRoomsByRecency([b, a]);
    expect(out.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('is idempotent under random room metadata (property test)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.uuid(),
            name: fc.string({ minLength: 1 }),
            lastMessageTs: fc.option(fc.integer({ min: 0, max: 1e12 }), { nil: undefined }),
            unreadCount: fc.option(fc.integer({ min: 0, max: 100 }), { nil: undefined }),
            unreadHighlightCount: fc.option(fc.integer({ min: 0, max: 100 }), { nil: undefined }),
          }),
        ),
        (rooms) => {
          const source = rooms.map((r) => make({ ...r, type: 'team' as const }));
          const once = sortRoomsByRecency(source);
          const twice = sortRoomsByRecency(once);
          expect(once.map((r) => r.id)).toEqual(twice.map((r) => r.id));
          expect(source).not.toBe(once);
        },
      ),
    );
  });

  it('does not mutate input array', () => {
    const a = make({ id: 'a', name: 'A', lastMessageTs: 100 });
    const b = make({ id: 'b', name: 'B', lastMessageTs: 200 });
    const input = [a, b];
    sortRoomsByRecency(input);
    expect(input).toEqual([a, b]);
  });
});

describe('groupRoomsByType', () => {
  const make = (overrides: Partial<RoomInfo>): RoomInfo => ({
    id: overrides.id ?? '!r:m',
    name: overrides.name ?? 'r',
    type: overrides.type ?? 'team',
    members: overrides.members ?? [],
    ...overrides,
  });

  it('groups in team → worker → manager order and skips empty types', () => {
    const rooms = [
      make({ id: 'w', name: 'W', type: 'worker' }),
      make({ id: 't', name: 'T', type: 'team' }),
      make({ id: 'm', name: 'M', type: 'manager' }),
    ];
    expect(groupRoomsByType(rooms).map((g) => g.type)).toEqual(['team', 'worker', 'manager']);
    expect(groupRoomsByType(rooms).map((g) => g.label)).toEqual(['团队', 'Agent', 'Manager']);
  });

  it('keeps recency order inside a group', () => {
    const rooms = [
      make({ id: 'w2', name: 'W2', type: 'worker' }),
      make({ id: 'w1', name: 'W1', type: 'worker' }),
    ];
    expect(groupRoomsByType(rooms)[0].rooms.map((r) => r.id)).toEqual(['w2', 'w1']);
  });

  it('groups project rooms right after teams under a 项目 label', () => {
    const rooms = [
      make({ id: 'p', name: 'P', type: 'project' }),
      make({ id: 'w', name: 'W', type: 'worker' }),
      make({ id: 't', name: 'T', type: 'team' }),
    ];
    expect(groupRoomsByType(rooms).map((g) => g.type)).toEqual(['team', 'project', 'worker']);
    expect(groupRoomsByType(rooms).map((g) => g.label)).toEqual(['团队', '项目', 'Agent']);
  });
});

describe('extractMessagePreview', () => {
  it('flattens text and truncates at 72 chars', () => {
    expect(extractMessagePreview({ type: 'm.room.message', content: { msgtype: 'm.text', body: 'hello\nworld' } })).toBe(
      'hello world',
    );
    const long = 'x'.repeat(80);
    expect(extractMessagePreview({ type: 'm.room.message', content: { msgtype: 'm.text', body: long } })).toBe(
      `${'x'.repeat(72)}…`,
    );
  });

  it('maps media msgtypes and ignores non-message events', () => {
    expect(extractMessagePreview({ type: 'm.room.message', content: { msgtype: 'm.image' } })).toBe('[图片]');
    expect(extractMessagePreview({ type: 'm.room.message', content: { msgtype: 'm.file' } })).toBe('[文件]');
    expect(extractMessagePreview({ type: 'm.room.member', content: { body: 'join' } })).toBeUndefined();
    expect(extractMessagePreview({ type: 'm.room.message', content: { msgtype: 'm.text', body: '   ' } })).toBeUndefined();
  });
});
