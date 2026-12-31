const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { act, createElement: h } = React;
const { createHostRoot } = require('motmot-react/host');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function mount(options = {}) {
  const commits = [],
    creates = [],
    errors = [];
  const handles = new Map();
  const root = createHostRoot(
    {
      types: ['row', 'label', 'editor'],
      create(type, id, props, children) {
        const item = { type, id, props, children };
        creates.push(item);
        return item;
      },
      commit(roots) {
        commits.push(roots);
        const live = new Set();
        function visit(node) {
          live.add(node.id);
          if (!handles.has(node.id)) handles.set(node.id, { id: node.id });
          node.children.forEach(visit);
        }
        roots.forEach(visit);
        for (const id of handles.keys()) if (!live.has(id)) handles.delete(id);
      },
      handle(id) {
        assert.ok(handles.has(id), 'ref requested before commit');
        return handles.get(id);
      },
      ...options,
    },
    (error) => errors.push(error)
  );
  return {
    commits,
    creates,
    errors,
    handles,
    root,
    render: (element) => act(() => root.render(element)),
    unmount: () => act(() => root.unmount()),
  };
}

test('publishes handles before layout effects and delivers current callbacks and raw text', async () => {
  const app = mount();
  const ref = React.createRef(),
    observed = [],
    edits = [];
  let cleanups = 0;
  function Composer({ version }) {
    React.useLayoutEffect(() => {
      observed.push(ref.current);
    });
    React.useEffect(
      () => () => {
        cleanups++;
      },
      []
    );
    return h(
      'editor',
      { key: 'a', ref, format: (s) => s.toUpperCase(), onInput: () => edits.push(version) },
      '草稿'
    );
  }
  await app.render(h(Composer, { version: 1 }));
  const [first] = app.commits[0];
  assert.equal(ref.current, app.handles.get(first.id));
  assert.deepEqual(Object.keys(first.props), ['format', 'onInput']);
  assert.equal(first.props.format('ab'), 'AB');
  assert.equal(first.children[0].type, 'raw');
  assert.deepEqual(first.children[0].props, { text: '草稿' });
  first.props.onInput();
  await app.render(h(Composer, { version: 2 }));
  const [second] = app.commits[1];
  assert.equal(second.children[0], first.children[0]);
  assert.equal(observed[0], observed[1]);
  second.props.onInput();
  assert.deepEqual(edits, [1, 2]);
  await app.unmount();
  await app.unmount();
  assert.equal(ref.current, null);
  assert.equal(cleanups, 1);
  assert.deepEqual(app.commits.at(-1), []);
  assert.equal(app.handles.size, 0);
  assert.deepEqual(app.errors, []);
  assert.throws(() => app.root.render(null), /unmounted/);
});

test('a keyed move preserves local state and only changed branches are projected', async () => {
  const app = mount();
  const updates = new Map(),
    disposed = [];
  function Item({ name }) {
    const [value, setValue] = React.useState(0);
    React.useLayoutEffect(() => {
      updates.set(name, setValue);
      return () => {
        updates.delete(name);
        disposed.push(name);
      };
    }, []);
    return h('label', { name }, value);
  }
  const list = (keys) =>
    h(
      'row',
      null,
      keys.map((name) => h(Item, { key: name, name }))
    );
  await app.render(list(['A', 'B', 'C']));
  const [a, b, c] = app.commits[0][0].children;
  app.creates.length = 0;
  await act(() => updates.get('B')(5));
  assert.deepEqual(
    app.creates.map((node) => node.type),
    ['raw', 'label', 'row']
  );
  const edited = app.commits[1][0].children[1];
  assert.equal(edited.id, b.id);
  assert.equal(edited.children[0].props.text, '5');
  assert.equal(b.children[0].props.text, '0');
  app.creates.length = 0;
  await app.render(list(['C', 'B', 'A']));
  assert.deepEqual(
    app.creates.map((node) => node.type),
    ['row']
  );
  const reordered = app.commits[2][0].children;
  assert.equal(reordered[0], c);
  assert.equal(reordered[1], edited);
  assert.equal(reordered[2], a);
  assert.deepEqual(disposed, []);
  await app.render(list(['A', 'C']));
  assert.deepEqual(disposed, ['B']);
  await app.render(list(['B', 'A', 'C']));
  const fresh = app.commits.at(-1)[0].children[0];
  assert.notEqual(fresh.id, b.id);
  assert.equal(fresh.children[0].props.text, '0');
  await app.unmount();
  assert.equal(disposed.length, 4);
  assert.deepEqual(app.errors, []);
});

test('Activity drops hidden refs, preserves React state and shows latest props on reveal', async () => {
  const app = mount();
  const ref = React.createRef();
  let edit;
  function Area({ title }) {
    const [n, setN] = React.useState(1);
    edit = setN;
    return h('label', { title, ref }, n);
  }
  const tree = (mode, title) => h(React.Activity, { mode }, h(Area, { title }));
  await app.render(tree('visible', 'A'));
  const first = ref.current;
  await act(() => edit(2));
  await app.render(tree('hidden', 'B'));
  assert.equal(ref.current, null);
  assert.equal(app.handles.size, 0);
  await app.render(tree('visible', 'C'));
  assert.notEqual(ref.current, first);
  assert.equal(ref.current.id, first.id);
  assert.equal(app.commits.at(-1)[0].props.title, 'C');
  assert.equal(app.commits.at(-1)[0].children[0].props.text, '2');
  await app.unmount();
  assert.deepEqual(app.errors, []);
});

test('an abandoned update never creates application nodes or attaches refs', async () => {
  const app = mount();
  const attached = [];
  await act(() => {
    app.root.render(
      h('editor', {
        ref: (value) => {
          attached.push(value);
        },
      })
    );
    app.root.unmount();
  });
  assert.deepEqual(app.creates, []);
  assert.deepEqual(attached, []);
  assert.deepEqual(app.errors, []);
});

test('a failed projection does not poison subsequent updates', async () => {
  const app = mount({
    create(type, id, props, children) {
      if (props.fail) throw new Error('measure failed');
      return { type, id, props, children };
    },
  });
  await app.render(h('row', null, h('editor', { fail: true })));
  assert.match(app.errors[0].message, /measure failed/);
  assert.deepEqual(app.commits, []);
  await app.render(h('row', null, h('editor', { fail: false })));
  assert.equal(app.commits.at(-1)[0].children[0].props.fail, false);
  await app.unmount();
});

test('ESM exports the host entry without loading the Canvas renderer', async () => {
  const { createHostRoot } = await import('motmot-react/host');
  const nodes = [];
  const root = createHostRoot({
    types: ['label'],
    create: (_, id, props) => ({ id, props }),
    handle: (id) => id,
    commit: (roots) => nodes.push(...roots),
  });
  await act(() => root.render(h('label', { text: 'rendered' })));
  assert.equal(nodes[0].props.text, 'rendered');
  await act(() => root.unmount());
});
