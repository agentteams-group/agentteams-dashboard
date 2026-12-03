'use client';

import { useState } from 'react';
import { WifiOff, Settings, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useQueryClient } from '@tanstack/react-query';
import { $t } from '@/lib/i18n';

interface ApiErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

export function ApiErrorState({ message, onRetry }: ApiErrorStateProps) {
  const { openSettings } = useAgentTeamsStore();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRetry = async () => {
    setIsRefreshing(true);
    try {
      if (onRetry) {
        onRetry();
      } else {
        queryClient.invalidateQueries();
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4">
      <div className="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center mb-4">
        <WifiOff className="w-8 h-8 text-amber-500" />
      </div>
      <p className="text-lg font-medium mb-1">{$t('components.dashboard.api-error-state.ApiErrorState.1')}</p>
      <p className="text-sm text-muted-foreground mb-6 text-center max-w-md">
        {message || $t('components.dashboard.api-error-state.ApiErrorState.2')}
      </p>
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={openSettings}>
          <Settings className="w-4 h-4 mr-1.5" />
          {$t('components.dashboard.api-error-state.ApiErrorState.3')}
        </Button>
        <Button variant="outline" size="sm" onClick={handleRetry} disabled={isRefreshing}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          {$t('components.dashboard.api-error-state.ApiErrorState.4')}
        </Button>
      </div>
    </div>
  );
}
