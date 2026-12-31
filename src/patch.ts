import type { Scene } from './tree';
import type { Patch, SceneNode, Size, WireNode } from './model';

/** Only changes since the last sent commit cross the thread boundary. */
export function diff(scene: Scene, prev: Scene | undefined, size: Size): Patch {
  const updates: WireNode[] = [];
  const removed: number[] = [];
  function discard(node: SceneNode) {
    for (const child of node.children) discard(child);
    removed.push(node.id);
  }
  function visit(next: SceneNode[], last: SceneNode[]) {
    // Stable order is common. Allocate an id index only on structural changes.
    const reordered = next.length !== last.length || next.some((node, i) => node.id !== last[i].id);
    const byId = reordered ? new Map(last.map((node) => [node.id, node])) : undefined;
    for (let i = 0; i < next.length; i++) {
      const node = next[i];
      const old = byId ? byId.get(node.id) : last[i];
      byId?.delete(node.id);
      if (old === node) continue;
      if (node.children.length || old?.children.length) visit(node.children, old?.children ?? []);
      updates.push({
        id: node.id,
        type: node.type,
        revision: node.revision,
        props: old?.props === node.props ? undefined : node.props,
        children: node.children.map((n) => n.id),
      });
    }
    byId?.forEach(discard);
  }
  visit(scene.roots, prev?.roots ?? []);
  return { ...size, updates, removed, roots: scene.roots.map((n) => n.id) };
}

export function apply(nodes: Map<number, SceneNode>, patch: Patch) {
  const get = (id: number) => {
    const item = nodes.get(id);
    if (!item) throw Error('Missing Motmot host ' + id);
    return item;
  };
  for (const id of patch.removed) nodes.delete(id);
  // Tree.commit visits descendants before parents.
  for (const item of patch.updates) {
    const { id, type, revision, props, children } = item;
    nodes.set(id, { id, type, revision, props: props ?? get(id).props, children: children.map(get) });
  }
  return patch.roots.map(get);
}
