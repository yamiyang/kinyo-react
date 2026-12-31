import type { ReactNode } from 'react';
import { reconcilerRoot } from './reconciler';
import { HostTree, same } from './tree';

type Props = Record<string, any>;

/** A main-thread host receives the latest callbacks and immutable child snapshots.
 * Implementations own layout, handle identity and cleanup of removed nodes. */
export interface HostAdapter<T> {
  /** Supported primitives. React text children always use the reserved type "raw". */
  types: readonly string[];
  /** Pure projection of a committed node. IDs are local to one root and survive keyed moves. */
  create(type: string, id: number, props: Props, children: readonly T[]): T;
  /** Publish synchronously before ref attachment and React layout effects. */
  commit(roots: readonly T[]): void;
  /** Look up the public handle for the currently committed instance. */
  handle(id: number): unknown;
}

function localProps(source: Props, previous?: Props) {
  const result: Props = {};
  for (const key of Object.keys(source)) {
    if (key !== 'children' && key !== 'ref' && key !== 'key') result[key] = source[key];
  }
  return previous && same(previous, result) ? previous : result;
}

class ApplicationTree<T> extends HostTree<T> {
  constructor(adapter: HostAdapter<T>, private readonly report: (error: unknown) => void) {
    super({
      types: adapter.types,
      props: localProps,
      create: (type, id, props, children) => adapter.create(type, id, props, children),
      commit: (roots) => adapter.commit(roots),
      handle: (id) => adapter.handle(id),
    });
  }
  commit() {
    // React's mutation phase must finish even if a custom measure or commit fails.
    try {
      super.commit();
    } catch (error) {
      this.report(error);
    }
  }
}

export function createHostRoot<T>(
  adapter: HostAdapter<T>,
  onError: (error: unknown) => void = console.error
) {
  let root: ReturnType<typeof reconcilerRoot> | undefined = reconcilerRoot(
    new ApplicationTree(adapter, onError),
    onError
  );
  return {
    render(children: ReactNode) {
      if (!root) throw new Error('Cannot render to an unmounted Motmot root');
      root.render(children);
    },
    unmount() {
      const current = root;
      root = undefined;
      current?.unmount();
    },
  };
}
export { discreteEvent } from './reconciler';
