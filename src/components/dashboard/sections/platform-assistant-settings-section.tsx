'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { currentHashParams, hashForSection, platformAssistantSettingsHash } from '@/lib/nav-hash';
import { openChatRoom } from '@/lib/open-chat-room';
import { ManagerDetailPanel } from './managers/manager-detail-panel';
import { ManagersSection } from './managers-section';
import { $t } from '@/lib/i18n';

export function PlatformAssistantSettingsSection() {
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  return userLevel >= 3 ? <AssistantSettings userLevel={userLevel} />
    : <p className="p-6 text-sm text-muted-foreground">{$t('components.dashboard.sections.platform-assistant-settings-section.PlatformAssistantSettingsSection.1')}</p>;
}

function AssistantSettings({ userLevel }: { userLevel: number }) {
  const { data: managers = [], isLoading, isError, refetch, isRefetching } = useManagers();
  const { options: modelOptions, sessionIssue } = useModelSelection();
  const [requestedName, setRequestedName] = useState(() => currentHashParams()?.get('manager') ?? null);
  useEffect(() => {
    const sync = () => setRequestedName(currentHashParams()?.get('manager') ?? null);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const selected = requestedName ? managers.find(manager => manager.name === requestedName)
    : managers.find(manager => manager.name === 'default') ?? managers[0];

  if (isError) return <ApiErrorState onRetry={() => void refetch()} />;
  return <div className="space-y-4">
    <SectionHeader title={$t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.1')} onRefresh={() => void refetch()} isRefreshing={isRefetching}
      actions={<>{managers.length === 0 && <ManagersSection compact />}<Button size="sm" variant="outline" onClick={() => {
        if (selected?.roomID) openChatRoom(selected.roomID);
        else window.location.hash = hashForSection('chat');
      }}><ArrowLeft className="size-4" />{$t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.2')}</Button></>} />
    {managers.length > 1 && <div className="flex items-center gap-3">
      <label id="assistant-instance-label" className="text-sm font-medium">{$t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.3')}</label>
      <Select value={selected?.name ?? ''} onValueChange={name => {
        setRequestedName(name);
        window.location.hash = platformAssistantSettingsHash(name);
      }}><SelectTrigger aria-labelledby="assistant-instance-label" className="w-64"><SelectValue placeholder={$t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.4')} /></SelectTrigger>
        <SelectContent>{managers.map(manager => <SelectItem key={manager.name} value={manager.name}>{manager.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
    {isLoading ? <p role="status" className="p-6 text-sm text-muted-foreground">{$t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.5')}</p> : selected ?
      <ManagerDetailPanel key={selected.name} manager={selected} modelOptions={modelOptions} sessionIssue={sessionIssue} userLevel={userLevel}
        onChanged={() => void refetch()} className="h-[calc(100dvh-18rem)] min-h-[420px] overflow-hidden rounded-xl border bg-card" /> :
      <p role="status" className="rounded-xl border p-6 text-sm text-muted-foreground">{requestedName ? $t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.6') : $t('components.dashboard.sections.platform-assistant-settings-section.AssistantSettings.7')}</p>}
  </div>;
}
