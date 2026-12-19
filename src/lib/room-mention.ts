import type { MatrixEvent } from './matrix-api';

export function mentionsUser(event: MatrixEvent, userId: string): boolean {
  if (!userId || event.type !== 'm.room.message' || event.sender === userId) return false;
  const content = (event.content['m.new_content'] ?? event.content) as Record<string, unknown>;
  const mention = content['m.mentions'] as { user_ids?: string[]; room?: boolean } | undefined;
  return mention?.user_ids?.includes(userId) || mention?.room === true;
}
