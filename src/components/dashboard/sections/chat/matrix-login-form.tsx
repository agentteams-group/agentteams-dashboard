'use client';

import { useState } from 'react';
import { Lock, LogIn, RefreshCw, AlertCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useMatrixLogin } from '@/hooks/use-matrix';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { $t } from '@/lib/i18n';

export function MatrixLoginForm({ onLoginSuccess }: { onLoginSuccess?: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [homeserverUrl, setHomeserverUrl] = useState('');
  const loginMutation = useMatrixLogin();
  const { data: infrastructure } = useInfrastructure();

  const effectiveHomeserverUrl = homeserverUrl || infrastructure?.matrix?.homeserver || '';

  const handleLogin = () => {
    if (!username || !password || !effectiveHomeserverUrl) return;
    loginMutation.mutate(
      { homeserver: effectiveHomeserverUrl, username, password },
      { onSuccess: () => onLoginSuccess?.() }
    );
  };

  return (
    <Card className="border-border shadow-none">
      <CardContent className="p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Lock className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.1')}</h3>
            <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.2')}</p>
          </div>
        </div>

        <div className="space-y-3">
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.3')}</summary>
            <label className="text-xs text-muted-foreground mb-1 mt-3 block">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.4')}</label>
            <Input
              placeholder="http://agentteams-controller:6167"
              value={effectiveHomeserverUrl}
              onChange={(e) => setHomeserverUrl(e.target.value)}
              className="h-9 text-sm bg-background/50"
            />
            {infrastructure?.matrix?.homeserver && (
              <p className="text-xs text-muted-foreground mt-1">
                {$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.5', infrastructure.matrix.homeserver)}
              </p>
            )}
          </details>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.6')}</label>
            <Input
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="h-9 text-sm bg-background/50"
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.7')}</label>
            <Input
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-9 text-sm bg-background/50"
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
            />
          </div>
          {loginMutation.isError && (
            <div className="flex items-center gap-2 text-red-500 text-xs">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>{loginMutation.error?.message || $t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.8')}</span>
            </div>
          )}
          <Button
            onClick={handleLogin}
            disabled={loginMutation.isPending || !username || !password || !effectiveHomeserverUrl}
            className="w-full h-9"
          >
            {loginMutation.isPending ? (
              <>
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                {$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.9')}
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 mr-2" />
                {$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.10')}
              </>
            )}
          </Button>
        </div>

        <div className="mt-4 p-3 rounded-lg bg-muted/50">
          <p className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.chat.matrix-login-form.MatrixLoginForm.11')}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
