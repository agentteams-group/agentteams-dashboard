'use client';

import { create } from 'zustand';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { AVATAR_MOTION_HEADER, avatarEndpoint, type AvatarKind } from '@/lib/avatars';

const useAvatarRevisions = create<Record<string, number>>(() => ({}));

export function refreshAccountAvatar(kind: AvatarKind, name: string) {
  const key = `${kind}:${name}`;
  useAvatarRevisions.setState(state => ({ [key]: Math.max(Date.now(), (state[key] ?? 0) + 1) }));
}

export async function refreshWhenAvatarMotionIsReady(name: string) {
  const revision = useAvatarRevisions.getState()[`agent:${name}`];
  for (let attempt = 0; attempt < 16; attempt++) {
    await new Promise(resolve => setTimeout(resolve, attempt ? 1250 : 350));
    if (useAvatarRevisions.getState()[`agent:${name}`] !== revision) return;
    try {
      const response = await fetch(avatarEndpoint('agent', name, revision, true), {
        method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return;
      const state = response.headers.get(AVATAR_MOTION_HEADER);
      if (state === 'static') return;
      if (state === 'ready') {
        if (useAvatarRevisions.getState()[`agent:${name}`] === revision) refreshAccountAvatar('agent', name);
        return;
      }
    } catch {
      return;
    }
  }
}

export function AccountAvatar({ kind, name, label = name, className, fallbackClassName, motion = false }: {
  kind: AvatarKind;
  name: string;
  label?: string;
  className?: string;
  fallbackClassName?: string;
  motion?: boolean;
}) {
  const revision = useAvatarRevisions(state => state[`${kind}:${name}`]);
  return (
    <Avatar className={className} title={label}>
      {name && <AvatarImage src={avatarEndpoint(kind, name, revision, motion)} alt="" className="object-cover" />}
      <AvatarFallback className={fallbackClassName || 'text-xs'}>{label.slice(0, 2).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}
