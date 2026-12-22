import type { IndexedTask } from '@/hooks/use-projects';
import type { Destination } from './ContinuousVoice';

export const taskScopes = new Set(['today','today_completed','yesterday','pending','completed','cancelled','failed',
  'recent_task','team_tasks','project_tasks','active_node','failed_node','parent_task','active','blocked','review','assignee']);

export function locateTasks(tasks: IndexedTask[], { scope, target }: Destination, current: URLSearchParams, now = new Date()) {
  const key = target?.toLowerCase();
  const parents = tasks.filter(t => t.task_id === current.get('task') && (!current.has('team') || t.team_id === current.get('team')));
  const parent = parents.length === 1 ? parents[0] : undefined;
  const day = new Date(now);
  if (scope === 'yesterday') day.setDate(day.getDate() - 1);
  const active = ['active','running','assigned','acknowledged','delegated','in_progress','in-progress','revision'];
  const roots = tasks.filter(t => !t.parent_task_id && (!t.main_task_id || t.main_task_id === t.task_id));
  const newest = roots.reduce((max,t) => Math.max(max,Date.parse(t.created_at ?? '') || 0),0);
  return tasks.filter((t: IndexedTask & { completed_at?: string }) => {
    switch (scope) {
      case 'today_completed': return !!t.completed_at && new Date(t.completed_at).toDateString() === day.toDateString();
      case 'today': case 'yesterday': return !!t.created_at && new Date(t.created_at).toDateString() === day.toDateString();
      case 'recent_task': return newest > 0 && roots.includes(t) && Date.parse(t.created_at ?? '') === newest;
      case 'team_tasks': return key && t.team_id?.toLowerCase().includes(key);
      case 'project_tasks': return key && t.project_id?.toLowerCase().includes(key);
      case 'active': return active.includes(t.status);
      case 'blocked': return ['blocked','error','failed'].includes(t.status);
      case 'review': return ['submitted','review'].includes(t.status);
      case 'assignee': return key && t.assigned_to?.toLowerCase().includes(key);
      case 'completed': return ['completed','done','success','succeeded'].includes(t.status);
      case 'pending': return ['pending','planned','planning','prepared','waiting'].includes(t.status);
      case 'failed': return ['failed','error'].includes(t.status);
      case 'cancelled': return ['cancelled','canceled'].includes(t.status);
      case 'parent_task': case 'active_node': case 'failed_node':
        if (!parent || parent === t || parent.team_id !== t.team_id || parent.project_id !== t.project_id) return false;
        if (scope === 'parent_task') return t.task_id === (parent.parent_task_id || parent.main_task_id);
        return (t.parent_task_id || t.main_task_id) === parent.task_id &&
          (scope === 'active_node' ? active.includes(t.status) : ['failed','error'].includes(t.status));
      default: return false;
    }
  });
}

export function localRoomAction(room: string, destination: Destination) {
  const event = new CustomEvent('agentteams:voice-room', { cancelable:true, detail:{room,destination} });
  return !window.dispatchEvent(event);
}
