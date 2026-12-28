'use client';

import { Bot, CircleCheck, Clock, LoaderCircle, RotateCcw } from 'lucide-react';
import { useId, useMemo } from 'react';
import { AccountAvatar } from '@/components/dashboard/account-avatar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { criticalPathOf, layoutProjectDag, type ProjectDag } from '@/lib/project-dag';

/** SVG node colors, keyed by status. Callers pass their own table
 * (task-board statuses vs workflow statuses) so the renderer stays shared. */
export interface DagNodeColor {
  fill: string;
  stroke: string;
  text: string;
}

/** 卡住状态（F5.1）：blocked / revision → 红色警示描边 + 定位入口。 */
const STUCK_STATUSES = new Set(['blocked', 'revision']);

export interface DagNodeDetails {
  status: string;
  summary: string;
  description: string;
}

const CRITICAL_STROKE = '#f59e0b';
const ATTENTION_NODE_ACCENT = { accent: '#EE7D89', ink: '#A23C50' };
const HORIZONTAL_NODE_ACCENTS: Record<string, { accent: string; ink: string }> = {
  completed: { accent: '#07C160', ink: '#058742' },
  in_progress: { accent: '#F4BD2B', ink: '#795800' },
  revision: ATTENTION_NODE_ACCENT,
  failed: ATTENTION_NODE_ACCENT,
  blocked: ATTENTION_NODE_ACCENT,
};
const NEUTRAL_NODE_ACCENT = { accent: '#94A3B8', ink: '#475569' };

/**
 * Shared top-down DAG renderer (dependency graph as an SVG). Used by the
 * task board (MinIO data) and the projects section (workflow API data).
 *
 * Layout is computed inside via layoutProjectDag; pass `dag` plus a
 * status→color table. Ready nodes (all deps completed, from `next`) get a
 * cyan dashed border + dot.
 *
 * F5.1 编排可视化强化：
 * - 节点显示责任 Agent（assignee 副行）；
 * - 卡住节点（blocked/revision）红色警示描边，onStuckNodeClick 提供定位
 *   入口（跳对应 Agent 会话）；
 * - 条件边（conditional）虚线；
 * - 关键路径（最长链）节点/边 amber 高亮；
 * - onNodeClick 供上层做接力卡/会话跳转。
 */
export function ProjectDagSvg({
  dag,
  nodeColors,
  nodeWidth = 190,
  nodeHeight = 40,
  gapY = 64,
  title,
  onNodeClick,
  onStuckNodeClick,
  currentNodeId,
  selectedNodeId,
  focus,
  taskRoutes,
  neutral = false,
  colorByStatus = false,
  statusLabels,
  horizontalDetails,
  scale = 1,
}: {
  dag: ProjectDag;
  nodeColors: Record<string, DagNodeColor>;
  nodeWidth?: number;
  nodeHeight?: number;
  gapY?: number;
  /** aria-label for the rendered graph. */
  title?: string;
  /** 节点点击（任意节点：接力卡双向跳转入口）。 */
  onNodeClick?: (_nodeId: string) => void;
  /** 卡住节点点击（跳对应 Agent 会话）；未传时卡住节点仍只有警示样式。 */
  onStuckNodeClick?: (_nodeId: string) => void;
  currentNodeId?: string;
  selectedNodeId?: string;
  focus?: { nodes: ReadonlySet<string>; edges: ReadonlySet<ProjectDag['edges'][number]> };
  taskRoutes?: boolean;
  neutral?: boolean;
  colorByStatus?: boolean;
  statusLabels?: Record<string, string>;
  horizontalDetails?: ReadonlyMap<string, DagNodeDetails>;
  scale?: number;
}) {
  const W = nodeWidth;
  const H = nodeHeight;
  const GY = gapY;
  const horizontal = !!horizontalDetails;

  // Per-instance marker id — the task board and the projects topo view can
  // render on the same page; a shared document id would make url(#...) always
  // resolve to the first instance.
  const markerId = useId();
  const layout = useMemo(
    () => layoutProjectDag(dag, { nodeWidth: W, nodeHeight: H, gapY: GY, centerLayers: neutral, direction: horizontal ? 'horizontal' : undefined, gapX: horizontal ? 96 : undefined, padding: horizontal ? 20 : undefined }),
    [dag, W, H, GY, neutral, horizontal],
  );
  const critical = useMemo(() => criticalPathOf(dag), [dag]);
  const { width, height, positions } = layout;
  const renderedHeight = !horizontal && currentNodeId && dag.nodes.length ? Math.max(...dag.nodes.map(node => (positions.get(node.id)?.y ?? 0) + H + (node.assignee ? 12 : 0))) + 12 : height;

  if (dag.nodes.length === 0) return null;

  return (
    <svg
      width={width * scale}
      height={renderedHeight * scale}
      viewBox={`0 0 ${width} ${renderedHeight}`}
      role={onNodeClick || onStuckNodeClick ? 'group' : 'img'}
      aria-label={title ?? '项目任务依赖图'}
    >
      {dag.edges.map((e, i) => {
        const a = positions.get(e.source);
        const b = positions.get(e.target);
        if (!a || !b) return null;
        const x1 = a.x + W / 2;
        const y1 = a.y + H + (dag.nodes.find(node => node.id === e.source)?.assignee ? 12 : 0);
        const x2 = b.x + W / 2;
        const y2 = b.y;
        const my = (y1 + y2) / 2;
        const sourceY = a.y + H / 2;
        const targetY = b.y + H / 2;
        const midX = (a.x + W + b.x) / 2;
        const curve = Math.sign(targetY - sourceY) * Math.min(10, Math.abs(targetY - sourceY) / 2);
        const horizontalPath = curve
          ? `M ${a.x + W} ${sourceY} H ${midX - 10} Q ${midX} ${sourceY} ${midX} ${sourceY + curve} V ${targetY - curve} Q ${midX} ${targetY} ${midX + 10} ${targetY} H ${b.x}`
          : `M ${a.x + W} ${sourceY} H ${b.x}`;
        // Fan adjacent edges out smoothly. Route long links above the
        // columns so intermediate cards cannot cover the dependency line.
        const right = a.x + W;
        const lane = 3 + (i % 7) * 2;
        const route = b.x - right === 96
          ? `M ${right} ${sourceY} C ${right + 44} ${sourceY}, ${b.x - 44} ${targetY}, ${b.x} ${targetY}`
          : `M ${right} ${sourceY} h ${lane} V ${lane} H ${b.x - lane} V ${targetY} H ${b.x}`;
        const highlighted = focus?.edges.has(e);
        const edgePath = horizontal ? (taskRoutes ? route : horizontalPath)
          : neutral ? `M ${x1} ${y1} V ${my} H ${x2} V ${y2}` : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
        const onCritical = !neutral && critical.has(e.source) && critical.has(e.target);
        return (
          <path
            key={`edge-${i}`}
            d={edgePath}
            fill="none"
            stroke={highlighted ? 'var(--action-primary)' : neutral ? 'var(--muted-foreground)' : onCritical ? CRITICAL_STROKE : 'rgba(148,163,184,0.55)'}
            strokeWidth={highlighted || onCritical ? 2 : 1.2}
            data-input-link={e.inputOnly || undefined}
            strokeDasharray={e.inputOnly || (!neutral && e.conditional) ? '4 3' : undefined}
            markerEnd={`url(#${markerId})`}
            opacity={highlighted === false ? 0.14 : onCritical ? 0.95 : undefined}
          />
        );
      })}
      <defs>
        <marker id={markerId} markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
          <path d="M0,0 L7,3 L0,6 Z" fill={neutral ? 'var(--muted-foreground)' : 'rgba(148,163,184,0.7)'} />
        </marker>
      </defs>
      {dag.nodes.map((n) => {
        const p = positions.get(n.id);
        if (!p) return null;
        const colors = nodeColors[n.status] ?? nodeColors.unknown;
        const stuck = STUCK_STATUSES.has(n.status);
        const onCritical = critical.has(n.id);
        const clickable = Boolean(onNodeClick || (stuck && onStuckNodeClick));
        // ~14 CJK glyphs at 11px fit inside the default 190px node width.
        const maxLabel = statusLabels ? Math.floor((W - 92) / 12) : neutral && n.status === 'completed' ? Math.floor((W - 52) / 12) : W === 190 ? 14 : Math.floor((W - 32) / 12);
        const label = n.title.length > maxLabel ? `${n.title.slice(0, maxLabel)}…` : n.title;
        const owner = n.assignee?.replace(/^@([^:]+):.*$/, '$1');
        const assignee = owner && owner.length > 16 ? `${owner.slice(0, 16)}…` : owner;
        const details = horizontalDetails?.get(n.id);
        const presentation = details?.status;
        const selected = n.id === selectedNodeId;
        const visualStatus = presentation === '待返工' ? 'revision' : n.status;
        const running = visualStatus === 'in_progress';
        const HorizontalIcon = running ? LoaderCircle : visualStatus === 'completed' ? CircleCheck : visualStatus === 'revision' ? RotateCcw : Clock;
        const { accent, ink } = HORIZONTAL_NODE_ACCENTS[visualStatus] ?? NEUTRAL_NODE_ACCENT;
        const handleClick = () => {
          if (stuck && onStuckNodeClick) onStuckNodeClick(n.id);
          else onNodeClick?.(n.id);
        };
        const node = (
          <g
            key={n.id}
            opacity={focus && !focus.nodes.has(n.id) ? 0.32 : undefined}
            onClick={clickable ? handleClick : undefined}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={clickable ? `${n.title} · ${horizontal ? presentation || '待办' : n.assignee || '未分配'}` : undefined}
            aria-pressed={clickable ? n.id === selectedNodeId : undefined}
            data-current={n.id === currentNodeId || undefined}
            onKeyDown={clickable ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleClick(); } } : undefined}
            className={clickable ? 'cursor-pointer focus-visible:outline-ring' : undefined}
          >
            {horizontal ? <>
              {!clickable && <title>{n.title}</title>}
              <rect x={p.x} y={p.y} width={W} height={H} rx={10} fill="var(--card)"
                stroke={focus?.nodes.has(n.id) ? 'var(--action-primary)' : undefined} strokeWidth={selected ? 2 : 1}
                style={{ filter: `drop-shadow(-3px 0 0 ${accent}) drop-shadow(0 2px 2px #23424316)` }} />
              <foreignObject x={p.x + 14} y={p.y} width={W - 28} height={H}>
                <div className="flex h-full min-w-0 flex-col justify-center gap-0.5 overflow-hidden text-foreground">
                  <div className={`flex min-w-0 items-center gap-1.5${selected ? ' pr-3' : ''}`}>
                    <HorizontalIcon className={`size-3.5 shrink-0 dark:brightness-150${running ? ' motion-safe:animate-spin' : ''}`}
                      style={{ color: ink }} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-sm leading-4 font-semibold">{taskRoutes ? n.title.replace(/^[^｜|]{1,80}#\d+\s*[｜|]\s*(?=\S)/, '') : n.title}</span>
                    {n.status !== 'completed' && presentation && <span className="max-w-24 shrink-0 truncate rounded-full px-1.5 text-xs leading-4 dark:brightness-150"
                      style={{ color: ink, backgroundColor: `color-mix(in srgb, ${accent} 14%, var(--card))` }}>{presentation}</span>}
                  </div>
                  {details?.summary && <p className="truncate pl-5 text-xs leading-3.5 text-muted-foreground">{details.summary}</p>}
                  <div className="flex min-w-0 items-center gap-1.5 text-xs leading-3.5 text-muted-foreground">
                    {owner
                      ? <AccountAvatar kind="agent" name={owner} className="size-4 shrink-0 rounded-md" />
                      : <Bot className="size-3 shrink-0" aria-hidden="true" />}
                    <span className="truncate">{owner || '待分配'}</span>
                  </div>
                </div>
              </foreignObject>
              {selected && <circle cx={p.x + W - 18} cy={p.y + 10} r={3.5}
                fill="var(--foreground)" stroke="var(--card)" strokeWidth={2} aria-hidden="true" />}
            </> : <>
            <title>{stuck ? `${n.title}（卡住 — 点击定位责任 Agent）` : n.title}</title>
            {!neutral && n.id === currentNodeId && <rect x={p.x - 4} y={p.y - 4} width={W + 8} height={H + (assignee ? 12 : 0) + 8} rx={10} fill="none" stroke="currentColor" strokeDasharray="4 3" opacity={0.6} />}
            <rect
              x={p.x}
              y={p.y}
              width={W}
              height={H + (assignee ? 12 : 0)}
              rx={7}
              fill={colorByStatus ? `color-mix(in srgb, ${colors.stroke} 9%, var(--card))` : statusLabels && ['in_progress', 'completed'].includes(n.status) ? 'rgba(16,185,129,0.06)' : neutral ? 'var(--card)' : colors.fill}
              stroke={colorByStatus ? colors.stroke : statusLabels && ['in_progress', 'completed'].includes(n.status) ? '#10b981' : neutral ? 'var(--border)' : n.id === selectedNodeId ? 'currentColor' : stuck ? '#ef4444' : onCritical ? CRITICAL_STROKE : n.ready ? '#22d3ee' : colors.stroke}
              strokeWidth={colorByStatus && n.id === selectedNodeId ? 2 : neutral ? 1 : n.id === selectedNodeId ? 2 : stuck ? 2.2 : onCritical && !n.ready ? 1.8 : n.ready ? 1.8 : 1}
              strokeDasharray={!neutral && n.ready ? '5 3' : undefined}
            />
            {neutral && !statusLabels && n.status === 'completed' && <path data-completed="true" aria-label="已完成" d={`M ${p.x + W - 20} ${p.y + 14} l 3 3 l 6 -6`} fill="none" stroke="#16a34a" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            {statusLabels && <g><rect x={p.x + W - 62} y={p.y + 9} width={52} height={19} rx={5} fill={['in_progress', 'completed'].includes(n.status) ? 'rgba(16,185,129,0.15)' : 'var(--muted)'} /><text x={p.x + W - 36} y={p.y + 22} textAnchor="middle" fontSize={10} fill={['in_progress', 'completed'].includes(n.status) ? '#047857' : 'var(--muted-foreground)'}>{statusLabels[n.status] ?? n.status}</text></g>}
            {!neutral && n.ready && (
              <circle cx={p.x + 10} cy={p.y + H / 2 - (assignee ? 6 : 0)} r={3} fill="#22d3ee" />
            )}
            {!neutral && stuck && (
              <circle cx={p.x + W - 9} cy={p.y + 9} r={3.5} fill="#ef4444">
                <animate attributeName="opacity" values="1;0.3;1" dur="1.6s" repeatCount="indefinite" />
              </circle>
            )}
            <text
              x={p.x + 18}
              y={p.y + (assignee || statusLabels ? H / 2 - 2 : H / 2 + 4)}
              fontSize={currentNodeId ? 12 : 11}
              fill={currentNodeId ? 'currentColor' : colors.text}
              fontFamily="inherit"
            >
              {label}
            </text>
            {owner && (
              <foreignObject x={p.x + 18} y={p.y + H - 14} width={16} height={16}>
                <AccountAvatar kind="agent" name={owner} className="size-4 rounded-md" />
              </foreignObject>
            )}
            {(assignee || statusLabels) && (
              <text
                x={p.x + (owner ? 40 : 18)}
                y={p.y + H - 2}
                fontSize={statusLabels ? 9 : currentNodeId ? 12 : 9}
                fill={currentNodeId ? 'currentColor' : 'rgba(113,113,122,0.9)'}
                fontFamily="inherit"
              >
                {assignee ? `@${assignee}` : '未分配'}
              </text>
            )}
            </>}
          </g>
        );
        return horizontal && clickable ? <Tooltip key={n.id}>
          <TooltipTrigger asChild>{node}</TooltipTrigger>
          <TooltipContent hideArrow sideOffset={8} className="w-max max-w-[min(22rem,calc(100vw-2rem))] space-y-1.5 rounded-lg border border-border bg-popover p-3 text-left text-wrap text-popover-foreground shadow-md">
            <p className="break-words font-semibold">{n.title}</p>
            <div className="flex flex-wrap gap-x-3 gap-y-1 break-all text-muted-foreground">
              <span>{presentation}</span>
              <span>执行 Agent · {n.assignee || '待分配'}</span>
            </div>
            {details?.description && <p className="line-clamp-6 whitespace-pre-wrap [overflow-wrap:anywhere]">{details.description}</p>}
          </TooltipContent>
        </Tooltip> : node;
      })}
    </svg>
  );
}
