import type { ReactNode } from 'react';
import { Globe, ListTodo, Users, FolderTree, MessagesSquare } from 'lucide-react';
import type { RoomContextTab } from './RoomContextPanel';

export const roomContextLabels: Record<RoomContextTab, string> = {
  tasks: '任务', members: '成员', files: '文件', thread: '话题', web: '网页',
};

const tabs = [
  { id: 'tasks', icon: ListTodo },
  { id: 'members', icon: Users },
  { id: 'files', icon: FolderTree },
  { id: 'thread', icon: MessagesSquare },
  { id: 'web', icon: Globe },
] as const;

export function RoomContextTabs({ activeTab, onTabChange, showMembers = true, showTasks = true, showWeb = false, vertical = false, inline = false, memberCount = 0, threadCount = 0, taskCount, children }: {
  activeTab: RoomContextTab | null;
  onTabChange: (_tab: RoomContextTab | null) => void;
  showMembers?: boolean;
  showTasks?: boolean;
  showWeb?: boolean;
  vertical?: boolean;
  inline?: boolean;
  memberCount?: number;
  threadCount?: number;
  taskCount?: number;
  children?: ReactNode;
}) {
  const entries = tabs.filter(tab => (showWeb || tab.id !== 'web') && (showMembers || tab.id !== 'members') && (showTasks || tab.id !== 'tasks'));
  return <nav aria-label="会话资料" className={vertical ? 'flex w-full flex-col items-center gap-2 py-2' : `flex items-center gap-0.5 overflow-x-auto custom-scrollbar ${inline ? 'min-w-0' : 'shrink-0 border-b border-border px-2 py-1.5'}`}>
    {entries.map(tab => {
      const Icon = tab.icon;
      const label = roomContextLabels[tab.id];
      const count = tab.id === 'members' ? memberCount : tab.id === 'thread' ? threadCount : 0;
      const taskBadge = vertical && tab.id === 'tasks' ? taskCount : undefined;
      const activeClass = vertical ? 'bg-[var(--action-primary)]/12 font-medium text-foreground dark:bg-[var(--action-primary)]/15' : 'bg-muted font-medium text-foreground';
      return <button key={tab.id} type="button" data-context-tab={tab.id} aria-label={`${label}${taskBadge !== undefined ? ` ${taskBadge}` : count ? ` ${count}` : ''}`} aria-pressed={activeTab === tab.id} title={label} onClick={() => onTabChange(tab.id)} className={`relative shrink-0 rounded-md text-xs transition-colors ${vertical ? 'grid size-8 place-items-center' : 'px-2 py-1'} ${activeTab === tab.id ? activeClass : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
        {vertical ? <><Icon className="size-4" />
          {taskBadge !== undefined && <span data-task-count aria-hidden="true" className="absolute -right-0.5 -top-1 min-w-3.5 rounded-full bg-muted px-0.5 text-xs font-semibold leading-3.5 tabular-nums text-foreground ring-1 ring-card">{taskBadge > 99 ? '99+' : taskBadge}</span>}
        </> : <>{label}{count > 0 && <span className="ml-0.5 font-mono">{count}</span>}</>}
      </button>;
    })}
    {children}
  </nav>;
}
