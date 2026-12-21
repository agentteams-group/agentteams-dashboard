import type { Destination } from './ContinuousVoice';

const pages = new Map([
  ['首页', 'home'], ['我的团队', 'teams'], ['团队列表', 'teams'], ['工作台', 'workbench'], ['助手首页', 'assistants'],
  ['会话任务', 'chat_tasks'], ['会话文件', 'chat_files'],
]);

/** Only read-only navigation. Questions, relative filters and mixed commands stay with the classifier. */
export function quickNavigation(text: string): Destination | undefined {
  const key = text.normalize('NFKC').replace(/[\s。！!，,.]/g, '');
  const match = key.match(/^(?:麻烦你?|请你?)?(?:帮我)?(?:打开|进入|进一下|跳转到|切换到|查看|去看|看看|进)(?:一下)?(.+?)吧?$/);
  const title = (match?.[1] ?? key).replace(/^(?:这个|当前|本)会话的?/, '会话');
  if (/^任务(首页|看板|列表)$/.test(title)) return { action: 'open_task_board' };
  if (/^(我的)?产物(页面)?$/.test(title)) return { action: 'open_artifacts' };
  const target = pages.get(title);
  if (target) return { action: 'open_page', target };
  if (!match) return;
  const name = title.match(/^(.{2,48}?)(?:的)?任务(?:详情)?$/)?.[1];
  if (!name || /当前|这个|上一个|最近|昨天|今天|所有|全部|我的|正在进行|未完成|已完成|然后|并且|发送|删除|转发|分享|发布/.test(name)) return;
  return { action: 'open_task', target: name };
}
