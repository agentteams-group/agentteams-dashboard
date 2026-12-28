// @vitest-environment node
import { taskDisplayDag, taskGraphFocus, taskGraphViews } from './task-graph';
import { describe, it, expect } from 'vitest';
import { buildTaskDag, buildProjectDag, buildWorkflowDag, layoutProjectDag, criticalPathOf, type ProjectDag } from './project-dag';
import type { BoardTask } from '@/hooks/use-task-board';

function task(
  id: string,
  overrides: Partial<BoardTask> = {},
): BoardTask {
  return {
    runId: id,
    title: id,
    status: 'assigned',
    assignedTo: 'alice',
    roomId: '!room',
    dependsOn: [],
    createdAt: 0,
    outcome: null,
    source: 'shared/tasks/x',
    projectId: 'proj-1',
    ...overrides,
  };
}

describe('buildProjectDag', () => {
  it('builds nodes + edges for a linear chain', () => {
    const tasks = [
      task('t1'),
      task('t2', { dependsOn: ['t1'] }),
      task('t3', { dependsOn: ['t2'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    expect(dag.nodes.map((n) => n.id).sort()).toEqual(['t1', 't2', 't3']);
    expect(dag.edges).toEqual([
      { source: 't1', target: 't2' },
      { source: 't2', target: 't3' },
    ]);
    expect(dag.externalDeps).toEqual([]);
  });

  it('computes layers top-down (no deps -> 0, then +1 per hop)', () => {
    const tasks = [
      task('t1'),
      task('t2', { dependsOn: ['t1'] }),
      task('t3', { dependsOn: ['t1', 't2'] }),
      task('t4', { dependsOn: ['t3'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    const layer = Object.fromEntries(dag.nodes.map((n) => [n.id, n.layer]));
    expect(layer).toEqual({ t1: 0, t2: 1, t3: 2, t4: 3 });
  });

  it('marks a task ready when all project deps are completed', () => {
    const tasks = [
      task('t1', { status: 'completed' }),
      task('t2', { dependsOn: ['t1'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    const t2 = dag.nodes.find((n) => n.id === 't2');
    expect(t2?.ready).toBe(true);
    const t1 = dag.nodes.find((n) => n.id === 't1');
    expect(t1?.ready).toBe(false); // already completed, not "ready to start"
  });

  it('does not mark ready when a dependency is not completed', () => {
    const tasks = [
      task('t1', { status: 'in_progress' }),
      task('t2', { dependsOn: ['t1'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    expect(dag.nodes.find((n) => n.id === 't2')?.ready).toBe(false);
  });

  it('surfaces external deps without blocking readiness', () => {
    const tasks = [
      task('t1', { dependsOn: ['external-task-99'] }),
      task('t2', { dependsOn: ['t1'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    expect(dag.externalDeps).toEqual(['external-task-99']);
    // t1's only dependency is external -> assumed satisfied -> ready.
    expect(dag.nodes.find((n) => n.id === 't1')?.ready).toBe(true);
    // t2 depends on t1 (not completed) -> not ready.
    expect(dag.nodes.find((n) => n.id === 't2')?.ready).toBe(false);
    // External dep is not an edge (no node to draw).
    expect(dag.edges).toEqual([{ source: 't1', target: 't2' }]);
  });

  it('ignores tasks from other projects', () => {
    const tasks = [
      task('t1'),
      task('other', { projectId: 'proj-2' }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    expect(dag.nodes.map((n) => n.id)).toEqual(['t1']);
  });

  it('returns empty dag for a project with no tasks', () => {
    const dag = buildProjectDag([], 'proj-1');
    expect(dag.nodes).toEqual([]);
    expect(dag.edges).toEqual([]);
    expect(dag.externalDeps).toEqual([]);
  });

  it('defends against a cycle without infinite loop', () => {
    const tasks = [
      task('t1', { dependsOn: ['t2'] }),
      task('t2', { dependsOn: ['t1'] }),
    ];
    const dag = buildProjectDag(tasks, 'proj-1');
    // Both nodes still present; layering may be partial but must terminate.
    expect(dag.nodes).toHaveLength(2);
    expect(dag.edges).toHaveLength(2);
  });
});

// ----- layoutProjectDag -----

describe('layoutProjectDag', () => {
  function makeDag(): ProjectDag {
    return {
      nodes: [
        { id: 't1', title: 'a', status: 'completed', ready: false, layer: 0 },
        { id: 't2', title: 'b', status: 'assigned', ready: true, layer: 1 },
      ],
      edges: [{ source: 't1', target: 't2' }],
      externalDeps: [],
    };
  }

  it('places layer-0 nodes above layer-1 nodes', () => {
    const layout = layoutProjectDag(makeDag(), {
      nodeWidth: 100,
      nodeHeight: 30,
      gapY: 50,
      padding: 10,
    });
    const t1 = layout.positions.get('t1');
    const t2 = layout.positions.get('t2');
    expect(t1?.y).toBe(8);
    expect(t2?.y).toBe(58); // 8 + 50
    expect(t2 && t1 ? t2.y > t1.y : false).toBe(true);
  });

  it('lays nodes in the same layer left-to-right', () => {
    const dag: ProjectDag = {
      nodes: [
        { id: 't1', title: 'a', status: 'pending', ready: false, layer: 0 },
        { id: 't2', title: 'b', status: 'pending', ready: false, layer: 0 },
      ],
      edges: [],
      externalDeps: [],
    };
    const layout = layoutProjectDag(dag, { nodeWidth: 100, gapX: 20, padding: 10 });
    const t1 = layout.positions.get('t1');
    const t2 = layout.positions.get('t2');
    expect(t1?.x).toBe(10);
    expect(t2?.x).toBe(130); // 10 + 100 + 20
    expect(layout.width).toBe(240); // 130 + 100 + 10
    expect(layout.height).toBe(104); // 1 layer * default gapY(64) + default nodeHeight(40)
  });

  it('returns empty layout for an empty dag', () => {
    const layout = layoutProjectDag({ nodes: [], edges: [], externalDeps: [] });
    expect(layout.positions.size).toBe(0);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(40); // default nodeHeight fallback
  });
});

describe('buildWorkflowDag', () => {
  it('maps workflow nodes/edges to a ProjectDag (chain + status remap)', () => {
    const dag = buildWorkflowDag(
      [
        { id: 't1', name: '采集', status: 'completed' },
        { id: 't2', name: '整理', status: 'in-progress' },
        { id: 't3', name: '报告', status: 'pending' },
      ],
      [
        { source: 't1', target: 't2' },
        { source: 't2', target: 't3' },
      ],
    );
    expect(dag.nodes).toHaveLength(3);
    expect(dag.edges).toHaveLength(2);
    const byId = new Map(dag.nodes.map((n) => [n.id, n]));
    expect(byId.get('t1')!.status).toBe('completed');
    expect(byId.get('t2')!.status).toBe('in_progress'); // in-progress → in_progress
    expect(byId.get('t3')!.status).toBe('pending');
    // layers: t1=0, t2=1, t3=2
    expect(byId.get('t1')!.layer).toBe(0);
    expect(byId.get('t2')!.layer).toBe(1);
    expect(byId.get('t3')!.layer).toBe(2);
  });

  it('remaps delegated/revision/blocked statuses', () => {
    const dag = buildWorkflowDag(
      [
        { id: 'a', name: 'A', status: 'delegated' },
        { id: 'b', name: 'B', status: 'revision' },
        { id: 'c', name: 'C', status: 'blocked' },
      ],
      [],
    );
    const statusOf = new Map(dag.nodes.map((n) => [n.id, n.status]));
    expect(statusOf.get('a')).toBe('assigned'); // delegated → assigned
    expect(statusOf.get('b')).toBe('revision'); // revision keeps its own status (需修订)
    expect(statusOf.get('c')).toBe('blocked');
  });

  it('marks ready from the provided next array', () => {
    const dag = buildWorkflowDag(
      [
        { id: 't1', name: 'A', status: 'completed' },
        { id: 't2', name: 'B', status: 'pending' },
        { id: 't3', name: 'C', status: 'pending' },
      ],
      [{ source: 't1', target: 't2' }, { source: 't1', target: 't3' }],
      ['t2'], // t2 ready, t3 blocked on something
    );
    const readyOf = new Map(dag.nodes.map((n) => [n.id, n.ready]));
    expect(readyOf.get('t2')).toBe(true);
    expect(readyOf.get('t3')).toBe(false);
  });

  it('derives ready locally when next is absent', () => {
    const dag = buildWorkflowDag(
      [
        { id: 't1', name: 'A', status: 'completed' },
        { id: 't2', name: 'B', status: 'pending' },
      ],
      [{ source: 't1', target: 't2' }],
    );
    const readyOf = new Map(dag.nodes.map((n) => [n.id, n.ready]));
    expect(readyOf.get('t1')).toBe(false); // completed tasks are not ready
    expect(readyOf.get('t2')).toBe(true); // deps done, not completed
  });

  it('trusts an EMPTY next array (paused project: nothing is ready)', () => {
    const dag = buildWorkflowDag(
      [
        { id: 't1', name: 'A', status: 'completed' },
        { id: 't2', name: 'B', status: 'pending' },
      ],
      [{ source: 't1', target: 't2' }],
      [], // provided but empty — must NOT fall back to local derivation
    );
    const readyOf = new Map(dag.nodes.map((n) => [n.id, n.ready]));
    expect(readyOf.get('t2')).toBe(false);
  });

  it('tracks external dependencies (edge source not in nodes)', () => {
    const dag = buildWorkflowDag(
      [{ id: 't2', name: 'B', status: 'pending' }],
      [{ source: 'ghost', target: 't2' }],
    );
    expect(dag.edges).toHaveLength(0); // ghost edge dropped from the graph
    expect(dag.externalDeps).toContain('ghost');
  });
});

describe('criticalPathOf（F5.1 关键路径）', () => {
  it('并行分支取最长链：架构 ∥ 视觉 → 实现 → 审查 的主线含 4 节点', () => {
    const dag = buildWorkflowDag(
      [
        { id: 't1', name: '架构', status: 'completed' },
        { id: 't2', name: '视觉', status: 'completed' },
        { id: 't3', name: '实现', status: 'in-progress' },
        { id: 't4', name: '审查', status: 'pending' },
      ],
      [
        { source: 't1', target: 't3' },
        { source: 't2', target: 't3' },
        { source: 't3', target: 't4' },
      ],
    );
    const path = criticalPathOf(dag);
    expect(path.has('t3')).toBe(true);
    expect(path.has('t4')).toBe(true);
    expect(path.size).toBe(3); // t2（并行短分支）不在主线上
  });

  it('空图返回空集', () => {
    expect(criticalPathOf({ nodes: [], edges: [], externalDeps: [] }).size).toBe(0);
  });
});

function topology(deps: number[][]) {
  return buildTaskDag(deps.map((row, i) => task(String(i), { dependsOn: row.map(String) })));
}

// Independent transitive closure, including non-empty paths back to self.
function reachability({ nodes, edges }: ProjectDag) {
  const matrix = nodes.map(a => nodes.map(b => edges.some(e => e.source === a.id && e.target === b.id)));
  for (const k of matrix.keys()) {
    for (const row of matrix) {
      if (row[k]) matrix[k].forEach((reachable, j) => { row[j] ||= reachable; });
    }
  }
  return matrix;
}

it('reduces only the drawing and preserves every ordered pair', () => {
  const dag = topology([[], [], [0,1], [0,1], [0,1,2], [0,1,2,4], [0,1,2,3,4,5],
    [0,1,2,3,4,5], [0,1,2,3,4,5,6], [0,1,2,3,4,5,6,7,8], [0,1,2,3,4,5,6,7,8]]);
  const before = structuredClone(dag);
  const { compact, full } = taskGraphViews(dag);
  expect(full.nodes).toHaveLength(11);
  expect(full.edges).toHaveLength(48);
  expect(compact.edges).toHaveLength(15);
  expect(reachability(compact)).toEqual(reachability(full));
  expect(dag).toEqual(before);
  expect(compact.nodes).toBe(dag.nodes);
});

it('keeps cycles reachable, ignores missing endpoints and terminates on self loops', () => {
  const dag = topology([[1], [0], [0,1], [3,99]]);
  dag.edges.push({ source: '99', target: '3' });
  const { full, compact } = taskGraphViews(dag);
  expect(full.edges).toHaveLength(5);
  expect(reachability(compact)).toEqual(reachability(dag));
  expect(taskGraphFocus(compact, '0')?.nodes).toEqual(new Set(['0','1','2']));
  expect(taskGraphFocus(full, '99')).toBeUndefined();
});

it('excludes parallel branches and shortcuts bypassing the selected node', () => {
  const dag = topology([[], [0], [0], [0,1,2]]);
  const focus = taskGraphFocus(dag, '1');
  expect(focus?.nodes).toEqual(new Set(['0','1','3']));
  expect(focus?.edges).toEqual(new Set([{ source: '0', target: '1' }, { source: '1', target: '3' }]));
});

it('layers accepted analysis before parallel work without changing scheduler readiness', () => {
  const tasks = [task('design'), task('qa'), task('dev'), task('verify', {dependsOn: ['qa','dev']})];
  const dag = taskDisplayDag(tasks, ['qa','dev','verify'].map(task_id => ({
    task_id, accepted_input_ids: ['design','design','missing',task_id],
  })));
  expect(dag.nodes.map(n => n.layer)).toEqual([0,1,1,2]);
  expect(dag.nodes.map(n => n.ready)).toEqual(buildTaskDag(tasks).nodes.map(n => n.ready));
  const { compact, full } = taskGraphViews(dag);
  expect(full.edges).toHaveLength(5);
  expect(compact.edges.filter(e => e.inputOnly).map(e => e.target)).toEqual(['qa','dev']);
  expect(compact.edges.filter(e => !e.inputOnly)).toEqual(buildTaskDag(tasks).edges);
});
