'use client';

import { useChatLoginDelay } from '@/hooks/use-chat-login-delay';
import { motion } from 'framer-motion';
import { Lock, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function MatrixStatusBanner({
  isLoggedIn,
  onLoginClick,
}: {
  isLoggedIn: boolean;
  onLoginClick: () => void;
}) {
  const seconds = useChatLoginDelay();
  if (isLoggedIn) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5 flex items-center gap-2"
    >
      <Lock className="w-4 h-4 text-amber-500 shrink-0" />
      <p className="text-xs text-amber-600 dark:text-amber-400 flex-1">
        {seconds ? `Matrix 登录频率过高，请在 ${seconds} 秒后重新连接对话。工作区仍可使用。` : '对话连接已断开，重新连接后即可继续与 Agent 协作。'}
      </p>
      <Button
        variant="outline"
        size="sm"
        className="h-6 text-xs border-amber-500/30 text-amber-600 dark:text-amber-400"
        disabled={seconds > 0} onClick={onLoginClick}
      >
        <LogIn className="w-3 h-3 mr-1" />
        重新连接
      </Button>
    </motion.div>
  );
}
