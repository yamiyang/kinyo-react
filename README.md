# Motmot React

**English** · [简体中文](README_CN.md)　 [![Canvas CI](https://github.com/yamiyang/motmot-react/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/motmot-react/actions/workflows/canvas.yml)

Keep React state, keys and hooks. Paint a subtree on a Motmot canvas with reusable layers, flex layout and optional worker rendering.

- **React 19.3 source preview.** Use Canvas in an app, or call createRoot on a dedicated canvas.
- **Incremental updates.** Callback functions stay local. The worker receives changed nodes and sends back bitmaps.
- **Mixed applications.** Keep browser semantics in the host. Editors, sliders, selects, switches and tables use main-thread rendering for the whole canvas.
- **Application hosts.** Use `createHostRoot` from `motmot-react/host` for a main-thread Motmot runtime. React commits immutable branches with live callbacks and resolves refs through the runtime after layout. The [host tests](test/host.test.cjs) cover key moves, refs, hidden trees and teardown.

[Guide](https://yamiyang.github.io/motmot/?lang=en#/docs/react) · [Try it](https://yamiyang.github.io/motmot/react/?lang=en) · [Compare with React DOM](https://yamiyang.github.io/motmot/react/?compare=1&lang=en) · [Vite example](https://github.com/yamiyang/motmot/tree/master/examples/react) · [Benchmarks](https://github.com/yamiyang/motmot/tree/master/examples/react/bench)
