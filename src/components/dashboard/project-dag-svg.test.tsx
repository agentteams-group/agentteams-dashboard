import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ProjectDagSvg } from './project-dag-svg';
import { TooltipProvider } from '@/components/ui/tooltip';
import { buildProjectDag, buildTaskDag } from '@/lib/project-dag';
import type { BoardTask } from '@/hooks/use-task-board';

afterEach(cleanup);

it('uses neutral nodes and edges, marks only completed tasks with a green check, and preserves selection', () => {
  const tasks = ['completed', 'in_progress', 'pending'].map((status, i) => ({ runId: String(i), title: `任务${i}`, status, assignedTo: `worker${i}`, projectId: 'project', roomId: '', dependsOn: i ? ['0'] : [], createdAt: 0, outcome: null, source: 'api' } as BoardTask));
  render(<ProjectDagSvg dag={buildProjectDag(tasks, 'project')} nodeColors={{ unknown: { fill: 'purple', stroke: 'orange', text: 'cyan' } }} neutral currentNodeId="0" selectedNodeId="1" onNodeClick={() => {}} />);
  const graph = screen.getByRole('group', { name: '项目任务依赖图' });
  expect(graph.querySelectorAll('[data-completed="true"]')).toHaveLength(1);
  expect(graph.querySelector('[data-completed="true"]')).toHaveAttribute('stroke', '#16a34a');
  expect(graph.querySelectorAll('circle')).toHaveLength(0);
  expect([...graph.querySelectorAll('rect')].every(rect => ['none', 'var(--card)'].includes(rect.getAttribute('fill') ?? ''))).toBe(true);
  expect([...graph.querySelectorAll('path:not([data-completed])')].every(path => !['orange', '#f59e0b', '#22d3ee'].includes(path.getAttribute('stroke') ?? ''))).toBe(true);
  expect(screen.getByRole('button', { name: '任务0 · worker0' })).toHaveAttribute('data-current', 'true');
  expect(screen.getByRole('button', { name: '任务1 · worker1' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '任务1 · worker1' }).querySelector('foreignObject [title="worker1"]')).toBeInTheDocument();
  expect(graph.querySelectorAll('rect[stroke-dasharray]')).toHaveLength(0);
  const root = screen.getByRole('button', { name: '任务0 · worker0' }).querySelector('rect')!;
  const left = screen.getByRole('button', { name: '任务1 · worker1' }).querySelector('rect')!;
  const right = screen.getByRole('button', { name: '任务2 · worker2' }).querySelector('rect')!;
  expect(Number(root.getAttribute('x'))).toBe((Number(left.getAttribute('x')) + Number(right.getAttribute('x'))) / 2);
  const edges = [...graph.querySelectorAll('path[marker-end]')];
  expect(edges.every(path => /^M [\d.]+ [\d.]+ V [\d.]+ H [\d.]+ V [\d.]+$/.test(path.getAttribute('d') ?? ''))).toBe(true);
  expect(new Set([...graph.querySelectorAll('rect')].map(rect => rect.getAttribute('stroke-width'))).size).toBe(1);
});

it('uses white cards with a left status accent and animates only the running node', () => {
  const nodes = [
    ['completed', '已完成', '#07C160'],
    ['completed', '已完成', '#07C160'],
    ['pending', '待办', '#94A3B8'],
    ['assigned', '已派发', '#94A3B8'],
    ['submitted', '待验收', '#94A3B8'],
    ['pending', '等待上游验收', '#94A3B8'],
    ['unknown', '状态未知', '#94A3B8'],
    ['in_progress', '进行中', '#F4BD2B'],
    ['pending', '待返工', '#EE7D89'],
  ] as const;
  const tasks = nodes.map<BoardTask>(([status], index) => ({
    runId: String(index), title: `任务${index}`, status, dependsOn: [], assignedTo: index === 8 ? '' : '@worker:matrix.test', createdAt: 0,
    roomId: '', outcome: null, source: 'api',
  }));
  const horizontalDetails = new Map(nodes.map(([, status], index) => [String(index), { status, summary: '', description: '' }]));
  render(<TooltipProvider><ProjectDagSvg dag={buildTaskDag(tasks)} horizontalDetails={horizontalDetails} selectedNodeId="1"
    nodeColors={{ unknown: { fill: 'white', stroke: 'brown', text: 'brown' } }} onNodeClick={() => {}} /></TooltipProvider>);

  const cards = screen.getAllByRole('button');
  expect(cards).toHaveLength(nodes.length);
  cards.forEach((card, index) => {
    const [status, label, accent] = nodes[index];
    const selected = index === 1;
    const background = card.querySelector<SVGRectElement>(':scope > rect');
    expect(card).toHaveAccessibleName(`任务${index} · ${label}`);
    expect(background).toHaveAttribute('rx', '10');
    expect(background).toHaveAttribute('fill', 'var(--card)');
    expect(background).not.toHaveAttribute('stroke');
    expect(background?.style.filter).toContain(`drop-shadow(-3px 0 0 ${accent})`);
    expect(Boolean(card.querySelector(':scope > circle'))).toBe(selected);
    const icon = card.querySelector('foreignObject svg');
    expect(icon).toBeInTheDocument();
    expect(icon?.classList.contains('motion-safe:animate-spin')).toBe(status === 'in_progress');
    expect(Boolean(card.querySelector('foreignObject [title="worker"]'))).toBe(index !== 8);
  });
  expect(cards[1]).toHaveAttribute('aria-pressed', 'true');
});
