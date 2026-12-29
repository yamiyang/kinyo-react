import { createBackend } from './backend';
import { diff } from './patch';
import type { Stats, Size } from './model';
import type { Scene } from './tree';
import { workerSource } from './embedded';

export interface Frame extends Stats {
  thread: 'main' | 'worker';
  /** Changed host records sent to the worker. Zero on main. */
  updates: number;
  /** Layout and paint time, excluding React reconciliation and message latency. */
  renderMs: number;
}
export interface Options {
  width: number;
  height: number;
  pixelRatio?: number;
  cache?: boolean;
  worker?: boolean | (() => Worker);
  onFrame?: (frame: Frame) => void;
  onFallback?: (reason: string) => void;
  onError?: (error: unknown) => void;
}
function embeddedWorker() {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function sizeOf(o: Options): Size {
  const size = {
    width: o.width,
    height: o.height,
    pixelRatio: o.pixelRatio ?? globalThis.devicePixelRatio ?? 1,
    cache: o.cache !== false,
  };
  if (![size.width, size.height, size.pixelRatio].every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError('Expected positive, finite canvas dimensions and pixel ratio');
  return size;
}

type Reply =
  | { type: 'click'; id: number }
  | { type: 'frame'; bitmap: ImageBitmap; stats: Stats; renderMs: number; updates: number };
export function runtime(
  canvas: HTMLCanvasElement,
  initial: Options,
  emit: (id: number, event: string, value?: unknown) => void
) {
  let opts = initial,
    size = sizeOf(opts);
  let scene: Scene | undefined, sent: Scene | undefined;
  let main: ReturnType<typeof createBackend> | undefined;
  let remote: Worker | undefined;
  let pending = false,
    busy = false,
    dead = false,
    failed = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let reason = '';
  function click(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    // A detached canvas may be composited by a host passing logical coordinates.
    remote?.postMessage({
      type: 'click',
      x: ((e.clientX - rect.left) * size.width) / (rect.width || size.width),
      y: ((e.clientY - rect.top) * size.height) / (rect.height || size.height),
    });
  }
  function stop() {
    canvas.removeEventListener('click', click);
    clearTimeout(watchdog);
    remote?.terminate();
    remote = sent = undefined;
    busy = pending = false;
  }
  function fail(message: string) {
    if (dead) return;
    failed = true;
    stop();
    reason = message;
    opts.onFallback?.(message);
    paint();
  }
  function start() {
    const worker = typeof opts.worker === 'function' ? opts.worker() : embeddedWorker();
    remote = worker;
    canvas.addEventListener('click', click);
    worker.onerror = (e) => {
      if (worker === remote) {
        e.preventDefault();
        fail(e.message || 'Worker unavailable');
      }
    };
    worker.onmessageerror = () => {
      if (worker === remote) fail('Cannot decode worker reply');
    };
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.type === 'click') {
        if (worker === remote) emit(data.id, 'onClick');
        return;
      }
      const { bitmap } = data;
      try {
        if (dead || worker !== remote) return;
        clearTimeout(watchdog);
        busy = false;
        // Show completed frames even under continuous input; a single newer
        // commit is queued. Only stale dimensions invalidate the whole frame.
        if (
          pending &&
          (bitmap.width !== Math.round(size.width * size.pixelRatio) ||
            bitmap.height !== Math.round(size.height * size.pixelRatio))
        ) {
          paint();
          return;
        }
        if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
        if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
        canvas.style.width = size.width + 'px';
        canvas.style.height = size.height + 'px';
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0);
        opts.onFrame?.({ ...data.stats, thread: 'worker', updates: data.updates, renderMs: data.renderMs });
        if (pending && !busy) paint();
      } finally {
        bitmap.close();
      }
    };
  }
  function paint() {
    if (dead || !scene) return;
    if (
      opts.worker &&
      !failed &&
      scene.canUseWorker &&
      typeof Worker === 'function' &&
      typeof OffscreenCanvas === 'function'
    ) {
      main?.destroy();
      main = undefined;
      if (busy) {
        pending = true;
        return;
      }
      pending = false;
      reason = '';
      try {
        if (!remote) start();
        busy = true;
        remote!.postMessage({ type: 'render', patch: diff(scene, sent, size) });
        sent = scene;
        watchdog = setTimeout(() => fail('Worker frame timed out'), 5000);
      } catch (error) {
        fail(String(error));
      }
      return;
    }
    if (remote) stop();
    if (opts.worker && !failed) {
      const why = scene.canUseWorker
        ? 'OffscreenCanvas or Worker unavailable'
        : 'Interactive controls require the main thread';
      if (why !== reason) opts.onFallback?.(why);
      reason = why;
    }
    const startTime = performance.now();
    main ??= createBackend(canvas, emit);
    const stats = main.render(scene.roots, size.width, size.height, size.pixelRatio, size.cache);
    opts.onFrame?.({ ...stats, thread: 'main', updates: 0, renderMs: performance.now() - startTime });
  }
  return {
    present(next: Scene) {
      scene = next;
      paint();
    },
    configure(next: Options) {
      const target = sizeOf(next);
      const change = !!opts.worker !== !!next.worker || (failed && opts.worker !== next.worker);
      const redraw =
        change ||
        target.width !== size.width ||
        target.height !== size.height ||
        target.cache !== size.cache ||
        target.pixelRatio !== size.pixelRatio;
      opts = next;
      size = target;
      if (change) {
        stop();
        failed = false;
        reason = '';
      }
      if (redraw) paint();
    },
    destroy() {
      dead = true;
      stop();
      main?.destroy();
      main = undefined;
      scene = undefined;
    },
  };
}
