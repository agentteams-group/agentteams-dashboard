import type { BoardTask } from '@/hooks/use-task-board';
import { buildTaskDag, type DagEdge, type ProjectDag } from './project-dag';

type Links = Map<string, Set<string>>;

function links(edges: DagEdge[], reverse = false): Links {
  const index: Links = new Map();
  for (const edge of edges) {
    const from = reverse ? edge.target : edge.source;
    const to = reverse ? edge.source : edge.target;
    if (!index.has(from)) index.set(from, new Set());
    index.get(from)!.add(to);
  }
  return index;
}

function walk(index: Links, start: string, seen = new Set<string>()) {
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of index.get(id) ?? []) stack.push(next);
  }
  return seen;
}

export function taskGraphViews(dag: ProjectDag) {
  const layers = new Map(dag.nodes.map(n => [n.id, n.layer]));
  const edges = dag.edges.filter(e => layers.has(e.source) && layers.has(e.target));
  const outgoing = links(edges);
  for (const [source, targets] of outgoing) {
    if (targets.size < 2) continue;
    // Earlier layers first. Never traverse back through source to justify
    // deletion in a cycle. Each removal preserves a path via a kept target.
    const seen = new Set([source]);
    const ordered = [...targets].sort((a, b) => layers.get(a)! - layers.get(b)!);
    for (const target of ordered) {
      if (target === source) continue;
      if (seen.has(target)) targets.delete(target);
      else walk(outgoing, target, seen);
    }
  }
  const reduced = edges.filter(e => outgoing.get(e.source)?.has(e.target));
  return { full: { ...dag, edges }, compact: { ...dag, edges: reduced } };
}

export function taskGraphFocus(dag: ProjectDag, selected: string | null) {
  if (!selected || !dag.nodes.some(n => n.id === selected)) return undefined;
  const upstream = walk(links(dag.edges, true), selected);
  const downstream = walk(links(dag.edges), selected);
  return {
    nodes: new Set([...upstream, ...downstream]),
    // A shortcut from an ancestor to a descendant bypasses the selection.
    edges: new Set(dag.edges.filter(e => upstream.has(e.target) || downstream.has(e.source))),
  };
}

// Input provenance affects visual depth only. Preserve actual scheduler readiness.
export function taskDisplayDag(tasks: BoardTask[], meta?: { task_id: string; accepted_input_ids?: string[] }[]) {
  const dag = buildTaskDag(tasks);
  const inputs = new Map(meta?.map(t => [t.task_id, t.accepted_input_ids]));
  const outgoing = links(dag.edges);
  const ids = new Set(tasks.map(t => t.runId));
  const layered = tasks.map(task => {
    const target = task.runId;
    const refs = inputs.get(target);
    if (!Array.isArray(refs)) return task;
    const deps = [...(task.dependsOn ?? [])];
    for (const source of refs) {
      if (!ids.has(source) || deps.includes(source) || walk(outgoing, target).has(source)) continue;
      deps.push(source);
      if (!outgoing.has(source)) outgoing.set(source, new Set());
      outgoing.get(source)!.add(target);
      dag.edges.push({ source, target, inputOnly: true });
    }
    return { ...task, dependsOn: deps };
  });
  if (dag.edges.some(e => e.inputOnly)) {
    const layout = buildTaskDag(layered);
    dag.nodes.forEach((node, i) => { node.layer = layout.nodes[i].layer; });
  }
  return dag;
}
