'use client';

import { useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import { Lock, LogIn, RefreshCw, AlertCircle, ArrowUpRight, ShieldCheck, Settings2 } from 'lucide-react';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SignInLayout } from './sign-in-layout';
import { $t } from '@/lib/i18n';

interface LoginPageProps {
  onLoginSuccess?: () => void;
  defaultUsername?: string;
  /** The data plane bounced with 401 (`?reason=unauthorized&from=data401`):
   * the login itself succeeded but the Controller/gateway rejected the
   * credential. Show an actionable notice — never retry automatically. */
  dataPlaneRejected?: boolean;
}

export function LoginPage({ onLoginSuccess, defaultUsername = '', dataPlaneRejected = false }: LoginPageProps) {
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminVisible, setAdminVisible] = useState(false);
  const [tokenOnlyToken, setTokenOnlyToken] = useState('');
  const [tokenOnlyVisible, setTokenOnlyVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setMatrixAuth = useMatrixStore((s) => s.setMatrixAuth);
  useEffect(() => {
    const installedUsername = new URLSearchParams(window.location.search).get('username');
    if (installedUsername && /^[a-zA-Z0-9_.-]+$/.test(installedUsername)) setUsername(installedUsername);
  }, []);

  const handleLogin = async () => {
    if (!username || !password) return;
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          // Optional L1 administrator verification for the old Controller:
          // sent only when both fields are filled, so the body for ordinary
          // L2/L3 accounts stays exactly {username, password}.
          ...(adminUsername && adminPassword ? { adminUsername, adminPassword } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || $t('components.auth.login-page.LoginPage.20'));
      }

      // Store Matrix auto-login result if available
      if (data.matrix?.accessToken) {
        setMatrixAuth(data.matrix);
      }

      // Small delay to ensure cookie is fully persisted before reload
      setTimeout(() => onLoginSuccess?.(), 100);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : $t('components.auth.login-page.LoginPage.21'));
    } finally {
      setIsLoading(false);
    }
  };

  // Token-only login: no username/password at all. The Controller admin token
  // is admin-grade on its own (single-operator deployments may have neither a
  // Console admin nor a Matrix Human account).
  const handleTokenLogin = async () => {
    if (!tokenOnlyToken) return;
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ controllerToken: tokenOnlyToken }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || $t('components.auth.login-page.LoginPage.22'));
      }

      if (data.matrix?.accessToken) {
        setMatrixAuth(data.matrix);
      }

      // Small delay to ensure cookie is fully persisted before reload
      setTimeout(() => onLoginSuccess?.(), 100);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : $t('components.auth.login-page.LoginPage.23'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SignInLayout>
        <CardHeader className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Lock className="w-5 h-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-xl font-semibold tracking-tight">{$t('components.auth.login-page.LoginPage.1')}</CardTitle>
              <p className="mt-1.5 text-sm text-muted-foreground">{$t('components.auth.login-page.LoginPage.2')}</p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {dataPlaneRejected && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
              <AlertCircle className="mt-0.5 w-4 h-4 shrink-0" />
              <span>
                {$t('components.auth.login-page.LoginPage.3')}
              </span>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="higress-username">{$t('components.auth.login-page.LoginPage.4')}</Label>
            <Input
              id="higress-username"
              autoComplete="username"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              disabled={isLoading}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="higress-password">{$t('components.auth.login-page.LoginPage.5')}</Label>
            <Input
              id="higress-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              disabled={isLoading}
            />
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setAdminVisible((v) => !v)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {adminVisible ? $t('components.auth.login-page.LoginPage.6') : $t('components.auth.login-page.LoginPage.7')}
            </button>
            {adminVisible && (
              <div className="space-y-2">
                <Input
                  id="admin-username"
                  placeholder={$t('components.auth.login-page.LoginPage.8')}
                  autoComplete="username"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  disabled={isLoading}
                />
                <Input
                  id="admin-password"
                  type="password"
                  placeholder={$t('components.auth.login-page.LoginPage.9')}
                  autoComplete="current-password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  disabled={isLoading}
                />
                <p className="text-xs text-muted-foreground">
                  {$t('components.auth.login-page.LoginPage.10')}
                </p>
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setTokenOnlyVisible((v) => !v)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {tokenOnlyVisible ? $t('components.auth.login-page.LoginPage.11') : $t('components.auth.login-page.LoginPage.12')}
            </button>
            {tokenOnlyVisible && (
              <div className="space-y-2">
                <Input
                  id="controller-token-only"
                  type="password"
                  placeholder={$t('components.auth.login-page.LoginPage.13')}
                  value={tokenOnlyToken}
                  onChange={(e) => setTokenOnlyToken(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTokenLogin()}
                  disabled={isLoading}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTokenLogin}
                  disabled={isLoading || !tokenOnlyToken}
                  className="w-full h-10 rounded-xl"
                >
                  {isLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      {$t('components.auth.login-page.LoginPage.14')}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 mr-2" />
                      {$t('components.auth.login-page.LoginPage.15')}
                    </>
                  )}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {$t('components.auth.login-page.LoginPage.16')}
                </p>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 text-destructive text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <Button
            onClick={handleLogin}
            disabled={isLoading || !username || !password}
            className="w-full h-11 rounded-xl bg-[#1bc67b] text-[#092b20] hover:bg-[#6cdda8]"
          >
            {isLoading ? (
              <>
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                {$t('components.auth.login-page.LoginPage.17')}
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 mr-2" />
                {$t('components.auth.login-page.LoginPage.18')}<ArrowUpRight className="ml-auto size-4" />
              </>
            )}
          </Button>
          {/* The rest of the login page stays as is: just one "配置后端地址" button,
              click it to jump to ?setup=1 (used when remote/new-machine deployment needs address changes).
              Server-side setup token gating unchanged (no token needed when ENFORCE=0). */}
          <div className="pt-1 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground h-9"
              onClick={() => window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/?setup=1`)}
            >
              <Settings2 className="w-3.5 h-3.5 mr-1" />
              {$t('components.auth.login-page.LoginPage.19')}
            </Button>
          </div>
        </CardContent>
    </SignInLayout>
  );
}
