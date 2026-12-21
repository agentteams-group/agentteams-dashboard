'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import type { ManagerResponse, TeamResponse } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { matrixApi, type MatrixRoomStateEvent } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useSectionStore } from '@/lib/section-store';
import { openChatRoom } from '@/lib/open-chat-room';
import styles from './workspace-home.module.css';

function messagePower(state: MatrixRoomStateEvent[], userId: string): boolean {
  const power = state.find(event => event.type === 'm.room.power_levels' && event.state_key === '')?.content;
  const lookup = (map: unknown, key: string) =>
    map && typeof map === 'object' && Object.hasOwn(map, key) ? (map as Record<string, unknown>)[key] : undefined;
  // Matrix allows integer strings in some older room versions.
  const level = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) ? value
      : typeof value === 'string' && /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
  return (level(lookup(power?.users, userId)) ?? level(power?.users_default) ?? 0)
    >= (level(lookup(power?.events, 'm.room.message')) ?? level(power?.events_default) ?? 0);
}

export function useHomeAssistant(managers: ManagerResponse[] | undefined, teams: TeamResponse[] | undefined) {
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  const { homeserver, userId, accessToken, isLoggedIn, syncGeneration } = useMatrixStore();
  const access = useChatRoomAccess();
  const platformManagers = managers?.filter(manager => !teams?.some(team => team.leaderName === manager.name));
  const preferred = platformManagers?.find(manager => manager.name === 'default');
  const eligible = (teams ? platformManagers ?? [] : []).filter(manager => manager.roomID && access.joinedRooms?.includes(manager.roomID));
  // Never substitute a team Leader or an arbitrary second Manager.
  const manager = preferred ?? (eligible.length === 1 ? eligible[0] : undefined);
  const roomId = userLevel >= 3 && isLoggedIn && userId && homeserver && accessToken
    && access.state === 'joined' && manager?.roomID && access.joinedRooms?.includes(manager.roomID)
    ? manager.roomID : undefined;
  const permission = useQuery({
    queryKey: ['home-assistant-send-permission', homeserver, userId, syncGeneration, roomId],
    queryFn: async () => messagePower(await matrixApi.getRoomState(homeserver, accessToken, roomId!), userId),
    enabled: !!roomId,
    staleTime: 15_000,
    refetchInterval: 15_000,
    retry: false,
  });
  return roomId && permission.isSuccess && permission.data
    ? { roomId, managerUserId: manager?.matrixUserID, homeserver, userId, syncGeneration }
    : undefined;
}

type Assistant = NonNullable<ReturnType<typeof useHomeAssistant>>;

export function HomeAssistantComposer({ assistant, children }: { assistant: Assistant; children?: React.ReactNode }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const queryClient = useQueryClient();
  const { roomId, managerUserId, homeserver, userId, syncGeneration } = assistant;

  const currentAccount = () => {
    const session = useMatrixStore.getState();
    return session.isLoggedIn && session.homeserver === homeserver && session.userId === userId
      && session.syncGeneration === syncGeneration && !!session.accessToken;
  };

  async function send() {
    const body = draft.trim();
    if (!body || inFlight.current || !currentAccount() || useAgentTeamsStore.getState().userLevel < 3) return;
    inFlight.current = true;
    setSending(true);
    setError(false);
    try {
      const { accessToken } = useMatrixStore.getState();
      const receipt = await matrixApi.sendMessage(homeserver, accessToken, roomId, body, {
        trackReadStatus: true,
        agentUserIds: managerUserId ? [managerUserId] : [],
        humanUserIds: [userId],
        mentions: managerUserId ? { user_ids: [managerUserId] } : undefined,
      });
      if (!receipt.event_id) throw new Error('Missing Matrix send receipt');
      if (!currentAccount()) return;
      void queryClient.invalidateQueries({ queryKey: ['matrix-messages', roomId] });
      setDraft('');
      if (useSectionStore.getState().activeSection === 'overview') openChatRoom(roomId);
    } catch {
      if (currentAccount()) setError(true);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return <form className={styles.composer} onSubmit={event => { event.preventDefault(); void send(); }} aria-busy={sending}>
    <div className={styles.composerRow}>
      <span className={styles.label}>AgentTeams 助手</span>
      <div className={styles.composerInput} data-empty={!draft}>
        <input value={draft} onChange={event => setDraft(event.target.value)} readOnly={sending}
          aria-label="向 AgentTeams助手输入指令" aria-describedby="home-assistant-examples" />
        <div id="home-assistant-examples" className={styles.examples}>
          <span>我想创建一个短视频制作团队</span>
          <span>创建一个能整理周报的 Agent</span>
        </div>
      </div>
      {children}
      <button type="submit" className={styles.composerSend} disabled={sending || !draft.trim()} aria-label="发送指令"><Send className="size-4" /></button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">未确认发送成功，内容已保留。请稍后重试。</p>}
  </form>;
}
