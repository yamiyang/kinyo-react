import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
const common = { bundle: true, platform: 'browser', target: 'es2020', minify: true };
const worker = await build({ ...common, entryPoints: ['src/worker.ts'], format: 'iife', write: false });
const source = worker.outputFiles[0].text;
await writeFile('dist/worker.js', source);
await writeFile('dist/embedded.js', 'exports.workerSource=' + JSON.stringify(source) + ';');
// Vite does not prebundle linked CommonJS packages. Keep React external to
// preserve hook identity across the application and the custom renderer.
await build({
  ...common,
  entryPoints: ['src/index.ts', 'src/host.ts'],
  format: 'esm',
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  // The two public entry points share one reconciler without importing the Canvas backend into host.
  splitting: true,
  chunkNames: 'react-runtime',
  define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
  plugins: [
    {
      name: 'react-singleton',
      setup(b) {
        b.onResolve({ filter: /^react$/ }, (args) =>
          args.kind === 'require-call'
            ? { path: 'react', namespace: 'react-peer' }
            : { path: 'react', external: true }
        );
        b.onLoad({ filter: /.*/, namespace: 'react-peer' }, () => ({
          contents: "import * as React from 'react'; module.exports = React;",
        }));
        b.onResolve({ filter: /^\.\/embedded$/ }, () => ({ path: process.cwd() + '/dist/embedded.js' }));
      },
    },
  ],
});
