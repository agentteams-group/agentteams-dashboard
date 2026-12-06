'use client';

import { ArrowRight, LogIn, Bot } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import { $t } from '@/lib/i18n';

export function ChatEmptyState({
  isLoggedIn,
  onLoginClick,
  view = 'all',
}: {
  isLoggedIn: boolean;
  onLoginClick: () => void;
  view?: 'all' | 'assistants' | 'teams';
}) {
  return (
    <div className="flex items-center justify-center h-full text-center p-8">
      <div className="max-w-md">
        {/* Illustration */}
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-xl border bg-muted/30">
          <Bot className="size-6 text-muted-foreground" />
        </div>
        <h3 className="font-semibold text-xl mb-2">{view === 'teams' ? $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.1') : view === 'assistants' ? $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.2') : $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.3')}</h3>
        <p className="text-sm text-muted-foreground">
          {view === 'assistants' ? $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.4') : view === 'teams' ? $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.5') : $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.6')}
          {isLoggedIn ? '' : $t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.7')}
        </p>
        {!isLoggedIn && (
          <Button variant="outline" className="mt-4" onClick={onLoginClick}>
            <LogIn className="w-4 h-4 mr-2" aria-hidden="true" />
            {$t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.8')}
          </Button>
        )}
        {isLoggedIn && view === 'assistants' && <Button variant="outline" className="mt-4" onClick={() => useSectionStore.getState().setActiveSection('my-teams')}>{$t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.9')}</Button>}
        {isLoggedIn && view !== 'assistants' && (
          <div className="mt-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {$t('components.dashboard.sections.chat.chat-empty-state.ChatEmptyState.10')}<ArrowRight className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
    </div>
  );
}
