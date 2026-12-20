import { expect, it } from 'vitest';
import type { MatrixEvent } from './matrix-api';
import { compactHistory, historyKey, splitRunCursor, withHistory } from './matrix-history';

const event = (n: number, extra = {}): MatrixEvent => ({
  event_id: '$' + n, sender: '@agent:test', type: 'm.room.message', origin_server_ts: n,
  content: { msgtype: 'm.text', body: 'message ' + n, ...extra },
});
const edit = (n: number, id: number) => event(n, { 'm.relates_to': { rel_type:'m.replace', event_id:'$' + id } });
it('keeps 2000 turns plus tool roots, latest edits and notices across a restart', () => {
  const history = Array.from({ length: 2001 }, (_, i) => event(i));
  const run = { 'org.agentteams.run': { run_id:'turn' } };
  history.push(event(2001,run),event(2002,run),edit(2003,2001),edit(2004,2001),
    event(2005,{ 'com.agentteams.execution': { message_run_id:'turn' } }));
  const result = compactHistory(history.concat(history.slice(-4)));
  expect(result).toHaveLength(2003);
  expect(result.slice(0,4).map(e => e.event_id)).toEqual(['$2005','$2004','$2002','$2001']);
  expect(result.at(-1)?.event_id).toBe('$2');
  expect(compactHistory(result)).toEqual(result);
});
it('redaction removes the root and replacements, including v11 content targets', () => {
  const redaction = { ...event(3,{ redacts:'$1' }), type:'m.room.redaction' };
  expect(compactHistory([event(1),edit(2,1),redaction])).toEqual([]);
  expect(compactHistory([{...event(1),unsigned:{ redacted_because:{} }},edit(2,1)])).toEqual([]);
});
it('extends only a contiguous timeline and prioritizes live content', () => {
  const saved = [event(5),event(4),event(3)];
  const live = [event(6),event(5,{body:'updated'})];
  expect(withHistory(live,saved,true)).toEqual([...live,event(4),event(3)]);
  expect(withHistory(live,saved,false)).toBe(live);
  expect(withHistory([event(9)],saved,true)).toEqual([event(9)]);
  expect(withHistory([],saved,true)).toEqual([]);
});
it('isolates session, server, user, device and room without secrets', () => {
  const session = { historySession:'a',homeserver:'hs',userId:'user',deviceId:'d',isLoggedIn:true,accessToken:'secret' };
  const key = historyKey(session,'room');
  expect(key).not.toContain('secret');
  for (const field of ['historySession','homeserver','userId','deviceId']) {
    expect(historyKey({...session,[field]:'other'},'room')).not.toEqual(key);
  }
  expect(historyKey(session,'room2')).not.toBe(key);
  expect(historyKey({...session,isLoggedIn:false},'room')).toBe('');
});

it('an edit adding run metadata shares its original message slot', () => {
  const root = Array.from({ length: 2000 }, (_, i) => event(i));
  const update = edit(2000,1999);
  update.content['org.agentteams.run_id'] = 'tool';
  expect(compactHistory([update,...root])).toHaveLength(2001);
});

it('fills a split first turn and stops before unrelated turns, repeated tokens or excessive lookups', () => {
  const run = { 'org.agentteams.run': { run_id:'r' } };
  const update = edit(6,5);
  Object.assign(update.content, run);
  const first = { chunk:[event(7,run),update,{ ...event(4),type:'com.agentteams.session_receipt' }],end:'one' };
  const next = { chunk:[event(5,run),event(3,run)],end:'two' };
  expect(splitRunCursor([first])).toBe('one');
  expect(splitRunCursor([first,next])).toBe('two');
  expect(splitRunCursor([first,{...next,chunk:[...next.chunk,event(2)]}])).toBeUndefined();
  expect(splitRunCursor([first,{...next,chunk:[{...event(2,run),sender:'@other:test'}]}])).toBeUndefined();
  expect(splitRunCursor([first,{...next,end:'one'}])).toBeUndefined();
  expect(splitRunCursor([first,{...next,end:''}])).toBeUndefined();
  expect(splitRunCursor([{...next,chunk:[event(3,run)]}])).toBeUndefined();
  expect(splitRunCursor([first,...['2','3','4','5'].map(end => ({...next,end}))])).toBeUndefined();
});
