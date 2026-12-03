'use client';

import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { WorkerSessionCornerDot } from '@/components/worker-session-dot';
import { useHumanNames, useRuntimeMap } from '../runtime-map-context';
import type { RoomMember } from '@/hooks/use-matrix';
import type { WorkerSessionState } from '@/lib/worker-session-state';
import { $t } from '@/lib/i18n';

interface MembersPanelProps {
  roomMembers: RoomMember[];
  senderStatusMap: Record<string, WorkerSessionState>;
}

/** Room members body (no panel frame): data = Matrix room members + Worker heartbeats. */
export function MembersPanel({ roomMembers, senderStatusMap }: MembersPanelProps) {
  const runtimeMap = useRuntimeMap();
  const humanNames = useHumanNames();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="shrink-0 px-3 py-2 text-xs font-semibold tracking-wide text-muted-foreground">
        {$t('components.dashboard.sections.chat.components.MembersSidebar.MembersPanel.1', roomMembers.length)}
      </p>
      <div className="flex-1 space-y-0.5 overflow-y-auto custom-scrollbar p-2 pt-0">
        {roomMembers.map((member) => {
          const color = member.userId.split(':').pop() === 'agentteams.io'
            ? 'text-emerald-600'
            : 'text-muted-foreground';
          const workerName = runtimeMap[member.userId]?.workerName;
          return (
            <div
              key={member.userId}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-accent"
              onClick={() => {
                navigator.clipboard.writeText(member.userId);
              }}
              title={$t('components.dashboard.sections.chat.components.MembersSidebar.MembersPanel.2')}
            >
              <span className="relative inline-flex shrink-0">
                <AccountAvatar kind={workerName ? 'agent' : 'human'} name={workerName || humanNames[member.userId] || member.userId.split(':')[0].replace(/^@/, '')}
                  label={member.displayName} className="size-6" fallbackClassName={`text-xs ${color}`} />
                {/* A17 (9/19): status light at the avatar corner in the member list (same as message avatars
                    WorkerSessionCornerDot; human members have no mapping and show none). */}
                {senderStatusMap[member.userId] && (
                  <WorkerSessionCornerDot state={senderStatusMap[member.userId]} ringClassName="ring-card" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{member.displayName}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {member.userId.split(':')[0].slice(1)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
