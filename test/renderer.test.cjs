const test = require('node:test');
const assert = require('node:assert/strict');
const { Tree, insert, remove } = require('../dist/tree');
const { diff, apply } = require('../dist/patch');
const { reconcilerRoot } = require('../dist/reconciler');
const React = require('react');
const { View, Text, Button } = require('../dist');
const size = { width: 200, height: 100, pixelRatio: 1, cache: true };

test('callbacks remain local and refresh without invalidating cached pixels', () => {
  const commits = [];
  const t = new Tree((s) => commits.push(s));
  let selected = '';
  const view = t.instance('view', { style: { width: 16 }, onClick: () => (selected = 'before') });
  insert(t, view);
  t.commit();
  const message = structuredClone(diff(commits[0], undefined, size));
  assert.equal(message.updates[0].props.onClick, true);
  view.props = { style: { width: 16 }, onClick: () => (selected = 'after') };
  t.commit();
  assert.equal(commits.length, 1);
  t.dispatch(view.id, 'onClick');
  assert.equal(selected, 'after');
  remove(t, view);
  t.commit();
  selected = '';
  t.dispatch(view.id, 'onClick');
  assert.equal(selected, '');
});
test('worker changes include all ancestors, skip siblings and remove orphan nodes', () => {
  const commits = [];
  const t = new Tree((s) => commits.push(s));
  const group = t.instance('view', {}),
    label = t.instance('text', {}),
    value = t.instance('raw', { text: 'one' });
  const sibling = t.instance('button', { text: 'stay' }),
    nodes = new Map();
  insert(t, group);
  insert(group, label);
  insert(label, value);
  insert(group, sibling);
  t.commit();
  apply(nodes, structuredClone(diff(commits[0], undefined, size)));
  const stable = nodes.get(sibling.id);
  value.props = { text: 'two' };
  t.commit();
  value.props = { text: 'three' };
  t.commit();
  const change = structuredClone(diff(commits[2], commits[0], size));
  assert.deepEqual(
    change.updates.map((n) => n.id),
    [value.id, label.id, group.id]
  );
  assert.equal(change.updates[1].props, undefined);
  assert.deepEqual(apply(nodes, change), commits[2].roots);
  assert.equal(nodes.get(sibling.id), stable);
  remove(group, label);
  t.commit();
  const final = diff(commits[3], commits[2], size);
  assert.deepEqual(final.removed, [value.id, label.id]);
  assert.deepEqual(apply(nodes, final), commits[3].roots);
  assert.equal(nodes.size, 2);
});
test('switching to an editor routes the scene to the main thread', () => {
  let scene;
  const t = new Tree((s) => (scene = s));
  insert(t, t.instance('input', { value: 'abc' }));
  t.commit();
  assert.equal(scene.canUseWorker, false);
  t.children[0].hidden = true;
  t.commit();
  assert.equal(scene.canUseWorker, true);
});
test('React reconciles hooks, text edits, keyed order and effect disposal', { timeout: 5000 }, async () => {
  const h = React.createElement;
  let dispose = 0,
    resolve,
    reject;
  const wait = () =>
    new Promise((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
  const t = new Tree((s) => resolve(s));
  const root = reconcilerRoot(t, (e) => reject(e));
  function Counter() {
    const [n, set] = React.useState(0);
    React.useLayoutEffect(
      () => () => {
        dispose++;
      },
      []
    );
    return h(
      View,
      null,
      n
        ? [h(Button, { key: 'b', onClick: () => set(n + 1) }, 'add'), h(Text, { key: 't' }, n)]
        : [h(Text, { key: 't' }, n), h(Button, { key: 'b', onClick: () => set(n + 1) }, 'add')]
    );
  }
  const first = wait();
  root.render(h(Counter));
  const [text, button] = (await first).roots[0].children;
  const second = wait();
  t.dispatch(button.id, 'onClick');
  const next = (await second).roots[0].children;
  assert.equal(next[0], button);
  assert.equal(next[1].id, text.id);
  assert.equal(next[1].children[0].props.text, '1');
  root.unmount();
  assert.equal(dispose, 1);
});
