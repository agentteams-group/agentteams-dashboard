'use client';

import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { isTeamAdmin } from '@/lib/team-access';
import { openChatRoom } from '@/lib/open-chat-room';
import type { TeamResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

export function TeamAssistantButton({ team }: { team: TeamResponse }) {
  const { sessionUser } = useAgentTeamsStore();
  const { userId } = useMatrixStore();
  const access = useChatRoomAccess();
  if (!isTeamAdmin(team, sessionUser, userId)) return null;
  const reason = !team.leaderDMRoomID ? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.1')
    : access.state === 'checking' ? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.2')
    : access.state === 'disconnected' ? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.3')
    : access.state === 'error' ? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.4')
    : !access.joinedRooms?.includes(team.leaderDMRoomID) ? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.5')
    : undefined;
  return <Button variant="outline" size="sm" disabled={Boolean(reason)} title={reason ?? $t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.6')}
    onClick={() => openChatRoom(team.leaderDMRoomID)}>
    <MessageCircle className="size-3.5" aria-hidden="true" />{$t('components.dashboard.sections.teams.team-assistant-button.TeamAssistantButton.7')}
  </Button>;
}
