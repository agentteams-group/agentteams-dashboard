import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Folder, FolderPlus, FolderInput, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useMatrixStore } from '@/lib/matrix-store';
import { child, digest, libraryRequest, moveItem, removeItem, safeName, type Library } from '@/lib/artifact-library';
import { humanFilesApi } from '@/lib/human-files-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Item = { key: string; sourcePath: string };
type Task = { team: string; project: string; task: string };
type State = { id: string; lib: Library; scope: string; keys: Record<string, string>; folder: string };
const parent = (s: string) => s.split('/').slice(0, -1).join('/');

export function useTaskFolders(task: Task | undefined, items: Item[], owner: string) {
  const user = useMatrixStore((s) => s.userId);
  const server = useMatrixStore((s) => s.homeserver);
  const token = useMatrixStore((s) => s.accessToken);
  const id = JSON.stringify([server, user, owner, task?.team, task?.project, task?.task]);
  const [state, set] = useState<State>();
  const current = state?.id === id ? state : undefined;
  const [busy, saving] = useState(false);
  const [dialog, show] = useState('');
  const [version, reload] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const [drag, dragging] = useState('');
  useEffect(() => {
    let disposed = false;
    set(undefined);
    show('');
    dragging('');
    if (!task || !user || !server || !token) return;
    void (async () => {
      const scope = await digest(task.team, task.project, task.task);
      const lib = await libraryRequest(server, user, token, scope);
      const keys = Object.fromEntries(
        await Promise.all(
          items.map(async (f) => [f.key, 'task:' + (await digest(task.task, '', '', f.sourcePath))]),
        ),
      );
      if (!disposed) set({ id, lib, keys, scope, folder: '' });
    })().catch(() => {
      if (!disposed) toast.error('个人目录加载失败，请刷新重试');
    });
    return () => {
      disposed = true;
    };
  }, [id, items, task, token, user, server, version]);
  if (!current) return;
  const { lib, folder, scope, keys } = current;
  const folders = lib.folders.filter((f) => parent(f) === folder).sort();
  const enter = (path: string) => set({ ...current, folder: path });
  async function save(next?: Library, file?: File) {
    if (!next || busy || !current) return;
    saving(true);
    let uploaded = false;
    try {
      if (file) {
        const name = crypto.randomUUID() + '-' + file.name;
        if (!safeName(name) || !owner) return toast.error('文件名无效或过长');
        await humanFilesApi.uploadFile(owner, '任务文件/' + name, file);
        uploaded = true;
        next = {
          ...next,
          uploads: [name, ...next.uploads],
          locations: { ...next.locations, ['upload:' + name]: folder },
        };
      }
      const latest = await libraryRequest(server, user, token, scope);
      if (JSON.stringify(latest) !== JSON.stringify(lib)) {
        reload((v) => v + 1);
        throw new Error('目录已更新，请重试');
      }
      const updated = await libraryRequest(server, user, token, scope, next);
      set((s) => (s === current ? { ...current, lib: updated } : s));
      show('');
    } catch (error) {
      toast.error(
        uploaded
          ? '文件已上传到个人文件的任务文件目录，关联失败'
          : error instanceof Error
            ? error.message
            : '保存失败',
      );
    } finally {
      saving(false);
    }
  }
  const drop = (path: string) => ({
    onDragOver: (e: DragEvent) => {
      if (drag) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (drag) void save(moveItem(lib, drag, path));
      dragging('');
    },
  });
  const props = (key: string) => ({
    draggable: !busy,
    onDragStart: (e: DragEvent) => {
      dragging(key);
      e.dataTransfer.setData('text/plain', key);
    },
    onDragEnd: () => {
      dragging('');
    },
  });
  const move = (key: string) => (
    <Button
      variant="ghost"
      size="icon"
      className="size-7"
      disabled={busy}
      title="移动"
      aria-label="移动"
      onClick={(e) => {
        e.stopPropagation();
        show(key);
      }}
    >
      <FolderInput className="size-4" />
    </Button>
  );
  return {
    keys,
    props,
    move,
    folders,
    inside: (key: string) => !lib.removed?.includes(key) && (lib.locations[key] || '') === folder,
    uploads: lib.uploads,
    actions: (
      <>
        <div className="flex flex-wrap items-center gap-1">
          {folder && (
            <button
              className="mr-auto max-w-full truncate text-xs text-muted-foreground hover:underline"
              disabled={busy}
              onClick={() => enter(parent(folder))}
              {...drop(parent(folder))}
            >
              {'‹ ' + folder}
            </button>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => show('create')}>
            <FolderPlus />
            新建文件夹
          </Button>
          {owner && (
            <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
              <Upload />
              上传文件
            </Button>
          )}
          <input
            ref={input}
            hidden
            type="file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void save(lib, file);
            }}
          />
        </div>
      </>
    ),
    controls: (
      <>
        {folders.map((path) => (
          <div
            className="flex items-center gap-2 rounded-md border border-transparent px-2 py-3 hover:bg-muted"
            key={path}
            {...props('folder:' + path)}
            {...drop(path)}
          >
            <button
              className="flex min-w-0 flex-1 items-center gap-2 text-sm"
              disabled={busy}
              onClick={() => enter(path)}
            >
              <Folder className="size-4 shrink-0 text-primary" />
              <span className="truncate">{path.split('/').pop()}</span>
            </button>
            {move('folder:' + path)}
          </div>
        ))}
        <Dialog
          open={!!dialog}
          onOpenChange={(open) => {
            if (!open) show('');
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{dialog === 'create' ? '新建文件夹' : dialog.startsWith('remove:') ? '从我的产物移除？' : '移动到'}</DialogTitle>
            </DialogHeader>
            {dialog === 'create' ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(new FormData(e.currentTarget).get('name')).trim();
                  const path = child(folder, name);
                  if (!safeName(name) || lib.folders.includes(path))
                    return toast.error('请使用有效且不重复的文件夹名称');
                  void save({ ...lib, folders: [...lib.folders, path] });
                }}
              >
                <input
                  autoFocus
                  name="name"
                  required
                  placeholder="文件夹名称"
                  className="min-w-0 flex-1 rounded-md border px-3"
                />
                <Button disabled={busy}>创建</Button>
              </form>
            ) : dialog.startsWith('remove:') ? (
              <>
                <p className="text-sm text-muted-foreground">仅移除你的整理记录，含文件夹内的记录。任务原件和文件区副本会保留。</p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" disabled={busy} onClick={() => show('')}>取消</Button>
                  <Button variant="destructive" disabled={busy} onClick={() => void save(removeItem(lib, dialog.slice(7)))}>移除</Button>
                </div>
              </>
            ) : (
              <div className="max-h-[60vh] overflow-auto">
                {['', ...lib.folders].map((path) => (
                  <button
                    key={path}
                    className="block w-full break-all rounded p-2 text-left hover:bg-muted disabled:opacity-40"
                    disabled={busy || !moveItem(lib, dialog, path)}
                    onClick={() => void save(moveItem(lib, dialog, path))}
                  >
                    {path || '根目录'}
                  </button>
                ))}
                <Button variant="ghost" className="mt-2 text-destructive" disabled={busy} onClick={() => show('remove:' + dialog)}>从产物移除</Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </>
    ),
  };
}
