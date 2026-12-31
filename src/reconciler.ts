import Reconciler from 'react-reconciler';
import { ConcurrentRoot, DefaultEventPriority, NoEventPriority } from 'react-reconciler/constants';
import { createContext, type ReactNode } from 'react';
import { insert, remove, type HostTree, type Instance as HostInstance } from './tree';

type Tree = HostTree<unknown>;
type Instance = HostInstance<unknown>;

const noop = () => {};
const no = () => false;
const empty = () => null;
const context = {};
const hidden = (item: Instance) => {
  item.hidden = true;
};
const visible = (item: Instance) => {
  item.hidden = false;
};
let priority: Reconciler.EventPriority = NoEventPriority;

// Mutation mode. Only committed instances become visible to Motmot; abandoned
// concurrent work never creates a surface, subscribes to input or posts to a worker.
type Config = Reconciler.HostConfig<
  string,
  Instance['props'],
  Tree,
  Instance,
  Instance,
  never,
  never,
  never,
  never,
  unknown,
  object,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null,
  null,
  never,
  never,
  never,
  never
>;
const config: Config = {
  rendererVersion: '2.0.0-dev.1',
  rendererPackageName: 'motmot-react',
  extraDevToolsConfig: null,
  isPrimaryRenderer: false,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  supportsMicrotasks: true,
  scheduleMicrotask: queueMicrotask,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  getRootHostContext: () => context,
  getChildHostContext: () => context,
  getPublicInstance: (n) => n.publicInstance(),
  createInstance: (type, props, root) => root.instance(type, props),
  createTextInstance: (text, root) => root.instance('raw', { text }),
  appendInitialChild: insert,
  appendChild: insert,
  appendChildToContainer: insert,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  commitTextUpdate: (item, _old, text) => {
    item.props = { text };
  },
  commitUpdate: (item, _type, _old, props) => {
    item.props = props;
  },
  hideInstance: hidden,
  hideTextInstance: hidden,
  unhideInstance: visible,
  unhideTextInstance: visible,
  clearContainer: (root) => {
    root.clear();
  },
  prepareForCommit: empty,
  resetAfterCommit: (root) => root.commit(),
  shouldSetTextContent: no,
  finalizeInitialChildren: no,
  resetTextContent: noop,
  setCurrentUpdatePriority: (p) => {
    priority = p;
  },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  getInstanceFromNode: empty,
  preparePortalMount: noop,
  detachDeletedInstance: noop,
  beforeActiveInstanceBlur: noop,
  afterActiveInstanceBlur: noop,
  prepareScopeUpdate: noop,
  getInstanceFromScope: empty,
  maySuspendCommit: no,
  maySuspendCommitOnUpdate: no,
  maySuspendCommitInSyncRender: no,
  preloadInstance: () => true,
  startSuspendingCommit: empty,
  suspendInstance: noop,
  suspendOnActiveViewTransition: noop,
  waitForCommitToBeReady: empty,
  getSuspendedCommitReason: empty,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
  resetFormInstance: noop,
  shouldAttemptEagerTransition: no,
  trackSchedulerEvent: noop,
  resolveEventTimeStamp: () => -1.1,
  resolveEventType: empty,
  requestPostPaintCallback: (fn) => setTimeout(() => fn(performance.now()), 0),
  bindToConsole: (method, args) => () => (console[method as 'log'] ?? console.log)(...args),
};
const reconciler = Reconciler(config);
let prefix = 0;
export function reconcilerRoot(tree: Tree, report: (error: unknown) => void) {
  const root = reconciler.createContainer(
    tree,
    ConcurrentRoot,
    null,
    false,
    null,
    'motmot-' + ++prefix + '-',
    report,
    console.error,
    report,
    noop,
    null
  );
  return {
    render(children: ReactNode) {
      reconciler.updateContainer(children, root, null, null);
    },
    unmount() {
      reconciler.updateContainerSync(null, root, null, null);
      reconciler.flushSyncWork();
    },
  };
}

// A controlled editor must observe the owner's commit before a later native
// input event can read the previous value. Continuous events stay concurrent.
export function discreteEvent<T>(run: () => T): T {
  return reconciler.flushSyncFromReconciler(run);
}
