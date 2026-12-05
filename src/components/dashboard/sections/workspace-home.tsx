'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useState } from 'react';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useModels } from '@/hooks/use-agentteams-models';
import { useSkills } from '@/hooks/use-skill-center';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import { useSectionStore } from '@/lib/section-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { mainTasks, subtaskProgress } from '@/lib/task-hierarchy';
import { taskStatus } from '@/lib/task-status';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { HomeAssistantComposer, useHomeAssistant } from './home-assistant-composer';
import { seedChatDraft } from './chat/hooks/usePersistedDraft';
import type { BoardTask } from '@/hooks/use-task-board';
import type { TeamResponse, ManagerResponse } from '@/lib/agentteams-api';
import styles from './workspace-home.module.css';

const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const weekdayFormatters = {
  'zh-CN': new Intl.DateTimeFormat('zh-CN', { weekday: 'long' }),
  en: new Intl.DateTimeFormat('en', { weekday: 'long' }),
};

function openTaskBoard(task: BoardTask) {
  if (!task.projectId) return;
  window.location.hash = `workbench/tasks?project=${encodeURIComponent(task.projectId)}`;
}

const QUICK_COMMANDS = ['今天先做什么', '生成本周周报'];

function WorkspaceClock() {
  const { locale } = useDashboardLocale();
  const [now, setNow] = useState<Date>();

  useEffect(() => {
    function update() {
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(update, 60_000 - current.getTime() % 60_000);
    }

    let timer = window.setTimeout(update, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <time className={styles.clock} dateTime={now?.toISOString()}>
      {now ? `${dateFormatter.format(now)} ${timeFormatter.format(now)} · ${weekdayFormatters[locale].format(now)}` : '\u00a0'}
    </time>
  );
}

export function WorkspaceHome({ teams, managers, workerCount, tasks, loading, degraded }: {
  teams?: TeamResponse[]; managers?: ManagerResponse[]; workerCount?: number;
  tasks: BoardTask[]; loading: boolean; degraded: boolean;
}) {
  const { locale, t } = useDashboardLocale();
  const assistant = useHomeAssistant(managers, teams);
  const confirmations = useHitlInboxStore(state => state.confirmations);
  const models = useModels();
  const skills = useSkills();
  const tools = useMcpServers();
  const roots = mainTasks(tasks);
  const active = roots.filter(task => ['assigned', 'in_progress', 'revision', 'submitted'].includes(task.status));
  const featured = active[0];
  const progress = featured ? subtaskProgress(featured, tasks) : null;
  const navigate = (section: string) => useSectionStore.getState().setActiveSection(section);
  const prepareQuickCommand = (text: string) => {
    if (!assistant) return;
    seedChatDraft(assistant.roomId, text);
    openChatRoom(assistant.roomId);
  };
  const openTasks = (task?: BoardTask) => {
    if (task?.projectId) openTaskBoard(task);
    else navigate('tasks');
  };
  const pendingConfirmations = selectConfirmationList(confirmations);
  const recommendations: { key: string; title: string; meta: string; roomId?: string; task?: BoardTask }[] = [
    ...pendingConfirmations.slice(0, 2).map(item => ({
      key: `hitl-${item.id}`,
      title: t('确认 {tool}', { tool: item.toolName }),
      meta: managers?.find(manager => manager.roomID === item.roomId)?.name || item.roomId,
      roomId: item.roomId,
    })),
    ...active.slice(0, Math.max(0, 3 - Math.min(2, pendingConfirmations.length))).map(task => ({
      key: `task-${task.runId}`,
      title: t(task.status === 'submitted' ? '验收 {task}' : '推进 {task}', { task: task.title }),
      meta: t(taskStatus(task.status).label),
      task,
    })),
  ];
  const assets = [
    { section: 'models', label: t('模型管理'), count: models.isSuccess && !models.isPlaceholderData ? models.data?.length : undefined },
    { section: 'skills', label: t('技能管理'), count: skills.isSuccess && !skills.isPlaceholderData ? skills.data?.total : undefined },
    { section: 'tools', label: t('MCP 工具'), count: tools.isSuccess && !tools.isPlaceholderData ? tools.data?.length : undefined },
  ];
  const assetCount = assets.every(asset => asset.count !== undefined) ? assets.reduce((sum, asset) => sum + (asset.count ?? 0), 0) : undefined;
  const metrics = [
    { label: t('协作团队'), count: teams?.length, section: 'teams' },
    { label: locale === 'en' ? 'Agents' : 'Agent', count: workerCount === undefined || managers === undefined ? undefined : workerCount + managers.length, section: 'workers' },
    { label: locale === 'en' ? 'Tasks' : tr('任务'), count: loading || degraded ? undefined : roots.length, section: 'tasks' },
    { label: t('模型、技能和工具'), count: assetCount, section: 'skills' },
  ];
  return <div className={styles.home}>
    <section className={styles.hero} aria-label={t('你的协作工作区')}>
      <div className={styles.copy}>
        <h1>
          <span>{t('一站式AI工作台')}</span>
          <span className={styles.headlineDetail}>{t('构建-协作-治理')}</span>
        </h1>
        <WorkspaceClock />
        <div className="flex flex-wrap items-center gap-3">
          {assistant && <HomeAssistantComposer
            key={JSON.stringify([assistant.homeserver, assistant.userId, assistant.syncGeneration, assistant.roomId])} assistant={assistant} />}
        </div>
      </div>
      {featured && <div className={styles.feature}>
        <div className="flex items-center justify-between text-xs text-muted-foreground"><span>{t(taskStatus(featured.status).label)}</span><ArrowUpRight className="size-4" /></div>
        <h2 className="mt-1 truncate text-base font-semibold" title={featured.title}>{featured.title}</h2>
        <p className="my-2 truncate text-xs text-muted-foreground">{teams?.find(team => team.name === featured.teamId)?.teamName || featured.teamId || t('协作任务')} {' '}{t('· 子任务')}{' '}{progress?.completed} / {progress?.total}</p>
        <Button variant="link" className="h-auto p-0 text-sm" onClick={() => openTasks(featured)}>{t('查看任务')}<ArrowUpRight className="size-4" /></Button>
      </div>}
    </section>
    <div className={styles.metrics} aria-label={t('工作区摘要')}>
      {metrics.map(metric => <button key={metric.section} type="button" onClick={() => navigate(metric.section)}><strong>{metric.count === undefined ? '—' : String(metric.count).padStart(2, '0')}</strong><span>{metric.label}</span></button>)}
    </div>
    <div className={styles.lower}>
      <div className={styles.lowerMain}>
      <section className={styles.recommend} aria-label={t('今日推荐')}>
        <div className={styles.sectionTitle}><h2>{t('今日推荐')}</h2></div>
        <div className={styles.list}>
          {loading ? <p className={styles.empty}>{t('正在加载推荐…')}</p>
            : degraded ? <p className={styles.empty}>{t('任务暂时无法加载，请稍后重试。')}</p>
              : recommendations.length ? recommendations.map(recommendation => <div key={recommendation.key} className={styles.row}><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={recommendation.title}>{recommendation.title}</p><p className="mt-1 truncate text-xs text-muted-foreground">{recommendation.meta}</p></div><Button variant="link" size="sm" onClick={() => recommendation.roomId ? openChatRoom(recommendation.roomId) : openTasks(recommendation.task)}>{t('去处理')}<ArrowUpRight className="size-3.5" /></Button></div>)
                : <p role="status" className={styles.empty}>{assistant ? t('今日暂无推荐，先和 AgentTeams助手说一句吧') : t('今日暂无推荐')}</p>}
          {assistant && <div className={styles.quick}>
            {QUICK_COMMANDS.map(command => <button key={command} type="button" className={styles.chip} onClick={() => prepareQuickCommand(t(command))}>{t(command)}</button>)}
          </div>}
        </div>
      </section>
      <section>
        <div className={styles.sectionTitle}><h2>{t('正在推进')}</h2><Button variant="link" onClick={() => openTasks()}>{t('任务看板')}<ArrowRight className="size-3.5" /></Button></div>
        <div className={styles.list}>{active.length ? active.slice(0, 3).map(task => <div key={task.runId} className={styles.row}><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={task.title}>{task.title}</p><p className="mt-1 truncate text-xs text-muted-foreground">{task.teamId || task.projectId || task.runId}</p></div><span className="flex shrink-0 items-center gap-1 text-xs"><span className="size-2 rounded-full" style={{ backgroundColor: taskStatus(task.status).color }} />{t(taskStatus(task.status).label)}</span><Button variant="link" size="sm" onClick={() => openTasks(task)}>{t('查看')}<ArrowUpRight className="size-3.5" /></Button></div>) : <p role="status" className="p-5 text-sm text-muted-foreground">{loading ? t('正在加载任务…') : degraded ? t('任务暂时无法加载，请稍后重试。') : t('暂无正在推进的任务')}</p>}</div>
      </section>
      </div>
      <section><div className={styles.sectionTitle}><h2>{t('工作区资产')}</h2></div><div className={styles.list}>{assets.map(asset => <div key={asset.section} className={styles.row}><div className="min-w-0 flex-1"><p className="text-sm font-medium">{asset.label}</p><p className="mt-1 truncate text-xs text-muted-foreground">{asset.count === undefined ? t('数据待加载') : t(asset.count === 1 ? '1 项资产' : '{count} 项资产', { count: asset.count })}</p></div><Button variant="link" size="sm" onClick={() => navigate(asset.section)}>{t('打开')}<ArrowRight className="size-3.5" /></Button></div>)}</div></section>
    </div>
  </div>;
}
