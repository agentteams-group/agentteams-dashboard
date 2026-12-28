import { collaborationFilesUrl, listCollaborationFiles } from './collaboration-files';

export type TeamAction = '新建文件夹' | '复制' | '移动' | '删除' | '上传';

export function editablePath(key: string) {
  return !/^(tasks|projects)(\/|$)/.test(key);
}

async function digest(data: Blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

// LAN HTTP may lack SubtleCrypto. Direct writes can verify against the
// original Blob without a server-side deletion precondition.
async function sameBytes(a: Blob, b: Blob) {
  if (a.size !== b.size) return false;
  const chunk = 1024 * 1024;
  for (let start = 0; start < a.size; start += chunk) {
    const left = new Uint8Array(await a.slice(start, start + chunk).arrayBuffer());
    const right = new Uint8Array(await b.slice(start, start + chunk).arrayBuffer());
    if (!left.every((byte, i) => byte === right[i])) return false;
  }
  return true;
}

export async function changeTeamFile(team: string, action: TeamAction, source: string, input: string, file?: File) {
  const scope = { team };
  const folder = source.endsWith('/');
  const base = source.replace(/\/$/, '');
  const destination = input.trim().replace(/^\/|\/$/g, '');
  const valid = (s: string) => editablePath(s) && s.split('/').every(p =>
    p && !['.', '..', '.keep', '.agentteams-keep'].includes(p) && !/[\\\x00-\x1f]/.test(p));
  if (!editablePath(source) || (destination && !valid(destination))) throw new Error('路径无效或目录受保护');
  async function ensureFree(path: string) {
    const prefix = path.slice(0, path.lastIndexOf('/') + 1);
    const { objects } = await listCollaborationFiles(scope, prefix);
    if (objects.some(obj => obj.key === path || obj.key === path + '/')) {
      throw new Error('存在同名文件或文件夹，请选择其他位置');
    }
  }
  async function request(key: string, init?: RequestInit) {
    const r = await fetch(collaborationFilesUrl(scope, { key }), { cache:'no-store', redirect:'error', ...init });
    if (!r.ok) throw new Error(r.status === 412 ? '重名或原件已变化，请刷新后重试' : `操作失败（${r.status}）`);
    return r;
  }
  async function write(key: string, data: Blob, hash?: string) {
    await request(key, { method:'PUT', body:data, headers:{'If-None-Match':'*', 'Content-Type':'application/octet-stream'} });
    const copy = await (await request(key)).blob();
    const matches = hash === undefined ? await sameBytes(data, copy) : await digest(copy) === hash;
    if (!matches) throw new Error('副本校验失败，原件已保留');
  }
  if (action === '上传' || action === '新建文件夹') {
    if (!valid(input) || (action === '上传' && !file)) throw new Error('名称无效');
    const data = file ?? new Blob();
    const key = action === '上传' ? input : input + '/.keep';
    await ensureFree(input);
    return write(key, data);
  }
  if (!valid(base)) throw new Error('路径无效');
  const name = base.split('/').pop()!;
  let to = destination ? destination + '/' + name : name;
  if (to === base && action === '复制') to = base.slice(0, -name.length) + '副本-' + name;
  if (action !== '删除' && (to === base || (folder && to.startsWith(source)))) throw new Error('请选择其他目录');
  if (action !== '删除') await ensureFree(to);
  const pending = [source];
  const entries: string[] = [];
  while (pending.length) {
    const key = pending.pop()!;
    if (!key.endsWith('/')) entries.push(key);
    else {
      const {objects} = await listCollaborationFiles(scope, key);
      for (const obj of objects) {
        const tail = obj.key.slice(key.length).replace(/\/$/, '');
        if (!obj.key.startsWith(key) || !tail || tail.includes('/') || tail === '..' || tail === '.' ||
            !!obj.isPrefix !== obj.key.endsWith('/')) throw new Error('目录结构异常');
        pending.push(obj.key);
      }
    }
  }
  if (!entries.length) throw new Error('目录内容已变化，请刷新重试');
  // Never remove sources until every destination has been read back and verified.
  const originals = new Map<string,string>();
  for (const key of entries) {
    const data = await (await request(key)).blob();
    const hash = await digest(data);
    if (action !== '删除') await write(to + key.slice(base.length), data, hash);
    originals.set(key, hash);
  }
  if (action !== '复制') {
    for (const [key, hash] of originals) {
      await request(key, {method:'DELETE', headers:{'X-File-SHA256':hash}});
    }
  }
}
