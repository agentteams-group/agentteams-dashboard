import { apiUrl } from './api-base';

export const ROOM_FILE = 'com.agentteams.room_file';
export const ROOM_URI = 'room-file:';
export function validRoomRef(ref: unknown): ref is string {
  return typeof ref === 'string' && /^[a-f0-9]{64}\/[a-f0-9]{32}$/.test(ref);
}
export interface RoomAttachment { ref: string; name: string; size: number }
export function roomAttachment(content?: Record<string, unknown>): RoomAttachment | undefined {
  const item = content?.[ROOM_FILE] as Partial<RoomAttachment> | undefined;
  if (item && validRoomRef(item.ref) && typeof item.name === 'string' && item.name &&
    typeof item.size === 'number' && Number.isSafeInteger(item.size) && item.size > 0) return item as RoomAttachment;
}
export function attachmentSuffix(item: RoomAttachment) {
  return '\n\n[会话附件 ' + JSON.stringify(item.name) + ' · ' + item.size + ' bytes] GET /api/v1/room-files/' + item.ref +
    ' （基于 AGENTTEAMS_CONTROLLER_URL，使用当前 Agent 的 Matrix Bearer 身份验证，勿输出凭证）';
}

// Only the opaque reference is sent to Matrix. Keep the private source in
// memory on this draft until the user sends it to a specific room.
interface PersonalSource { human: string; path: string; size: number; etag?: string }
const sources = new WeakMap<File, PersonalSource>();
export function personalDraft(name: string, source: PersonalSource) {
  const file = new File([], name, { type: 'application/octet-stream' });
  Object.defineProperty(file, 'size', { value: source.size });
  sources.set(file, source);
  return file;
}
export function personalSource(file: File) { return sources.get(file); }

async function transfer(token: string, query: URLSearchParams, body?: BodyInit, signal?: AbortSignal) {
  const res = await fetch(apiUrl('/api/matrix/room-file') + '?' + query, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token }, body, signal, cache: 'no-store',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.message || '会话附件传输失败，请检查会话权限和文件大小');
  }
  return res;
}
export async function putRoomFile(token: string, room: string, file: File) {
  const source = personalSource(file);
  const query = new URLSearchParams({ room });
  if (source) query.set('copy', '1');
  const result = await (await transfer(token, query, source ? JSON.stringify(source) : file)).json();
  if (!validRoomRef(result.ref) || result.size !== file.size) throw new Error('会话附件未完整保存');
  return { content_uri: ROOM_URI + result.ref };
}
export async function readRoomFile(token: string, item: RoomAttachment, signal?: AbortSignal) {
  if (!validRoomRef(item.ref)) throw new Error('附件引用无效');
  const res = await transfer(token, new URLSearchParams({ ref: item.ref }), undefined, signal);
  const blob = await res.blob();
  if (blob.size !== item.size) throw new Error('文件未完整下载');
  return blob;
}
export async function downloadRoomFile(token: string, item: RoomAttachment) {
  const blob = await readRoomFile(token, item);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = item.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
