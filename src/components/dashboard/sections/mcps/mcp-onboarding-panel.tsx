'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Info } from 'lucide-react';
import { $t } from '@/lib/i18n';

/**
 * Collapsible onboarding guide for the MCP pipeline (#132). The dashboard
 * only registers addresses; the gateway service and the Consumer
 * authorization live in Manager / Higress, so the four states are spelled out
 * to stop users from reading "registration saved" as "ready to use".
 */
export function McpOnboardingPanel() {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-border/50 bg-muted/30 overflow-hidden">
      <button
        className="w-full flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground hover:bg-muted/50 transition-colors"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <Info className="size-3.5 shrink-0" />
        <span>{$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.1')}</span>
        {open ? <ChevronDown className="size-3.5 ml-auto" /> : <ChevronRight className="size-3.5 ml-auto" />}
      </button>
      {open && (
        <div className="px-4 pb-3 text-xs text-muted-foreground space-y-2">
          <ol className="space-y-1 list-decimal list-inside">
            <li>
              <span className="font-medium text-foreground">{$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.2')}</span>
              {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.3')}
              <code className="font-mono mx-1">POST /mcp-servers/{'{name}'}/mcp</code>
              {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.4')}
            </li>
            <li>
              <span className="font-medium text-foreground">{$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.5')}</span>
              {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.6')}
            </li>
            <li>
              <span className="font-medium text-foreground">{$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.7')}</span>
              {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.8')}
            </li>
            <li>
              <span className="font-medium text-foreground">{$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.9')}</span>
              {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.10')}
            </li>
          </ol>
          <p>
            {$t('components.dashboard.sections.mcps.mcp-onboarding-panel.McpOnboardingPanel.11')}
          </p>
        </div>
      )}
    </div>
  );
}
