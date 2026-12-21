import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixApi } from '@/lib/matrix-api';
import { useHitlInboxStore, type HitlConfirmation } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { ConfirmationCard } from './chat/confirmation-card';
import { buildConfirmationReply, type ConfirmationAnswerField } from './chat/confirmation-reply';

export function HomeApproval({ item, close }: { item: HitlConfirmation; close: () => void }) {
  const { historySession } = useMatrixStore();
  const access = useChatRoomAccess();
  async function send(content: string, answer?: ConfirmationAnswerField) {
    const session = useMatrixStore.getState();
    if (
      !session.isLoggedIn ||
      session.historySession !== historySession ||
      useHitlInboxStore.getState().confirmations[item.id] !== item
    )
      return false;
    const reply = buildConfirmationReply(content, item.sender, [item.sender], !!answer);
    const receipt = await matrixApi.sendMessage(
      session.homeserver,
      session.accessToken,
      item.roomId,
      reply.content,
      {
        mentions: { user_ids: [item.sender] },
        relatesTo: { rel_type: 'm.reference', event_id: item.eventId },
        'com.agentteams.answer': answer && { ...answer, agent_id: item.sender },
      },
    );
    return !!receipt.event_id && useMatrixStore.getState().historySession === historySession;
  }
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent className="overflow-y-auto p-5">
        <SheetHeader>
          <SheetTitle>处理审批</SheetTitle>
          <SheetDescription>{item.sender}</SheetDescription>
        </SheetHeader>
        {access.state === 'joined' && access.joinedRooms?.includes(item.roomId) ? (
          <ConfirmationCard
            payload={{ ...item, resolutionKey: item.id, sourceEventId: item.eventId }}
            onApprove={send}
            onReject={send}
          />
        ) : (
          <p>{access.state === 'checking' ? '正在检查房间权限…' : '当前无法在此房间审批'}</p>
        )}
        <button onClick={() => openChatRoom(item.roomId)}>查看原对话 ›</button>
      </SheetContent>
    </Sheet>
  );
}
