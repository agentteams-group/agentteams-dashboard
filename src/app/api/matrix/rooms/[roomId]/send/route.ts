// PUT /api/matrix/rooms/[roomId]/send - Send message to room
import { createHash } from 'node:crypto';
import { ROOM_FILE, ROOM_URI, attachmentSuffix, validRoomRef } from '@/lib/room-file';
import { NextRequest, NextResponse } from 'next/server';
import { getMatrixHomeserver, getAccessToken } from '../../../proxy-helper';
import { READ_AUDIENCE_KEY } from '@/lib/message-read-status';
import { CONTROL_KEY } from '@/lib/direct-execution';
import { GROUP_CONTROL_EVENT, isGroupControl } from '@/lib/group-execution';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const { roomId } = await params;
    const homeserver = getMatrixHomeserver(request);
    const accessToken = getAccessToken(request);

    const body = await request.json();
    const { msgtype = 'm.text', body: messageBody, format, formatted_body: formattedBody, url: mediaUrl, filename, info, 'm.mentions': mentions, 'm.relates_to': relatesTo, 'm.new_content': newContent, 'com.agentteams.long_message': longMessage, 'com.agentteams.file_refs': fileRefs, 'com.agentteams.artifact_comment': artifactComment } = body;

    if (!messageBody) {
      return NextResponse.json({ error: 'Missing message body' }, { status: 400 });
    }

    const control = body[CONTROL_KEY];
    const answer = body['com.agentteams.answer'];
    if (answer !== undefined && (!answer || typeof answer !== 'object' || Array.isArray(answer)
      || typeof answer.confirmation_id !== 'string' || !answer.confirmation_id.trim()
      || typeof answer.answer !== 'string')) {
      return NextResponse.json({ error: 'Invalid confirmation answer' }, { status: 400 });
    }
    if (control !== undefined && (!control || typeof control !== 'object'
      || !['stop', 'steer'].includes(control.action)
      || typeof control.run_id !== 'string' || !control.run_id
      || typeof control.agent_id !== 'string' || !control.agent_id)) {
      return NextResponse.json({ error: 'Invalid execution control' }, { status: 400 });
    }

    const ref = typeof mediaUrl === 'string' && mediaUrl.startsWith(ROOM_URI) ? mediaUrl.slice(ROOM_URI.length) : null;
    if (ref !== null && (!validRoomRef(ref) || ref.split('/')[0] !== createHash('sha256').update(roomId).digest('hex')
        || !Number.isSafeInteger(info?.size) || info.size <= 0 || typeof messageBody !== 'string')) {
      return NextResponse.json({ error: '会话附件与当前房间不匹配' }, { status: 400 });
    }
    const group = body[GROUP_CONTROL_EVENT];
    const groupMedia = group?.action === 'steer' && ['m.image', 'm.file'].includes(msgtype)
      && (ref !== null || typeof mediaUrl === 'string' && /^mxc:\/\/[^/\s]+\/[^/\s]+$/.test(mediaUrl));
    if (group !== undefined && (!isGroupControl(group) || control || answer
      || (!groupMedia && (msgtype !== 'm.text' || mediaUrl)) || (fileRefs && group.action !== 'steer')
      || typeof messageBody !== 'string' || !messageBody.trim() || newContent || longMessage || artifactComment)) {
      return NextResponse.json({ error: 'Invalid group execution control' }, { status: 400 });
    }
    const first = typeof body.topicTransaction === 'string' && /^[a-zA-Z0-9_-]{16,90}$/.test(body.topicTransaction);
    const txnId = first && !group ? 'topic_' + body.topicTransaction : group ? `agentteams_group_${group.transaction_id}` : `agentteams_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const encodedRoomId = encodeURIComponent(roomId);
    const targetUrl = `${homeserver}/_matrix/client/v3/rooms/${encodedRoomId}/send/${group ? GROUP_CONTROL_EVENT : 'm.room.message'}/${txnId}`;

    const messageContent: Record<string, unknown> = {
      msgtype,
      body: messageBody,
    };
    const replyTarget = relatesTo?.['m.in_reply_to']?.event_id;
    if (msgtype === 'm.text' && relatesTo?.is_falling_back !== true
      && typeof messageBody === 'string' && typeof replyTarget === 'string' && replyTarget.startsWith('$')) {
      // Matrix clients may omit the optional plaintext reply quote. Preserve it
      // for text-only runtimes when the user is replying to a real reminder.
      const lookup = { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(3500) };
      try {
        const original = await fetch(`${homeserver}/_matrix/client/v3/rooms/${encodedRoomId}/event/${encodeURIComponent(replyTarget)}`, lookup);
        if (original.ok) {
          const parent = await original.json();
          const marker = parent.content?.['org.agentteams.assistant_reminder'];
          if (parent.event_id === replyTarget && parent.type === 'm.room.message' && !parent.unsigned?.redacted_because
            && typeof marker?.requestId === 'string' && typeof marker.recipient === 'string'
            && typeof parent.sender === 'string' && /^@[^<>\s]+$/.test(parent.sender)
            && parent.content.msgtype === 'm.text' && typeof parent.content.body === 'string') {
            const identity = await fetch(`${homeserver}/_matrix/client/v3/account/whoami`, lookup);
            if (identity.ok && (await identity.json()).user_id === marker.recipient && parent.sender !== marker.recipient) {
              const quote = parent.content.body.slice(0, 12000).replace(/\r\n?/g, '\n').replace(/\n/g, '\n> ');
              messageContent.body = `> <${parent.sender}> ${quote}\n\n${messageBody}`;
            }
          }
        }
      } catch {
        // The Matrix reply relation still carries the original reference.
      }
    }
    if (control) messageContent[CONTROL_KEY] = {
      action: control.action, run_id: control.run_id, agent_id: control.agent_id,
    };
    if (answer) messageContent['com.agentteams.answer'] = answer;
    if (group) Object.assign(messageContent, { version: group.version, action: group.action, targets: group.targets });

    if (body.track_read_status === true && group?.action !== 'stop' && relatesTo?.rel_type !== 'm.replace') {
      // Capture membership before sending; historical messages never consult
      // today's room membership. Failure only omits this optional status.
      try {
        const response = await fetch(`${homeserver}/_matrix/client/v3/rooms/${encodedRoomId}/joined_members`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(5000),
          cache: 'no-store',
        });
        if (response.ok) {
          const { joined } = await response.json();
          const agents = new Set(Array.isArray(body.agent_user_ids) ? body.agent_user_ids : []);
          const humans = new Set(Array.isArray(body.human_user_ids) ? body.human_user_ids : []);
          if (joined && typeof joined === 'object') {
            messageContent[READ_AUDIENCE_KEY] = {
              version: 1,
              members: Object.entries(joined).map(([userId, profile]) => ({
                user_id: userId,
                display_name: (profile as { display_name?: string }).display_name || userId.split(':')[0].slice(1),
                kind: agents.has(userId) ? 'agent' : humans.has(userId) ? 'human' : 'member',
              })),
            };
          }
        }
      } catch {
        console.warn('Could not capture the message read audience');
      }
    }

    if (format && formattedBody) {
      messageContent.format = format;
      messageContent.formatted_body = formattedBody;
    }
    if (ref) {
      const item = { ref, name: typeof filename === 'string' && filename || messageBody, size: info.size };
      messageContent[ROOM_FILE] = item;
      messageContent.msgtype = 'm.text';
      messageContent.body = messageBody + attachmentSuffix(item);
      delete messageContent.format;
      delete messageContent.formatted_body;
    } else if (mediaUrl) {
      messageContent.url = mediaUrl;
    }
    if (typeof filename === 'string' && filename && ['m.image', 'm.file', 'm.video', 'm.audio'].includes(msgtype)) {
      messageContent.filename = filename;
    }
    if (info) {
      messageContent.info = info;
    }
    if (mentions) {
      messageContent['m.mentions'] = mentions;
    }
    // Thread replies (m.thread), inline replies (m.in_reply_to) and edits
    // (m.replace) all travel via m.relates_to; m.new_content carries the
    // replacement body for edits.
    if (relatesTo) {
      messageContent['m.relates_to'] = relatesTo;
    }
    if (newContent) {
      messageContent['m.new_content'] = newContent;
    }
    // Long-message fallback metadata (upstream F7): full text uploaded as an
    // attachment when a reply exceeds the 64KB threshold.
    if (longMessage) {
      messageContent['com.agentteams.long_message'] = longMessage;
    }
    // Chat file references (#87): workspace files attached to the outbound
    // message so the agent run can access them in context.
    if (fileRefs) {
      messageContent['com.agentteams.file_refs'] = fileRefs;
    }
    // 工件位置级评论（F6.2）：锚点元数据随消息携带（Stateless 安全），
    // 消息正文同时进房间时间线（「成果沉淀对话流」）。
    if (artifactComment && typeof artifactComment === 'object') {
      messageContent['com.agentteams.artifact_comment'] = artifactComment;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(targetUrl, {
        method: 'PUT',
        signal: controller.signal,
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messageContent),
      });

      const resultData = await res.arrayBuffer();
      const responseHeaders = new Headers();
      const resCT = res.headers.get('content-type');
      if (resCT) responseHeaders.set('content-type', resCT);

      return new NextResponse(resultData, {
        status: res.status,
        headers: responseHeaders,
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
