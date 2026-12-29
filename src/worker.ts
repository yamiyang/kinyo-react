import { createBackend } from './backend';
import { apply } from './patch';
import type { Patch, SceneNode } from './model';

const canvas = new OffscreenCanvas(1, 1);
const nodes = new Map<number, SceneNode>();
// transferToImageBitmap clears the presentation surface after each frame.
const backend = createBackend(canvas, () => {}, false);
const worker = globalThis as unknown as {
  postMessage(message: unknown, transfers?: Transferable[]): void;
  onmessage: (
    evt: MessageEvent<{ type: 'render'; patch: Patch } | { type: 'click'; x: number; y: number }>
  ) => void;
};
worker.onmessage = ({ data }) => {
  if (data.type === 'click') {
    const id = backend.hitTest(data.x, data.y);
    if (id !== undefined) worker.postMessage({ type: 'click', id });
    return;
  }
  const { patch } = data;
  const start = performance.now();
  const stats = backend.render(apply(nodes, patch), patch.width, patch.height, patch.pixelRatio, patch.cache);
  const bitmap = canvas.transferToImageBitmap();
  worker.postMessage(
    { type: 'frame', stats, bitmap, updates: patch.updates.length, renderMs: performance.now() - start },
    [bitmap]
  );
};
