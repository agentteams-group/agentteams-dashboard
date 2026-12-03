'use client';

// 团队详情抽屉「千锻」对话框——顶层四 tab：注入（源/模板/编译预览/注入面板）/
// 自定义团队 / 模块更新（三平面，团队面默认当前团队）/ 注入历史。
// mapping 默认按该团队现有成员（leaderName + workerNames）预填；注入成功
// 静默刷新抽屉数据。无新页面/路由。

import { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { MillforgeBuildPreview } from './millforge-build-preview';
import { MillforgeCustomTab } from './millforge-custom-tab';
import { MillforgeHistory } from './millforge-history';
import { MillforgeInjectPanel } from './millforge-inject-panel';
import { MillforgeModulesTab } from './millforge-modules-tab';
import { MillforgeSourcePack } from './millforge-source-pack';
import { MillforgeTemplatePicker } from './millforge-template-picker';
import { useMillforgeCore } from './use-millforge-core';
import { $t } from '@/lib/i18n';

const PANE = 'min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3';

function MillforgeDialogBody({
  team,
  workers,
  canInstall,
  modelAliases,
  onInjected,
}: {
  team: TeamResponse;
  workers: WorkerResponse[];
  canInstall: boolean;
  modelAliases?: readonly string[];
  onInjected?: () => void;
}) {
  const core = useMillforgeCore({ team, workers, onInjected });
  const [activeTab, setActiveTab] = useState('inject');

  return (
    <Tabs
      value={activeTab}
      onValueChange={setActiveTab}
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      <TabsList className="mx-4 mt-2 h-auto w-fit shrink-0 flex-wrap justify-start gap-1">
        <TabsTrigger value="inject" className="h-9 px-3 text-xs">
          {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.1')}
        </TabsTrigger>
        <TabsTrigger value="custom" className="h-9 px-3 text-xs">
          {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.2')}
        </TabsTrigger>
        <TabsTrigger value="modules" className="h-9 px-3 text-xs">
          {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.3')}
        </TabsTrigger>
        <TabsTrigger value="history" className="h-9 px-3 text-xs">
          {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.4')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="inject" className={PANE}>
        <MillforgeSourcePack core={core} />
        <MillforgeTemplatePicker core={core} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            className="h-9"
            data-testid="millforge-compile"
            disabled={!core.pack || core.compiling}
            onClick={() => void core.compileWithTemplate(core.teamName)}
          >
            {core.compiling ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.5')}
          </Button>
          <span className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.6')}
          </span>
        </div>

        {core.compileError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertTitle>{$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.7')}</AlertTitle>
            <AlertDescription className="max-h-40 overflow-auto font-mono text-xs break-all whitespace-pre-wrap">
              {core.compileError}
            </AlertDescription>
          </Alert>
        ) : null}

        {core.build ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.10', core.build.build_id, core.build.source === 'custom' ? $t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.8') : $t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialogBody.9'))}
            </p>
            <MillforgeBuildPreview build={core.build} />
            <MillforgeInjectPanel
              core={core}
              workers={workers}
              teamName={core.teamName}
              modelAliases={modelAliases}
            />
          </div>
        ) : null}
      </TabsContent>

      <TabsContent value="custom" className={PANE}>
        <MillforgeCustomTab core={core} fallbackTeamName={core.teamName} />
      </TabsContent>

      <TabsContent value="modules" className={PANE}>
        <MillforgeModulesTab defaultTeam={team.name} canInstall={canInstall} />
      </TabsContent>

      <TabsContent value="history" className={PANE}>
        <MillforgeHistory core={core} />
      </TabsContent>
    </Tabs>
  );
}

export function MillforgeDialog({
  open,
  team,
  workers,
  canInstall,
  modelAliases,
  onOpenChange,
  onInjected,
}: {
  open: boolean;
  team: TeamResponse;
  workers: WorkerResponse[];
  canInstall: boolean;
  /** 新建 Worker 行的模型候选（父级模型目录；空 = 纯自由输入）。 */
  modelAliases?: readonly string[];
  onOpenChange: (_open: boolean) => void;
  onInjected?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="millforge-dialog"
        className={cn(
          'flex flex-col gap-0 overflow-hidden p-0',
          'h-[80dvh] w-full sm:w-[min(900px,calc(100vw-2rem))] sm:max-w-[min(900px,calc(100vw-2rem))]',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
        )}
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 text-left">
          <DialogTitle className="truncate text-base">{$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialog.1', team.name)}</DialogTitle>
          <DialogDescription className="text-xs">
            {$t('components.dashboard.sections.teams.millforge.millforge-dialog.MillforgeDialog.2')}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <MillforgeDialogBody
            key={team.name}
            team={team}
            workers={workers}
            canInstall={canInstall}
            modelAliases={modelAliases}
            onInjected={onInjected}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
