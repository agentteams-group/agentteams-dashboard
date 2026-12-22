import { quickNavigation, draftContent } from './quick-navigation';
import { expect, it } from 'vitest';
import { taskMatches, taskChoice } from './voice-tasks';
import { locateTasks } from './voice-locations';

it('routes variants without accepting negated or compound requests', () => {
  for (const phrase of ['跳到首页','打开首页','前往首页']) expect(quickNavigation(phrase)).toEqual({action:'open_page',target:'home'});
  for (const [phrase,scope] of Object.entries({
    "退回去": "back",
    "请帮我回到主会话吧": "main_chat",
    "最近创建的任务": "recent_task",
    "看看今天完成的任务": "today_completed",
    "帮我打开研发团队的任务": "team_tasks",
    "查看官网项目": "project_tasks",
    "看看执行失败的任务": "failed",
    "去看下一个审批": "next_approval",
    "第一条未读消息": "first_unread",
    "前往根目录": "root_folder",
    "查看最新的产物": "latest_artifact",
    "按项目展示": "by_project",
    "打开最近文件": "recent_file",
    "切换到状态视图": "by_status",
    "打开最新回复": "latest_reply",
    "回到刚才的页面": "back",
    "前往发送队列": "queue",
    "清空筛选": "reset_board",
    "查看哪些助手不在线": "offline",
    "下一个问题": "next_question"
})) {
    expect(quickNavigation(phrase), phrase).toMatchObject({action:'locate',scope});
  }
  expect(quickNavigation('不要打开研发团队的任务')).toBeUndefined();
  expect(quickNavigation('打开首页然后删除任务')).toBeUndefined();
  expect(draftContent('在助手输入框里填入：打开首页')).toBe('打开首页');
  const tasks = ['blocked','completed'].map(status => ({task_id:status,title:status,status}));
  expect(locateTasks(tasks,{action:'locate',scope:'completed'},new URLSearchParams())).toEqual([tasks[1]]);
});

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
  expect(quickNavigation('打开昨天的任务')).toEqual({action:'locate',scope:'yesterday'});
  for (const words of ['打开这个任务','打开文件然后发送报告','删除南湖的任务','打开南湖的任务并分享']) {
    expect(quickNavigation(words)).toBeUndefined();
  }
});
