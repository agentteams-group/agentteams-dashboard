'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { WorkflowCard } from './chat/views/workflow-card';
import { ReviewReportCard } from './chat/review-report-card';
import { InterventionCard } from './chat/intervention-card';
import {
  DEMO_WORKFLOW_PAYLOAD,
  DEMO_REVIEW_PAYLOAD,
  DEMO_INTERVENTION_PAYLOAD,
} from '@/lib/demo-space-fixtures';
import type { AnswerSendResult } from './chat/confirmation-reply';
import { Bot, CheckCircle2, Sparkles, UserCheck } from 'lucide-react';
import { $t } from '@/lib/i18n';

interface DemoSpaceDialogProps {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onCompleteAllSteps?: () => void;
}

export function DemoSpaceDialog({
  open,
  onOpenChange,
  onCompleteAllSteps,
}: DemoSpaceDialogProps) {
  const [answeredText, setAnsweredText] = useState<string | null>(null);

  const handleInterventionAnswer = (text: string): AnswerSendResult => {
    setAnsweredText(text);
    return true;
  };

  const handleFinish = () => {
    onCompleteAllSteps?.();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[95vw] max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader className="border-b border-border/60 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-emerald-500" aria-hidden />
              <div>
                <DialogTitle className="text-base font-semibold">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.1')}</DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.2')}<span className="font-mono text-foreground font-medium">!demo_space:local</span>{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.3')}
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-xs border-emerald-500/40 text-emerald-600 bg-emerald-500/10">
                {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.4')}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.5')}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          {/* Step 1: first planning message the Worker sends after receiving the task */}
          <div className="flex items-start gap-3">
            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
              <Bot className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-1.5 max-w-[90%]">
              <div className="flex items-center gap-2">
                <span className="font-medium text-xs">architect_agent</span>
                <span className="text-xs text-muted-foreground">10:00:00</span>
              </div>
              <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs leading-relaxed">
                {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.6')}
              </div>
            </div>
          </div>

          {/* Step 2: relay card display */}
          <div className="pl-11">
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.7')}</p>
            <WorkflowCard payload={DEMO_WORKFLOW_PAYLOAD} />
          </div>

          {/* Step 3: review report card display */}
          <div className="pl-11">
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.8')}</p>
            <ReviewReportCard payload={DEMO_REVIEW_PAYLOAD} />
          </div>

          {/* Step 4: human intervention confirmation card */}
          <div className="pl-11 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.9')}</p>
            <InterventionCard
              payload={DEMO_INTERVENTION_PAYLOAD}
              onAnswer={handleInterventionAnswer}
            />
            {answeredText && (
              <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-800 dark:text-emerald-300">
                <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <div>
                  <span className="font-medium">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.10')}</span>
                  <span>{answeredText}</span>
                  <span className="ml-2 text-muted-foreground">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.11')}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border/60 pt-3">
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.12')}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.13')}
            </Button>
            <Button size="sm" className="gap-1.5" onClick={handleFinish}>
              <CheckCircle2 className="h-4 w-4" />
              {$t('components.dashboard.sections.demo-space-dialog.DemoSpaceDialog.14')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
