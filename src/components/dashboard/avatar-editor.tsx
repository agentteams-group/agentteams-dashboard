'use client';

import { useEffect, useState } from 'react';
import { useMatrixStore } from '@/lib/matrix-store';
import { useQuery } from '@tanstack/react-query';
import { Shuffle, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiUrl, extractErrorDetail, requestJson } from '@/lib/api-base';
import { avatarAssetUrl, avatarEndpoint, AVATAR_IMAGE_TYPES, builtInAvatarCatalog, defaultAvatarSeries, MAX_AVATAR_BYTES, type AvatarCatalog, type AvatarKind } from '@/lib/avatars';
import { AccountAvatar, refreshAccountAvatar } from './account-avatar';

const animeSeriesIcons: Record<string, { icon: string; label: string }> = {
  'local-dragon-ball': { icon: '🌟', label: '星球系列' },
  'local-slam-dunk': { icon: '🏀', label: '篮球系列' },
  'local-naruto': { icon: '🍥', label: '忍者系列' },
  'local-lets-and-go': { icon: '🏎️', label: '赛车系列' },
};
const malePortraitIds = new Set([4, 5, 6, 9, 11, 12, 14, 17, 18, 21, 23, 24].map(id => `open-peeps-${id}`));

export function AvatarEditor({ kind, name, onClose }: {
  kind: AvatarKind;
  name: string;
  onClose: () => void;
}) {
  const [series, setSeries] = useState<string>(defaultAvatarSeries(kind));
  const [preset, setPreset] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ file: File; preview: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');
  const [syncFailure, setSyncFailure] = useState<null | 'save' | 'reset'>(null);
  const catalogQuery = useQuery<AvatarCatalog>({
    queryKey: ['avatar-presets', kind],
    queryFn: () => requestJson<AvatarCatalog>(apiUrl('/api/agentteams/avatars/presets?kind=human')),
    enabled: kind === 'human',
    staleTime: 60_000,
  });
  const catalog = catalogQuery.data ?? builtInAvatarCatalog(kind);
  const choices = catalog.presets.filter(item => item.series === series);
  const portraitGroups = series === 'open-peeps' ? [
    { label: '男生', presets: choices.filter(item => malePortraitIds.has(item.id)) },
    { label: '女生', presets: choices.filter(item => !malePortraitIds.has(item.id)) },
  ] : null;
  const preview = upload?.preview ?? (preset ? avatarAssetUrl(preset) : null);

  useEffect(() => () => { if (upload) URL.revokeObjectURL(upload.preview); }, [upload]);

  // The Controller stores the avatar first and mirrors it to Matrix best-effort;
  // an explicit matrixSynced=false means the avatar changed here but other
  // clients may still show the old one. Only an explicit false raises the hint.
  async function syncFailed(response: Response): Promise<boolean> {
    if (response.status !== 200) return false;
    try {
      return (await response.json()).matrixSynced === false;
    } catch {
      return false;
    }
  }

  function clearSyncFailure() {
    setSyncFailure(null);
  }

  function retrySync() {
    if (syncFailure === 'reset') void reset();
    else if (syncFailure === 'save') void save();
  }

  function choosePreset(id: string) {
    setPreset(id);
    setUpload(null);
    setError('');
    clearSyncFailure();
  }

  function renderPresetButtons(items: AvatarCatalog['presets']) {
    return items.map(item => (
      <button key={item.id} type="button" aria-label={item.label} aria-pressed={preset === item.id} title={item.label} disabled={pending}
        className={`rounded-lg border p-1 transition-colors hover:bg-muted ${preset === item.id ? 'border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-600' : 'border-border'}`}
        onClick={() => choosePreset(item.id)}>
        <Avatar className="aspect-square h-auto w-full rounded-md"><AvatarImage src={avatarAssetUrl(item.id)} alt="" /></Avatar>
      </button>
    ));
  }

  async function reset() {
    if (pending || resetting) return;
    setResetting(true);
    setError('');
    clearSyncFailure();
    try {
      const token = kind === 'human' ? useMatrixStore.getState().accessToken : undefined;
      const response = await fetch(avatarEndpoint(kind, name), {
        method: 'DELETE',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      if (!response.ok) throw new Error(await extractErrorDetail(response, '头像删除失败'));
      refreshAccountAvatar(kind, name);
      if (await syncFailed(response)) {
        setSyncFailure('reset');
        return;
      }
      toast.success('已恢复默认头像');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '头像删除失败');
    } finally {
      setResetting(false);
    }
  }

  async function save() {
    if ((!upload && !preset) || pending) return;
    setPending(true);
    setError('');
    clearSyncFailure();
    try {
      const token = kind === 'human' ? useMatrixStore.getState().accessToken : undefined;
      const response = await fetch(avatarEndpoint(kind, name), {
        method: 'PUT',
        headers: { 'Content-Type': upload?.file.type ?? 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: upload?.file ?? JSON.stringify({ preset }),
      });
      if (!response.ok) throw new Error(await extractErrorDetail(response, '头像保存失败'));
      refreshAccountAvatar(kind, name);
      if (await syncFailed(response)) {
        // Team avatars mirror to the Matrix main room; keep the saved avatar and
        // offer a retry instead of failing the save.
        if (kind === 'team') {
          setSyncFailure('save');
          return;
        }
        setError('网页头像已保存，聊天头像同步失败，请重新保存。');
        return;
      }
      toast.success('头像已更新');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '头像保存失败');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>更换头像</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          {preview ? <Avatar className="size-16 rounded-xl"><AvatarImage src={preview} alt="头像预览" className="object-cover" /></Avatar>
            : <AccountAvatar kind={kind} name={name} className="size-16 rounded-xl" />}
          <Button type="button" size="sm" variant="outline" disabled={pending || choices.every(item => item.id === preset)} onClick={() => {
            const available = choices.filter(item => item.id !== preset);
            choosePreset(available[Math.floor(Math.random() * available.length)].id);
          }}><Shuffle aria-hidden="true" />随机换一个</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-xs hover:bg-muted keyboard-focus-within:ring-2 keyboard-focus-within:ring-ring">
            <Upload className="size-4" aria-hidden="true" />上传图片
            <input type="file" aria-label="上传图片" className="sr-only" accept={AVATAR_IMAGE_TYPES.join(',')} disabled={pending}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                if (file.size > MAX_AVATAR_BYTES || !AVATAR_IMAGE_TYPES.includes(file.type)) {
                  setError('请选择 2 MB 以内的 PNG、JPEG、WebP 或 GIF 图片');
                  return;
                }
                setUpload({ file, preview: URL.createObjectURL(file) });
                setPreset(null);
                setError('');
                clearSyncFailure();
              }} />
          </label>
        </div>
        <div role="group" aria-label="头像系列" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {catalog.series.map(item => {
            const symbol = animeSeriesIcons[item.id];
            return <Button key={item.id} size="sm" className={symbol ? 'w-8 px-0' : undefined} variant={series === item.id ? 'outline' : 'ghost'}
              aria-label={symbol?.label} title={symbol?.label} aria-pressed={series === item.id} disabled={pending} onClick={() => setSeries(item.id)}>
              {symbol ? <span aria-hidden="true">{symbol.icon}</span> : item.label}
            </Button>;
          })}
        </div>
        <div role="group" aria-label="预设头像" className={portraitGroups ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-3 gap-2 sm:grid-cols-6'}>
          {portraitGroups ? portraitGroups.map(({ label, presets }) => (
            <div key={label} role="group" aria-label={label} className="min-w-0">
              <p aria-hidden="true" className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{renderPresetButtons(presets)}</div>
            </div>
          )) : renderPresetButtons(choices)}
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        {syncFailure && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs">
            <span>{syncFailure === 'save' ? '头像已保存，但尚未同步到其他设备' : '头像已重置，但尚未同步到其他设备'}</span>
            <Button type="button" size="sm" variant="outline" disabled={pending || resetting} onClick={retrySync}>重试同步</Button>
          </div>
        )}
        <DialogFooter>
          {kind !== 'human' && <Button type="button" variant="destructive" disabled={pending || resetting} onClick={() => void reset()}>{resetting ? '删除中…' : '恢复默认'}</Button>}
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>取消</Button>
          <Button type="button" disabled={pending || (!upload && !preset)} onClick={() => void save()}>{pending ? '保存中…' : '保存头像'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
