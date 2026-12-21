'use client';

import { create } from 'zustand';
import { useEffect, useState } from 'react';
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

const work = [6,7,8,7,6,7,8,11,6,7,8,9,10,11];
// Three 15s cycles of glances and blinks, then a yawn.
const idle = [0,12,13,14,15,14,13,12,0,1,2,1,0,16,17,18,19,18,17,16,0,1,2,1,0,1,2,1];
const idleTime = [1500,55,45,55,940,80,60,85,700,60,85,65,2670,60,45,60,1260,75,60,85,2300,60,85,65,4235,60,85,65];
const idleSteps = idle.length * 3;
const yawn = [1,2,3,4,5,4,3,2,1];
const yawnTime = [90,110,160,180,770,180,160,110,90];

// Match the poses-v2 atlas and timing in both native clients. Changing activity
// remounts the clock, so a running assistant cannot display a stale idle frame.
function PoseClock({ url, busy }: { url: string; busy: boolean }) {
  const [frame, setFrame] = useState(busy ? 6 : 0);
  useEffect(() => {
    let tick = 0;
    let timer: ReturnType<typeof setTimeout>;
    function next() {
      const index = tick % (idleSteps + yawn.length);
      const yawning = index >= idleSteps;
      setFrame(busy ? work[tick % work.length] : yawning ? yawn[index - idleSteps] : idle[index % idle.length]);
      const delay = busy ? 135 : yawning ? yawnTime[index-idleSteps] : idleTime[index % idle.length];
      tick++;
      timer = setTimeout(next,delay);
    }
    timer = setTimeout(next,0);
    return () => clearTimeout(timer);
  }, [busy]);
  return <span aria-hidden="true" data-assistant-frame={frame} className="absolute inset-0"
    style={{ backgroundImage: `url("${url}")`, backgroundSize:'400% 500%',
      backgroundPosition:`${frame % 4 * 100 / 3}% ${Math.floor(frame / 4) * 25}%` }} />;
}

function AssistantPoses({ url, busy }: { url:string; busy:boolean }) {
  const [ready,setReady] = useState(false);
  const [visible,setVisible] = useState(true);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange',update);
    const image = new Image();
    image.onload = () => setReady(image.naturalWidth === 384 && image.naturalHeight === 480);
    image.src = url;
    return () => {
      image.onload = null;
      document.removeEventListener('visibilitychange',update);
    };
  },[url]);
  return ready && visible ? <PoseClock key={String(busy)} url={url} busy={busy} /> : null;
}

export function AccountAvatar({ kind, name, label = name, className, fallbackClassName, motion = false, activity }: {
  kind: AvatarKind;
  name: string;
  label?: string;
  className?: string;
  fallbackClassName?: string;
  motion?: boolean;
  activity?: 'working' | 'idle';
}) {
  const revision = useAvatarRevisions(state => state[`${kind}:${name}`]);
  return (
    <Avatar className={className} title={label}>
      {name && <AvatarImage src={avatarEndpoint(kind, name, revision, motion)} alt="" className="object-cover" />}
      <AvatarFallback className={fallbackClassName || 'text-xs'}>{label.slice(0, 2).toUpperCase()}</AvatarFallback>
      {activity && kind === 'agent' && name && <AssistantPoses key={name + ':' + revision}
        url={avatarEndpoint(kind,name,revision,'poses-v2')} busy={activity === 'working'} />}
    </Avatar>
  );
}
