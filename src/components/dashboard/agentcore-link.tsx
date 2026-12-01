'use client';

import { ArrowUpRight, Cloud } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AgentCoreLink({ collapsed = false, onClick }: { collapsed?: boolean; onClick?: () => void }) {
  return (
    <Button asChild variant="ghost" className={`h-9 min-h-11 w-full gap-2.5 text-muted-foreground md:min-h-9 ${collapsed ? 'justify-center px-0' : 'justify-start px-3'}`}>
      <a href="https://www.aliyun.com/product/agentcore" target="_blank" rel="noopener noreferrer"
        aria-label="AgentCore 商业版（新窗口打开）" title="AgentCore 商业版（新窗口打开）" onClick={onClick}>
        <Cloud className="size-4 shrink-0" aria-hidden="true" />
        {!collapsed && <>
          <span className="min-w-0 flex-1 text-left">AgentCore</span>
          <span className="rounded border border-border px-1.5 py-0.5 text-xs leading-none">商业版</span>
          <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
        </>}
      </a>
    </Button>
  );
}
