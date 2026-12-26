import { expect, it } from 'vitest';
import { activeWorkers, taskCalls, type WritePreview } from './task-activity';

const sender = '@agent:local';
function message(...blocks: unknown[]) {
  return { sender, event_id: 'id', origin_server_ts: 100, type: 'm.room.message',
    content: { 'org.agentteams.run': { version: '1', run_id: 'run', blocks } } };
}
const call = { type: 'tool_call', tool_name: 'tool', tool_call_id: 'one', status: 'running', started_at: 100,
  arguments: { command: 'private' } };
const done = { ...call, status: 'succeeded', finished_at: 230, result: 'private' };

it('shows a command only after a confirmed file change and never treats stdout as code', () => {
  const previews = new Map<string, WritePreview>();
  const shell = { ...done, tool_name: 'execute_command', arguments: { command: 'run.sh' } };
  expect(taskCalls([message(shell)], [sender], previews)[0].file).toBeUndefined();
  expect(previews.size).toBe(0);
  const [write] = taskCalls([message({ ...shell, file_activity: { path: 'a.py' },
    additional_files: [{ path: 'b.py' }] })], [sender], previews);
  expect(previews.get(write.id)).toEqual({ command: true, text: 'run.sh' });
  expect(previews.get(write.id + '/0')).toEqual(previews.get(write.id));
});

it('matches the native patch to the reported path and keeps delivery separate from writes', () => {
  const previews = new Map<string, WritePreview>();
  const [edit] = taskCalls([message({ ...done, file_activity: { path: 'src/mod.py' },
    arguments: { changes: [{ path: '/other.py', diff: 'unrelated' }, { path: '/repo/src/mod.py', diff: '+pass' }] } })],
  [sender], previews);
  expect(previews.get(edit.id)).toEqual({ text: '+pass' });
  const args = { action: 'submit', taskId: 'exec-id', files: ['mod.py'] };
  const [receipt] = taskCalls([message({ ...done, tool_name: 'teamharness.task', arguments: args })], [sender]);
  expect(receipt.submission).toEqual({ taskId: 'exec-id', paths: ['mod.py'] });
  expect(receipt.file).toBeUndefined();
  expect(taskCalls([message({ ...call, arguments: args })], [sender])[0].submission).toBeUndefined();
});

it('uses bounded line layout for truncated writes and never previews raw tool output', () => {
  const previews = new Map<string, WritePreview>();
  const file = { path: 'notes.txt', line_count: 3, line_widths: [1, 0, 3] };
  const activity = (file_activity: typeof file) => taskCalls([message({ ...done, file_activity,
    arguments: { preview: 'private', truncated: true } })], [sender], previews)[0];
  activity({ ...file, line_widths: [-1] });
  expect(previews.size).toBe(0);
  const edit = activity(file);
  expect(previews.get(edit.id)).toEqual({ widths: [1, 0, 3], count: 3 });
  expect(JSON.stringify(edit)).not.toContain('private');
});

it('keeps checkout context across Matrix edits in either order and isolates identical IDs by worker', () => {
  const file = { path: 'src/login.ts', workspace: 'web', branch: 'feat/login', base_branch: 'origin/main' };
  const start = message({ ...call, tool_name: 'edit_file', file_activity: file, arguments: { new_text: 'updated' } });
  const other = { ...start, sender: '@bob:local', event_id: 'other' };
  const finish = { ...message(), event_id: 'finish', content: {
    'm.relates_to': { rel_type: 'm.replace', event_id: start.event_id },
    'm.new_content': message({ ...done, tool_name: 'edit_file', arguments: { path: 'login.ts' } }).content,
  } };
  for (const events of [[start, other, finish], [finish, other, start]]) {
    const previews = new Map<string, WritePreview>();
    const calls = taskCalls(events, [sender, other.sender], previews);
    expect(previews.get(calls[1].id)).toEqual({ text: 'updated' });
    expect(calls).toMatchObject([
      { sender: other.sender, status: 'running', file },
      { sender, status: 'succeeded', file, finish: 230 },
    ]);
  }
});

it('projects bounded checkout metadata and only native file arguments on older workers', () => {
  const file = { path: 'src/login.ts', workspace: 'web', branch: 'feat/login' };
  const [edit] = taskCalls([message({ ...done, file_activity: file }), message(call)], [sender]);
  expect(edit.file).toEqual(file);
  const args = { file_path: '/home/dev/token.ts', content: 'private' };
  const activity = (tool_name: string) => taskCalls([message({ ...call, tool_name, arguments: args })], [sender])[0];
  expect(activity('write_file').file?.path).toBe('token.ts');
  expect(activity('read_file').file).toBeUndefined();
  expect(activity('bash').file).toBeUndefined();
  expect(JSON.stringify(activity('edit_file'))).not.toMatch(/private|home/);
});

it('keeps multi-file changes on one native tool call and rejects unsafe secondary paths', () => {
  const [edit] = taskCalls([message({ ...done, tool_name: 'apply_patch',
    file_activity: { path: 'src/feature.ts', branch: 'dev' },
    additional_files: [{ path: 'tests/feature.ts' }, { path: '../outside' }, null],
  })], [sender]);
  expect(edit.additionalFiles?.map(file => file.path)).toEqual(['tests/feature.ts']);
});

it('uses only roster members and explicit, timed tool events', () => {
  expect(taskCalls([message(call)], [])).toEqual([]);
  expect(taskCalls([message({ ...call, timing_estimated: true }, { ...done, finished_at: 20 },
    { ...call, status: 'unknown' }, { ...call, type: 'text' })], [sender])).toEqual([]);
});

it('merges repeated updates out of order and never copies arguments or results', () => {
  const result = taskCalls([message(done), message(call), message(done)], [sender]);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ status: 'succeeded', start: 100, finish: 230 });
  expect(JSON.stringify(result)).not.toContain('private');
});

it('drops an unfinished call after a terminal run event but keeps recorded failures', () => {
  expect(taskCalls([message({ type: 'end' }), message(call)], [sender])).toEqual([]);
  expect(taskCalls([message(call), message({ ...done, status: 'failed' }, { type: 'end' })], [sender])[0].status).toBe('failed');
});

it('shows verified progress to room viewers without giving them steering rights', () => {
  const event = { ...message(), content: { 'com.agentteams.execution': {
    message_run_id: 'run', run_id: 'execution', status: 'running', controllers: ['@lead:local'],
  } } };
  const update = { ...message(call), origin_server_ts: 150000 };
  expect(activeWorkers([event], [sender], 150000)).toEqual([]);
  expect(activeWorkers([update, event], [sender], 150000)).toHaveLength(1);
  expect(activeWorkers([update, event], [], 150000)).toEqual([]);
  expect(activeWorkers([message({ type: 'end' }), event], [sender], 120)).toEqual([]);
  const done = { ...event, content: { 'com.agentteams.execution': { message_run_id: 'run', status: 'completed' } } };
  expect(activeWorkers([done, event, update], [sender], 150000)).toEqual([]);
});
