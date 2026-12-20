import { quickNavigation } from './quick-navigation';
import { expect, it } from 'vitest';
import { taskMatches, taskChoice } from './voice-tasks';

it('resolves spoken titles, keeping main tasks separate from execution steps', () => {
  const tasks = ['制作春日南湖十景合集','南湖十景配乐制作','生成南湖十景片段','春日南湖短片']
    .map((title,i) => ({ task_id: String(i), title, status: 'completed', parent_task_id: i === 2 ? '0' : '' }));
  for (const query of ['南湖市井','南湖十景','南湖实景的任务']) expect(taskMatches(query,tasks)).toEqual(tasks.slice(0,2));
  expect(taskChoice('配乐那个',tasks)).toBe(tasks[1]);
  expect(taskChoice('第二个',tasks)).toBe(tasks[1]);
  expect(taskChoice('打开第1个',tasks)).toBe(tasks[0]);
  expect(taskChoice('第五个',tasks)).toBeUndefined();
  expect(taskChoice('南湖',tasks)).toBeUndefined();
});

it('routes only simple spoken destinations directly', () => {
  expect(quickNavigation('帮我进一下任务看板吧')).toEqual({ action: 'open_task_board' });
  expect(quickNavigation('打开当前会话的文件')?.target).toBe('chat_files');
  expect(quickNavigation('请打开南湖市井的任务。')).toEqual({ action:'open_task',target:'南湖市井' });
  for (const words of ['打开昨天的任务','打开这个任务','打开文件然后发送报告','删除南湖的任务','打开南湖的任务并分享']) {
    expect(quickNavigation(words)).toBeUndefined();
  }
});
