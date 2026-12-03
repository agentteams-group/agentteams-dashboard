'use client';

import { useId } from 'react';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { $t } from '@/lib/i18n';

export function ChatInputSettings({ className = 'space-y-3 rounded-lg border p-4' }: { className?: string }) {
  const id = useId();
  const action = useAgentTeamsStore(state => state.replyEnterAction);
  const setAction = useAgentTeamsStore(state => state.setReplyEnterAction);

  return (
    <section className={className} aria-label={$t('components.dashboard.settings.chat-input-settings.ChatInputSettings.1')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Label htmlFor={id}>{$t('components.dashboard.settings.chat-input-settings.ChatInputSettings.2')}</Label>
        <Select value={action} onValueChange={value => setAction(value === 'queue' ? 'queue' : 'send')}>
          <SelectTrigger id={id} className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="send">{$t('components.dashboard.settings.chat-input-settings.ChatInputSettings.3')}</SelectItem>
            <SelectItem value="queue">{$t('components.dashboard.settings.chat-input-settings.ChatInputSettings.4')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.settings.chat-input-settings.ChatInputSettings.5')}</p>
    </section>
  );
}
