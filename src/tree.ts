import type { SceneNode } from './model';

type Props = SceneNode['props'];
export const tags = ['view', 'text', 'button', 'input', 'select', 'switch', 'slider', 'table'] as const;
type Tag = (typeof tags)[number] | 'raw';

function same(a: Props, b: Props) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}

function visual(source: Props, prev?: Props) {
  const result: Props = {};
  for (const key in source) {
    const value = source[key];
    if (key === 'children' || key === 'ref' || value === undefined) continue;
    if (typeof value === 'function') {
      if (!/^on[A-Z]/.test(key)) throw new Error('Unsupported function prop: ' + key);
      result[key] = true;
    } else if ((key === 'style' || key === 'theme') && prev && same(value, prev[key])) {
      result[key] = prev[key];
    } else result[key] = value;
  }
  return prev && same(prev, result) ? prev : result;
}

// A commit only walks changed branches. Immutable snapshots may still be in
// flight to a worker, so never mutate the previous snapshot or its children.
export class Instance {
  children: Instance[] = [];
  parent?: Instance;
  canUseWorker = true;
  private snapshot?: SceneNode;
  private dirty = true;
  private propsDirty = true;
  private concealed = false;

  constructor(
    readonly id: number,
    readonly type: Tag,
    private current: Props,
    private readonly mounted: Map<number, Instance>
  ) {}
  get props() {
    return this.current;
  }
  set props(value: Props) {
    this.current = value;
    this.propsDirty = true;
    this.invalidate();
  }
  get hidden() {
    return this.concealed;
  }
  set hidden(value: boolean) {
    if (value === this.concealed) return;
    this.concealed = value;
    if (value) this.detach();
    this.parent?.invalidate();
  }
  invalidate() {
    if (this.dirty) return;
    this.dirty = true;
    this.parent?.invalidate();
  }
  detach() {
    this.mounted.delete(this.id);
    this.dirty = true;
    for (const child of this.children) child.detach();
  }
  read(): SceneNode {
    const prev = this.snapshot;
    if (prev && !this.dirty) return prev;
    this.mounted.set(this.id, this);
    const { id, type } = this;
    const props = prev && !this.propsDirty ? prev.props : visual(this.current, prev?.props);
    const children: SceneNode[] = [];
    let unchanged = !!prev && props === prev.props;
    let worker = type === 'view' || type === 'text' || type === 'raw' || type === 'button';
    for (const child of this.children) {
      if (child.hidden) continue;
      const node = child.read();
      if (unchanged && prev!.children[children.length] !== node) unchanged = false;
      children.push(node);
      worker = worker && child.canUseWorker;
    }
    this.canUseWorker = worker;
    this.dirty = this.propsDirty = false;
    if (unchanged && prev && children.length === prev.children.length) return prev;
    return (this.snapshot = { id, type, props, children, revision: (prev?.revision ?? 0) + 1 });
  }
}

export function insert(parent: Tree | Instance, child: Instance, before?: Instance) {
  const list = parent.children;
  const i = list.indexOf(child);
  if (i >= 0) list.splice(i, 1);
  if (before) list.splice(list.indexOf(before), 0, child);
  else list.push(child);
  child.parent = parent instanceof Instance ? parent : undefined;
  child.parent?.invalidate();
}
export function remove(parent: Tree | Instance, child: Instance) {
  const i = parent.children.indexOf(child);
  if (i < 0) return;
  parent.children.splice(i, 1);
  child.parent?.invalidate();
  child.parent = undefined;
  child.detach();
}

export interface Scene {
  roots: SceneNode[];
  canUseWorker: boolean;
}
export class Tree {
  children: Instance[] = [];
  private sequence = 0;
  private mounted = new Map<number, Instance>();
  private last?: Scene;
  constructor(readonly present: (scene: Scene) => void) {}
  instance(type: string, props: Props): Instance {
    if (type !== 'raw' && !tags.includes(type as (typeof tags)[number])) {
      throw new Error('Unsupported <' + type + '>. Use Muser components or opt in with vite-plugin-muser.');
    }
    return new Instance(++this.sequence, type as Tag, props, this.mounted);
  }
  clear() {
    for (const child of this.children) child.detach();
    this.children = [];
  }
  dispatch = (id: number, event: string, value?: unknown) => {
    if (!/^on[A-Z]/.test(event)) return;
    const handler = this.mounted.get(id)?.props[event];
    if (typeof handler === 'function') handler(value);
  };
  commit() {
    const roots: SceneNode[] = [];
    let canUseWorker = true;
    for (const child of this.children) {
      if (child.hidden) continue;
      roots.push(child.read());
      canUseWorker = canUseWorker && child.canUseWorker;
    }
    const old = this.last?.roots;
    if (old && old.length === roots.length && roots.every((r, i) => old[i] === r)) return;
    this.last = { roots, canUseWorker };
    this.present(this.last);
  }
}
