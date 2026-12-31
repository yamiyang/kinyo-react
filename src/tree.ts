import type { SceneNode } from './model';

type Props = SceneNode['props'];
// Only immutable snapshots share this array. Instance children remain private to each host.
const noChildren: never[] = [];
Object.freeze(noChildren);
export const tags = ['view', 'text', 'button', 'input', 'select', 'switch', 'slider', 'table'] as const;

export function same(a: Props, b: Props) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(a[key], b[key]) && (a[key] !== undefined || key in b))
  );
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

// One mutation tree feeds either transferable scenes or main-thread application
// nodes. Snapshots are built directly in the destination's representation.
interface Destination<T> {
  types: readonly string[];
  props(source: Props, previous?: Props): Props;
  create(type: string, id: number, props: Props, children: T[], previous?: T): T;
  handle(id: number): unknown;
  commit(roots: T[], canUseWorker: boolean): void;
}

export class Instance<T> {
  children: Instance<T>[] = [];
  parent?: Instance<T> | HostTree<T>;
  canUseWorker = true;
  private snapshot?: T;
  private lastProps?: Props;
  private lastChildren?: T[];
  private dirty = true;
  private propsDirty = true;
  private concealed = false;

  constructor(
    readonly id: number,
    readonly type: string,
    private current: Props,
    private readonly root: HostTree<T>
  ) {}
  publicInstance() {
    return this.root.destination.handle(this.id);
  }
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
    if (this.parent instanceof Instance) this.parent.invalidate();
  }
  invalidate() {
    if (this.dirty) return;
    this.dirty = true;
    if (this.parent instanceof Instance) this.parent.invalidate();
  }
  detach() {
    this.root.mounted?.delete(this.id);
    this.dirty = true;
    for (const child of this.children) child.detach();
  }
  read(): T {
    if (!this.dirty) return this.snapshot!;
    this.root.mounted?.set(this.id, this);
    const { id, type, lastChildren, lastProps } = this;
    const { destination } = this.root;
    const props = lastProps && !this.propsDirty ? lastProps : destination.props(this.current, lastProps);
    const children: T[] = this.children.length ? [] : noChildren;
    let unchanged = !!lastChildren && props === lastProps;
    let worker = type === 'view' || type === 'text' || type === 'raw' || type === 'button';
    for (const child of this.children) {
      if (child.hidden) continue;
      const node = child.read();
      if (unchanged && lastChildren![children.length] !== node) unchanged = false;
      children.push(node);
      worker = worker && child.canUseWorker;
    }
    this.canUseWorker = worker;
    if (!unchanged || lastChildren?.length !== children.length) {
      this.snapshot = destination.create(type, id, props, children, this.snapshot);
      this.lastProps = props;
      this.lastChildren = children;
    }
    this.dirty = this.propsDirty = false;
    return this.snapshot!;
  }
}

type Parent<T> = HostTree<T> | Instance<T>;
export function insert<T>(parent: Parent<T>, child: Instance<T>, before?: Instance<T>) {
  const list = parent.children;
  // Fresh siblings append in O(1). Only moves need to find an existing slot.
  if (child.parent === parent) list.splice(list.indexOf(child), 1);
  if (before) list.splice(list.indexOf(before), 0, child);
  else list.push(child);
  child.parent = parent;
  if (parent instanceof Instance) parent.invalidate();
}
export function remove<T>(parent: Parent<T>, child: Instance<T>) {
  const i = parent.children.indexOf(child);
  if (i < 0) return;
  parent.children.splice(i, 1);
  if (parent instanceof Instance) parent.invalidate();
  child.parent = undefined;
  child.detach();
}

export class HostTree<T> {
  children: Instance<T>[] = [];
  private sequence = 0;
  private last?: T[];
  constructor(readonly destination: Destination<T>, readonly mounted?: Map<number, Instance<T>>) {}
  instance(type: string, props: Props) {
    if (type !== 'raw' && !this.destination.types.includes(type)) {
      throw new Error('Unsupported <' + type + '>. This root supports ' + this.destination.types.join(', '));
    }
    return new Instance(++this.sequence, type, props, this);
  }
  clear() {
    for (const child of this.children) {
      child.parent = undefined;
      child.detach();
    }
    this.children = [];
  }
  commit() {
    const roots: T[] = [];
    let canUseWorker = true;
    for (const child of this.children) {
      if (child.hidden) continue;
      roots.push(child.read());
      canUseWorker = canUseWorker && child.canUseWorker;
    }
    const old = this.last;
    if (old && old.length === roots.length && roots.every((r, i) => old[i] === r)) return;
    this.destination.commit(roots, canUseWorker);
    this.last = roots;
  }
}

export interface Scene {
  roots: SceneNode[];
  canUseWorker: boolean;
}
export class Tree extends HostTree<SceneNode> {
  constructor(present: (scene: Scene) => void) {
    super(
      {
        types: tags,
        props: visual,
        handle: (id) => id,
        create: (type, id, props, children, prev) => ({
          id,
          type,
          props,
          children,
          revision: (prev?.revision ?? 0) + 1,
        }),
        commit: (roots, canUseWorker) => present({ roots, canUseWorker }),
      },
      new Map()
    );
  }
  dispatch = (id: number, event: string, value?: unknown) => {
    if (!/^on[A-Z]/.test(event)) return;
    const handler = this.mounted!.get(id)?.props[event];
    if (typeof handler === 'function') handler(value);
  };
}
