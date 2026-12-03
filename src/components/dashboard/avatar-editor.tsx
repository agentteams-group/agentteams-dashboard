'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Shuffle, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiUrl, extractErrorDetail, requestJson } from '@/lib/api-base';
import { avatarAssetUrl, avatarEndpoint, AVATAR_IMAGE_TYPES, builtInAvatarCatalog, defaultAvatarSeries, MAX_AVATAR_BYTES, type AvatarCatalog, type AvatarKind } from '@/lib/avatars';
import { AccountAvatar, refreshAccountAvatar } from './account-avatar';
import { $t } from '@/lib/i18n';

const animeSeriesIcons: Record<string, { icon: string; label: string }> = {
  'local-dragon-ball': { icon: '🌟', get label() { return $t('components.dashboard.avatar-editor.animeSeriesIcons.1'); } },
  'local-slam-dunk': { icon: '🏀', get label() { return $t('components.dashboard.avatar-editor.animeSeriesIcons.2'); } },
  'local-naruto': { icon: '🍥', get label() { return $t('components.dashboard.avatar-editor.animeSeriesIcons.3'); } },
  'local-lets-and-go': { icon: '🏎️', get label() { return $t('components.dashboard.avatar-editor.animeSeriesIcons.4'); } },
};

export function AvatarEditor({ kind, name, onClose }: {
  kind: AvatarKind;
  name: string;
  onClose: () => void;
}) {
  const [series, setSeries] = useState<string>(defaultAvatarSeries(kind));
  const [preset, setPreset] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ file: File; preview: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const catalogQuery = useQuery<AvatarCatalog>({
    queryKey: ['avatar-presets', kind],
    queryFn: () => requestJson<AvatarCatalog>(apiUrl('/api/agentteams/avatars/presets?kind=human')),
    enabled: kind === 'human',
    staleTime: 60_000,
  });
  const catalog = catalogQuery.data ?? builtInAvatarCatalog(kind);
  const choices = catalog.presets.filter(item => item.series === series);
  const preview = upload?.preview ?? (preset ? avatarAssetUrl(preset) : null);

  useEffect(() => () => { if (upload) URL.revokeObjectURL(upload.preview); }, [upload]);

  function choosePreset(id: string) {
    setPreset(id);
    setUpload(null);
    setError('');
  }

  async function save() {
    if ((!upload && !preset) || pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch(avatarEndpoint(kind, name), {
        method: 'PUT',
        headers: { 'Content-Type': upload?.file.type ?? 'application/json' },
        body: upload?.file ?? JSON.stringify({ preset }),
      });
      if (!response.ok) throw new Error(await extractErrorDetail(response, $t('components.dashboard.avatar-editor.save.1')));
      refreshAccountAvatar(kind, name);
      toast.success($t('components.dashboard.avatar-editor.save.2'));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : $t('components.dashboard.avatar-editor.save.3'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.avatar-editor.AvatarEditor.1')}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          {preview ? <Avatar className="size-16 rounded-xl"><AvatarImage src={preview} alt={$t('components.dashboard.avatar-editor.AvatarEditor.2')} className="object-cover" /></Avatar>
            : <AccountAvatar kind={kind} name={name} className="size-16 rounded-xl" />}
          <Button type="button" size="sm" variant="outline" disabled={pending || choices.every(item => item.id === preset)} onClick={() => {
            const available = choices.filter(item => item.id !== preset);
            choosePreset(available[Math.floor(Math.random() * available.length)].id);
          }}><Shuffle aria-hidden="true" />{$t('components.dashboard.avatar-editor.AvatarEditor.3')}</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-xs hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
            <Upload className="size-4" aria-hidden="true" />{$t('components.dashboard.avatar-editor.AvatarEditor.4')}
            <input type="file" aria-label={$t('components.dashboard.avatar-editor.AvatarEditor.5')} className="sr-only" accept={AVATAR_IMAGE_TYPES.join(',')} disabled={pending}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                if (file.size > MAX_AVATAR_BYTES || !AVATAR_IMAGE_TYPES.includes(file.type)) {
                  setError($t('components.dashboard.avatar-editor.AvatarEditor.6'));
                  return;
                }
                setUpload({ file, preview: URL.createObjectURL(file) });
                setPreset(null);
                setError('');
              }} />
          </label>
        </div>
        <div role="group" aria-label={$t('components.dashboard.avatar-editor.AvatarEditor.7')} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {catalog.series.map(item => {
            const symbol = animeSeriesIcons[item.id];
            return <Button key={item.id} size="sm" className={symbol ? 'w-8 px-0' : undefined} variant={series === item.id ? 'outline' : 'ghost'}
              aria-label={symbol?.label} title={symbol?.label} aria-pressed={series === item.id} disabled={pending} onClick={() => setSeries(item.id)}>
              {symbol ? <span aria-hidden="true">{symbol.icon}</span> : item.label}
            </Button>;
          })}
        </div>
        <div role="group" aria-label={$t('components.dashboard.avatar-editor.AvatarEditor.8')} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {choices.map(item => (
            <button key={item.id} type="button" aria-label={item.label} aria-pressed={preset === item.id} title={item.label} disabled={pending}
              className={`rounded-lg border p-1 transition-colors hover:bg-muted ${preset === item.id ? 'border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-600' : 'border-border'}`}
              onClick={() => choosePreset(item.id)}>
              <Avatar className="aspect-square h-auto w-full rounded-md"><AvatarImage src={avatarAssetUrl(item.id)} alt="" /></Avatar>
            </button>
          ))}
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{$t('components.dashboard.avatar-editor.AvatarEditor.9')}</Button>
          <Button type="button" disabled={pending || (!upload && !preset)} onClick={() => void save()}>{pending ? $t('components.dashboard.avatar-editor.AvatarEditor.10') : $t('components.dashboard.avatar-editor.AvatarEditor.11')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
