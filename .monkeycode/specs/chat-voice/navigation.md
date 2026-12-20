# 持续语音与 Controller 接口对照

网页在本地识别语音，能明确定位的常用页面先走本地路由。需要分类时，通过 `POST /api/agentteams/navigation/resolve` 转发到 Controller 的 `POST /api/v1/navigation/resolve`。代理保留登录校验，使用聊天凭据，拒绝重定向。请求只携带转写和当前状态。

| 请求字段 | 约定 |
|---|---|
| text | 当前分句的转写，含上次未说完的部分。Controller 接受 1 到 300 个字符 |
| page | 持续模式传 chat |
| mode | continuous。省略时仍使用单次导航协议 |
| running | 当前助手会话是否有运行中的执行。已结束的执行传 false |

| 返回动作 | 页面行为 |
|---|---|
| open_*、search | 按 target 和 scope 定位页面或对象。同名任务先展示候选，支持序号或关键词追问 |
| hold、ignore | 分别表示等待续说、忽略本句 |
| send | 空闲会话发送原始转写 |
| supplement | 向当前执行补充原始转写 |
| queue | 新请求排队，保留当前执行 |
| confirm | 暂停监听并等待确认。空闲时发送，执行中排队。用户退出不发送 |

“停止当前执行”单独核对执行身份并要求确认。切换会话或执行发生变化时，旧确认失效。非助手页面仅导航。解析失败时暂停并提示未发送。Controller 上游使用显式语音模型配置，否则优先读取当前 Manager 模型，再回退到默认模型。

旧 Controller 仅支持单次导航。请先升级 Controller 再启用持续语音的发送、补充和排队能力。新接口只返回动作，实际发送仍走会话权限及原有消息通道。
