import {
  createElement,
  use,
  useLayoutEffect,
  useRef,
  type Context,
  type CSSProperties,
  type FC,
  type ReactNode,
} from 'react';
import type { LayoutStyle } from 'motmot-layout';
import type { ButtonProps, InputProps, ToggleProps, ChoiceProps, NumericProps } from 'motmot-ui/layers';
import type { TableProps } from 'motmot-table';
import { reconcilerRoot } from './reconciler';
import { runtime, type Options } from './runtime';
import { Tree } from './tree';
export type { Options, Frame } from './runtime';

export interface Style extends LayoutStyle {
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  color?: string;
  fontSize?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  lineHeight?: number;
  textAlign?: 'left' | 'center' | 'right';
}
export type NodeProps = Style & { cache?: boolean; style?: Style };
interface ContainerProps extends NodeProps {
  children?: ReactNode;
  onClick?: () => void;
}
interface LabelProps extends ContainerProps {
  text?: string;
  wrap?: boolean;
}
// These JSX components are renderer primitives, not components that create DOM nodes.
const host = <P extends object>(name: string): FC<P> => name as unknown as FC<P>;
export const View = host<ContainerProps>('view');
export const Text = host<LabelProps>('text');
export const Button = host<LabelProps & Omit<ButtonProps, 'text' | 'action'>>('button');
export const Switch = host<NodeProps & ToggleProps>('switch');
export const Input = host<NodeProps & InputProps>('input');
export const Slider = host<NodeProps & NumericProps>('slider');
export const Select = host<NodeProps & ChoiceProps>('select');
export const Table = host<
  NodeProps & Omit<TableProps, 'onRowClick'> & { onRowClick?: (index: number) => void }
>('table');

export function createRoot(canvas: HTMLCanvasElement, options: Options) {
  let current = options,
    closed = false;
  const report = (error: unknown) => (current.onError ?? console.error)(error);
  const tree = new Tree((scene) => driver.present(scene));
  const driver = runtime(canvas, options, tree.dispatch);
  const root = reconcilerRoot(tree, report);
  return {
    render(children: ReactNode, next?: Options) {
      if (closed) throw Error('Cannot render to an unmounted Motmot root');
      if (next) {
        current = next;
        driver.configure(next);
      }
      root.render(children);
    },
    unmount() {
      if (closed) return;
      closed = true;
      driver.destroy();
      root.unmount();
    },
  };
}

export interface CanvasProps extends Options {
  children?: ReactNode;
  className?: string;
  id?: string;
  style?: CSSProperties;
  'aria-label'?: string;
  /** Explicitly bridge selected React providers across the renderer boundary. */
  contexts?: readonly Context<any>[];
}
export function Canvas(props: CanvasProps) {
  const { children, contexts, id, className, style, 'aria-label': label, ...options } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const root = useRef<ReturnType<typeof createRoot> | null>(null);
  let content = children;
  for (const context of contexts ?? [])
    content = createElement(context.Provider, { value: use(context) }, content);
  useLayoutEffect(() => {
    const mounted = createRoot(ref.current!, options);
    root.current = mounted;
    return () => {
      root.current = null;
      mounted.unmount();
    };
  }, []);
  useLayoutEffect(() => {
    root.current!.render(content, options);
  });
  return createElement('canvas', {
    ref,
    id,
    className,
    'aria-label': label,
    style: { width: options.width, height: options.height, ...style },
  });
}
