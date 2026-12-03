'use client';

import { Bot, Crown, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { $t } from '@/lib/i18n';

export function TopologyOverview() {
  return (
    <Card className="glass-card">
      <CardContent className="p-4">
        <h3 className="text-sm font-semibold mb-3">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.1')}</h3>
        <div className="flex items-center justify-center gap-4 py-4 flex-wrap">
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-purple-500/40 bg-purple-500/10">
              <Crown className="w-4 h-4 text-purple-500" aria-hidden="true" />
              <span className="text-sm">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.5')}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.2')}</p>
          </div>
          <svg width="40" height="24" viewBox="0 0 40 24" className="shrink-0">
            <line x1="0" y1="12" x2="32" y2="12" stroke="currentColor" strokeWidth="1.5" className="text-purple-500/40" />
            <polygon points="32,6 40,12 32,18" className="fill-purple-500/40" />
          </svg>
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10">
              <Users className="w-4 h-4 text-emerald-500" aria-hidden="true" />
              <span className="text-sm">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.6')}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.3')}</p>
          </div>
          <svg width="40" height="24" viewBox="0 0 40 24" className="shrink-0">
            <line x1="0" y1="12" x2="32" y2="12" stroke="currentColor" strokeWidth="1.5" className="text-emerald-500/40" />
            <polygon points="32,6 40,12 32,18" className="fill-emerald-500/40" />
          </svg>
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10">
              <Bot className="w-4 h-4 text-emerald-500" aria-hidden="true" />
              <span className="text-sm">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.7')}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">{$t('components.dashboard.sections.teams.team-topology-overview.TopologyOverview.4')}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
