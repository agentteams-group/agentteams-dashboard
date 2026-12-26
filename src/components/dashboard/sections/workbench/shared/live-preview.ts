import { useQuery } from '@tanstack/react-query';
import { requestJson } from '@/lib/api-base';
import { fileUrl, type NodeFile } from '../../task-node-artifacts';

export function isDraft(entry: NodeFile) {
  return entry.file.kind === 'intermediate' && entry.file.name.startsWith('preview/');
}

export function liveDraft(entries: NodeFile[], selected?: NodeFile) {
  const candidates = entries.filter(item => isDraft(item) && !item.file.sensitive && item.task.status === 'in_progress');
  const same = selected && candidates.find(item => item.task.runId === selected.task.runId && item.file.name === selected.file.name);
  return same ?? (candidates.length === 1 ? candidates[0] : undefined);
}

export type EditRegion = { x: number; y: number; width: number; height: number; startedAt: number };

function readRegion(value: unknown): EditRegion | undefined {
  if (!value || typeof value !== 'object') return;
  const { x, y, width, height, startedAt } = value as EditRegion;
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0
    || x + width > 1 || y + height > 1 || !Number.isSafeInteger(startedAt) || startedAt <= 0) return;
  return { x, y, width, height, startedAt };
}

export function readPosition(text: string, entry: NodeFile): { page?: number; editing?: EditRegion; seconds?: number; endSeconds?: number } | undefined {
  if (!text || text.length > 4096 || !entry.file.version) return;
  try {
    const data = JSON.parse(text);
    if (data?.name !== entry.file.name || data.version !== entry.file.version) return;
    // Older drafts stored the locator directly on the receipt.
    const location = 'location' in data ? data.location : data;
    if (!location || typeof location !== 'object' || Array.isArray(location)) return;
    const { page, seconds, endSeconds } = location;
    if (Number.isSafeInteger(page) && page > 0 && seconds === undefined && endSeconds === undefined) {
      const editing = readRegion(location.editing);
      return { page: Number(page), ...(editing && { editing }) };
    }
    if (!Number.isFinite(seconds) || seconds < 0 || page !== undefined) return;
    if (endSeconds === undefined) return { seconds: Number(seconds) };
    if (Number.isFinite(endSeconds) && endSeconds > seconds) {
      return { seconds: Number(seconds), endSeconds: Number(endSeconds) };
    }
  } catch { /* A missing or incomplete locator leaves the viewer where it was. */ }
}

export function useLivePosition(entry: NodeFile | undefined, locators: NodeFile[]) {
  const locator = entry && !entry.file.sensitive && locators.find(item => item.task.runId === entry.task.runId
    && item.task.teamId === entry.task.teamId && !item.file.sensitive && item.file.kind === 'intermediate');
  const url = locator ? fileUrl(locator.task, locator.file, true) : undefined;
  const { data } = useQuery({
    queryKey: ['task-file-text', url],
    queryFn: ({ signal }) => requestJson<{ text?: string; sensitive?: boolean }>(url!, signal),
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
  });
  return entry && url && !data?.sensitive && data?.text ? readPosition(data.text, entry) : undefined;
}
