// @vitest-environment node
import {afterEach, expect, it, vi} from 'vitest';
import { changeTeamFile } from './team-file-actions';

vi.mock('./collaboration-files',()=>({
  collaborationFilesUrl: (_:unknown, {key}:{key:string}) => key,
  listCollaborationFiles: async () => ({objects:['a','b'].map(name=>({key:'dir/'+name,isPrefix:false}))}),
}));
afterEach(()=>{vi.unstubAllGlobals()});

it('reads back the entire folder before conditional deletes',async()=>{
  const calls:string[]=[];
  vi.stubGlobal('fetch',async (key:string, init:RequestInit)=>{
    calls.push((init.method ?? 'GET')+' '+key);
    if(init.method==='PUT')expect(new Headers(init.headers).get('if-none-match')).toBe('*');
    if(init.method==='DELETE')expect(new Headers(init.headers).get('x-file-sha256')).toMatch(/^[a-f0-9]{64}$/);
    return new Response('content');
  });
  await changeTeamFile('t','移动','dir/','new');
  expect(calls).toEqual(['GET dir/b','PUT new/dir/b','GET new/dir/b','GET dir/a','PUT new/dir/a','GET new/dir/a','DELETE dir/b','DELETE dir/a']);
});

it('leaves originals intact on verification failure and blocks nested moves',async()=>{
  const fetcher=vi.fn(async (key:string,_init:RequestInit)=>new Response(key));
  vi.stubGlobal('fetch',fetcher);
  await expect(changeTeamFile('t','移动','dir/','dir/sub')).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
  await expect(changeTeamFile('t','移动','dir/','new')).rejects.toThrow('校验失败');
  expect(fetcher.mock.calls.some(([,opts])=>opts.method==='DELETE')).toBe(false);
});
