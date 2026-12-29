import type { Scene } from './tree';
import type { Patch, SceneNode, Size, WireNode } from './model';

/** Only changes since the last sent commit cross the thread boundary. */
export function diff(scene: Scene, prev: Scene | undefined, size: Size): Patch {
  const updates: WireNode[] = [];
  const removed: number[] = [];
  for (const [id, node] of scene.nodes) {
    const old = prev?.nodes.get(id);
    if (old === node) continue;
    updates.push({
      id,
      type: node.type,
      revision: node.revision,
      props: old?.props === node.props ? undefined : node.props,
      children: node.children.map((n) => n.id),
    });
  }
  if (prev) for (const id of prev.nodes.keys()) if (!scene.nodes.has(id)) removed.push(id);
  return { ...size, updates, removed, roots: scene.roots.map((n) => n.id) };
}

export function apply(nodes: Map<number, SceneNode>, patch: Patch) {
  const get = (id: number) => {
    const item = nodes.get(id);
    if (!item) throw Error('Missing Muser host ' + id);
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
