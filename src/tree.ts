import type { SceneNode } from './model';

type Props = SceneNode['props'];
export const tags = ['view', 'text', 'button', 'input', 'select', 'switch', 'slider', 'table'] as const;
type Tag = (typeof tags)[number];

export interface Instance {
  id: number;
  type: Tag | 'raw';
  props: Props;
  children: Instance[];
  hidden?: boolean;
  snapshot?: SceneNode;
}

export function insert(parent: { children: Instance[] }, child: Instance, before?: Instance) {
  const list = parent.children;
  const i = list.indexOf(child);
  if (i >= 0) list.splice(i, 1);
  if (before) list.splice(list.indexOf(before), 0, child);
  else list.push(child);
}
export function remove(parent: { children: Instance[] }, child: Instance) {
  const i = parent.children.indexOf(child);
  if (i >= 0) parent.children.splice(i, 1);
}

function same(a: Props, b: Props) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((key) => Object.is(a[key], b[key])))
  );
}
function visual(source: Props, prev?: Props) {
  const result: Props = {};
  for (const [key, value] of Object.entries(source)) {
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

export interface Scene {
  roots: SceneNode[];
  nodes: Map<number, SceneNode>;
  canUseWorker: boolean;
}

export class Tree {
  children: Instance[] = [];
  private sequence = 0;
  private handlers = new Map<number, Props>();
  private last?: Scene;
  constructor(readonly present: (scene: Scene) => void) {}
  instance(type: string, props: Props): Instance {
    if (type !== 'raw' && !tags.includes(type as Tag)) {
      throw new Error('Unsupported <' + type + '>. Use Muser components or opt in with vite-plugin-muser.');
    }
    return { id: ++this.sequence, type: type as Tag, props, children: [] };
  }
  dispatch = (id: number, event: string, value?: unknown) => {
    if (!/^on[A-Z]/.test(event)) return;
    const handler = this.handlers.get(id)?.[event];
    if (typeof handler === 'function') handler(value);
  };
  commit() {
    const handlers = new Map<number, Props>();
    const nodes = new Map<number, SceneNode>();
    let canUseWorker = true;
    const visit = (host: Instance): SceneNode => {
      const { id, type, snapshot: prev } = host;
      if (!['raw', 'view', 'text', 'button'].includes(type)) canUseWorker = false;
      handlers.set(id, host.props);
      const children = host.children.filter((c) => !c.hidden).map(visit);
      const props = visual(host.props, prev?.props);
      const unchanged =
        prev &&
        prev.props === props &&
        prev.children.length === children.length &&
        children.every((c, i) => prev.children[i] === c);
      const node = unchanged ? prev : { id, type, props, children, revision: (prev?.revision ?? 0) + 1 };
      nodes.set(id, node);
      return (host.snapshot = node);
    };
    const roots = this.children.filter((n) => !n.hidden).map(visit);
    this.handlers = handlers;
    const old = this.last?.roots;
    if (old && old.length === roots.length && roots.every((r, i) => old[i] === r)) return;
    this.last = { roots, nodes, canUseWorker };
    this.present(this.last);
  }
}
