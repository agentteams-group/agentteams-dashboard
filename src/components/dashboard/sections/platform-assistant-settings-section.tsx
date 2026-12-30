'use client';

import { VoiceModelSettings } from './voice-model-settings';
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ApiErrorState } from '@/components/dashboard/api-error-state';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { currentHashParams, hashForSection } from '@/lib/nav-hash';
import { openChatRoom } from '@/lib/open-chat-room';
import { ManagerDetailPanel } from './managers/manager-detail-panel';
import { ManagersSection } from './managers-section';

export function PlatformAssistantSettingsSection() {
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  return userLevel >= 3 ? <AssistantSettings userLevel={userLevel} />
    : <p className="p-6 text-sm text-muted-foreground">仅管理员可以配置平台助手。</p>;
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
    <SectionHeader title="Teami 设置" onRefresh={() => void refetch()} isRefreshing={isRefetching}
      actions={<><VoiceModelSettings options={modelOptions} />{managers.length === 0 && <ManagersSection compact />}<Button size="sm" variant="outline" onClick={() => {
        if (selected?.roomID) openChatRoom(selected.roomID);
        else window.location.hash = hashForSection('chat');
      }}><ArrowLeft className="size-4" />返回对话</Button></>} />
    {isLoading ? <p role="status" className="p-6 text-sm text-muted-foreground">正在加载 Teami…</p> : selected ?
      <ManagerDetailPanel key={selected.name} manager={selected} modelOptions={modelOptions} sessionIssue={sessionIssue} userLevel={userLevel}
        onChanged={() => void refetch()} className="h-[calc(100dvh-18rem)] min-h-[420px] overflow-hidden rounded-xl border bg-card" /> :
      <p role="status" className="rounded-xl border p-6 text-sm text-muted-foreground">{requestedName ? '未找到该助手实例，请重新打开 Teami 设置。' : '尚未配置平台助手，请从实例管理中创建 Teami。'}</p>}
  </div>;
}
