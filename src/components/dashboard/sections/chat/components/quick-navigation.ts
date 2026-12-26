import type { Destination } from './ContinuousVoice';

function index(groups: [string,string][]) {
  const map = new Map<string,string>();
  for (const [key,names] of groups) for (const name of names.split(' ')) map.set(name,key);
  return map;
}

const scopes = index([
  ['back', '返回 上一步 上一页 返回上一页 回上一页 回到上一页 退回去 返回上一级 回到刚才的页面 关闭预览 关掉预览 返回刚才的页面 back goback'],
  ['previous_chat', '上一个会话 上次聊天的地方 刚才的对话 刚才那个会话 刚才聊天的地方 上一个聊天 上一个对话'],
  ['new_chat', '新建对话 新建会话 新建独立会话 新开一个会话 新开一个对话 开个新对话 重新聊 另起一个对话 newchat'],
  ['main_chat', '主会话 主对话 原来的对话 默认会话 回到原来的会话'],
  ['latest_message', '回到底部 底部 最下面 滚到底 最后面 最新消息 最新一条消息 跳到最后一条消息 回到最新 最新的位置'],
  ['first_unread', '第一条未读 第一条未读消息 未读的第一条 从没看过的地方开始 定位第一条未读消息 未读起点'],
  ['latest_reply', '最新回复 最后一条回复 助手最新回复 最近一条助手回复 上一条助手回复 助手刚才怎么说的 助手刚才说了什么'],
  ['next_approval', '下一条审批 下一个审批 下一项审批 下一个待审批 下一条待审批 还有什么要确认的'],
  ['next_question', '下一个问题 下一条待回答问题 下一条待回答 谁在等我回复 下一个待回答的问题'],
  ['next_reminder', '下一条提醒 下一个提醒 下条提醒'],
  ['recent_task', '最近的任务 最新的任务 最新任务 最近创建的任务 刚才那个任务 上一个任务 刚才的任务 最后创建的任务'],
  ['completed', '已完成任务 已完成的任务 完成的任务 做完的任务 结束的任务 哪些任务已经做完了 哪些任务完成了'],
  ['today', '今天的任务 今日任务 今天创建的任务 今天做了什么'],
  ['today_completed', '今天完成的任务 今天做完的任务 今天完成了哪些任务 今日已完成任务'],
  ['yesterday', '昨天的任务 昨日任务 昨天创建的任务'],
  ['pending', '待开始任务 待开始的任务 未开始的任务 还没开始的任务 未开始任务 哪些任务还没开始 还有哪些任务没开始'],
  ['failed', '失败任务 失败的任务 执行失败的任务 失败了的任务 哪些任务执行失败了 出错的任务'],
  ['cancelled', '已取消任务 取消的任务 已取消的任务 被取消的任务'],
  ['by_project', '按项目 按项目展示 按项目分组 按项目查看任务 项目视图 按项目显示'],
  ['by_status', '按状态 按状态展示 按状态分组 按状态查看任务 状态视图 按状态显示'],
  ['reset_board', '清除筛选 清空筛选 清除筛选条件 取消筛选 重置筛选 显示全部任务 全部任务 所有任务'],
  ['parent_task', '父任务 主任务 上一级任务 当前任务的父任务'],
  ['active_node', '当前节点 当前执行节点 正在执行的节点 现在执行到哪一步了 执行到哪一步了 当前步骤'],
  ['failed_node', '失败节点 失败的节点 出错的节点 哪一步出错了 哪一步失败了 出错的步骤'],
  ['node_outputs', '节点产物 当前节点的产物 这个节点的产物'],
  ['latest_artifact', '最新产物 最新的产物 最近的产物 刚生成的文件 刚生成的产物 最新的结果 最新的成果'],
  ['recent_file', '最近文件 最近使用的文件 刚才那个文档 上次打开的文件 刚才的文件'],
  ['up_folder', '上级目录 上一层目录 上层目录 上一级文件夹 往上一层 上一层文件夹'],
  ['root_folder', '根目录 文件根目录 顶层目录'],
  ['offline', '离线助手 不在线的助手 哪些助手不在线 离线的助手'],
  ['queue', '排队消息 发送队列 待发送消息 排队中的消息 消息队列'],
  ['readers', '阅读状态 消息阅读状态 已读状态 消息已读状态 谁读了这条消息'],
  ['thread', '话题 线程回复 当前话题 最新话题'],
  ['gallery', '照片图库 会话照片 会话相册 相册 聊天图片'],
  ['members', '会话成员 本群成员 群成员 成员列表'],
  ['activity', '会话活动 群活动 最新动态'],
  ['reply', '引用回复 回复上一条 引用上一条消息'],
  ['attach', '添加附件 选择附件 附件选择 上传附件 选择文件'],
]);
const pages = index([
  ['home', '首页 主页 主界面 主页面 主屏幕 首頁 手页 首业 home'],
  ['inbox', '需要你关注 需要我关注的 有什么需要我关注的 需要我处理的事情 有什么需要我确认的 还有什么没处理 我的待办 待办 待处理与提醒'],
  ['reminders', '助手主动消息 主动消息 助手给我发了什么 主动提醒 助手提醒 我的提醒'],
  ['assistants', '找个助手 我的助手 助手 助手首页 助手列表'],
  ['recent_chat', '继续对话 接着刚才聊 回去继续聊 继续聊 继续聊天'],
  ['approvals', '待审批 审批列表'],
  ['questions', '待回复 待回答'],
  ['mentions', '艾特我的消息 提到我的消息'],
  ['unread', '未读消息 未读会话'],
  ['teams', '我的团队 团队 团队列表'],
  ['workbench', '工作台'],
  ['files', '我的文件 个人文件'],
  ['chat_tasks', '会话任务'],
  ['chat_files', '会话文件'],
  ['chat_context', '会话上下文'],
  ['archived_chats', '已归档会话 已归档的会话 已归档对话 会话归档列表'],
  ['chat_topics', '切换会话 管理会话 独立会话 会话列表 切换与管理会话'],
  ['reminder_settings', '提醒设置 助手提醒设置'],
  ['account', '账号与连接 账号设置'],
  ['archived_tasks', '已归档任务 已归档任务房间'],
]);
const named: [string,RegExp][] = [
  ['all_messages', /^(?:全局搜索|跨会话搜(?:索)?|搜索所有会话(?:里的)?|搜全部消息)(.+)$/u],
  ['team_members', /^(.+?)团队的?成员$/u],
  ['team_tasks', /^(.+?)团队的?任务$/u],
  ['project_tasks', /^(.+?)项目(?:的?任务)?$/u],
  ['topic', /^(?:名为|叫)?(.+?)(?:独立会话|子会话)$/u],
  ['folder', /^(.+?)(?:文件夹|目录)$/u],
  ['artifact_type', /^(?:所有|生成的|最近的)?(pdf|pptx?|docx?|xlsx?|word|excel|图片|视频)(?:格式的?|类型的?)?(?:文件|产物|文档)?$/u],
  ['mention', /^(?:艾特|提及)(.+)$/u],
];

// Only the local transcript can supply draft content. Empty means no safe payload.
export function draftContent(words: string): string | undefined {
  const text = words.trim();
  const prefix = text.match(/^(?:请你?|麻烦你?)?(?:帮我|给我)?(?:在|往|向)?(?:(?:当前)?(?:助手|聊天|消息)?输入框(?:里|中)?\s*[，,：:]?\s*)?(?:填入|填写|输入(?!框|法)|写入|填上|写上)(?:一下)?(?:以下内容|这段话)?[\s，,：:]*/u);
  if (prefix) return text.slice(prefix[0].length);
  const suffix = text.match(/^(?:请你?|麻烦你?)?(?:帮我|给我)?把(.+?)(?:填入|填到|写入|写到|放到|输入到)(?:当前)?(?:助手|聊天|消息)?输入框(?:里|中)?[。！!]*$/u);
  if (suffix) return suffix[1];
  if (/输入框[里中]?(?:写上|写入|填写|填上|输入)|(?:放到|写到|输入到)(?:当前)?(?:助手|消息|聊天)?输入框|填入|填到|只填|仅填|只输入|只写草稿|不要发送|别发送|先别发|不要发出去|不发送|别发出去/u.test(text.replace(/[\s，,。]/gu,''))) return '';
}

export function quickNavigation(text: string): Destination | undefined {
  if (draftContent(text) !== undefined) return;
  const key = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const prefix = key.match(/^(?:请你?|麻烦你?)?(?:帮我|给我|我想|我要|带我)?(?:打开|进入|跳转到|跳到|前往|返回到|返回|回到|回|转到|切换到|切到|导航到|带我去|去看看|去看|去|查找|查一下|找一下|找|看一下|查看|看看|看|显示|定位到|切回|进一下|帮我去|带我回到)?(?:一下)?/u)?.[0] ?? '';
  const match = prefix && !/^(?:请|麻烦|帮我)$/.test(prefix);
  const title = key.slice(prefix.length).replace(/(吧|啊|呀|好吗|可以吗)$/u,'').replace(/^(?:这个|当前|本)会话的?/, '会话');
  const scope = scopes.get(key) ?? scopes.get(title);
  if (scope) return {action:'locate',scope};
  if (/^任务(首页|看板|列表|动态|进展)$/.test(title) || title === '最近有什么进展') return { action: 'open_task_board' };
  if (/^(我的)?产物(页面|列表)?$/.test(title)) return { action: 'open_artifacts' };
  if (/^(进行中|正在执行|运行中)的?任务$/.test(title)) return {action:'filter_tasks',scope:'active'};
  if (/^(阻塞|卡住|受阻)的?任务$/.test(title)) return {action:'filter_tasks',scope:'blocked'};
  if (/^(待审核|待验收)的?任务$/.test(title)) return {action:'filter_tasks',scope:'review'};
  const target = pages.get(title);
  if (target) return { action: 'open_page', target };
  if (/^搜索所有会话(?:里的)?.+/.test(title) && !/然后|并且|删除|发送|取消/.test(title)) {
    return {action:'locate', scope:'all_messages', target:title.replace(/^搜索所有会话(?:里的)?/, '')};
  }
  if (/然后|并且|删除|发送|取消|不要|不是|分享|转发|批准|拒绝|归档|别打开|别去|^(搜索|搜一下|搜|关闭|别|不)/.test(title)) return;
  for (const [scope,pattern] of named) {
    const term = title.match(pattern)?.[1];
    if (term && !['我的','这个','当前','指定','全部','所有'].includes(term)) return { action:'locate',scope,target:term };
  }
  if (!match) return;
  const name = title.match(/^(.{2,48}?)(?:的)?任务(?:详情)?$/)?.[1];
  if (!name || /当前|这个|上一个|最近|昨天|今天|所有|全部|我的|正在进行|未完成|已完成|然后|并且|发送|删除|转发|分享|发布/.test(name)) return;
  return { action: 'open_task', target: name };
}
