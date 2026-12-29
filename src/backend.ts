import { Element, useElement, type Brush, type Canvas, type ElementConfig } from 'muser';
import { layout, type LayoutBox, type LayoutNode } from 'muser-layout';
import { brushLabel, brushMeasure, layoutText } from 'muser-text';
import { Button, defaultTheme, Input, Select, Slider, Switch, type Theme } from 'muser-ui';
import { TableElement, type Row } from 'muser-table';
import type { SceneNode, Stats } from './model';

type Emit = (id: number, event: string, value?: unknown) => void;
type Props = SceneNode['props'];
type Host = new (config: ElementConfig) => Element;
interface Plan extends LayoutNode {
  node: SceneNode;
  style: Props;
  label: string;
  children: Plan[];
}

// Operations such as moving a card affect the parent's composition but leave the
// card's pixels intact. Keep placement coordinates separate from paint props.
interface Placement {
  id: number;
  revision: number;
  x: number;
  y: number;
  width: number;
  height: number;
  cache: boolean;
  type: string;
  clickable: boolean;
  children: Placement[];
  props: Props;
  measure?: LayoutNode['measure'];
}

function content(node: SceneNode): string {
  return String(node.props.text ?? node.children.map(content).join(''));
}

function font(p: Props, size = 16) {
  return (
    (p.fontWeight ?? 400) +
    ' ' +
    (p.fontSize ?? size) +
    'pr ' +
    (p.fontFamily ?? 'Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif')
  );
}

function paragraph(b: Brush, ratio: number, value: string, p: Props, width: number) {
  return layoutText(value, {
    measure: brushMeasure(b, ratio, font(p)),
    width,
    lineHeight: p.lineHeight ?? Math.ceil((p.fontSize ?? 16) * 1.4),
    wrap: p.wrap === false ? 'none' : 'word',
  });
}

// Intrinsic sizing can be requested repeatedly for a static label as siblings
// change. Retain the last width only; editing and DPR changes drop the closure.
function memoMeasure(measure: NonNullable<LayoutNode['measure']>) {
  let limit: number | undefined;
  let result: ReturnType<typeof measure>;
  return (width: number) => {
    if (width !== limit) {
      result = measure(width);
      limit = width;
    }
    return result;
  };
}

function prepare(node: SceneNode, root: Element, previous: Map<number, Placement>, cache: boolean): Plan {
  const p = { ...node.props.style, ...node.props };
  const label = node.type === 'view' ? '' : content(node);
  const children =
    node.type === 'view' ? node.children.map((child) => prepare(child, root, previous, cache)) : [];
  const plan: Plan = { node, label, style: p, children };
  const old = previous.get(node.id);
  if (
    cache &&
    p.cache !== false &&
    old?.cache &&
    old.type === node.type &&
    old.revision === node.revision &&
    old.measure
  ) {
    plan.measure = old.measure;
    return plan;
  }
  switch (node.type) {
    case 'view':
      break;
    case 'raw':
    case 'text':
      plan.measure = (width) => {
        const box = paragraph(root.brush, root.PR, label, p, width);
        return { width: Math.ceil(box.width), height: box.height };
      };
      break;
    case 'button': {
      const measure = brushMeasure(root.brush, root.PR, widgetTheme(p, true).font ?? defaultTheme.font);
      plan.measure = () => ({ width: Math.ceil(measure(label)) + 32, height: 40 });
      break;
    }
    case 'switch':
      p.width ??= 48;
      p.height ??= 28;
      break;
    case 'slider':
    case 'select':
    case 'input':
      plan.measure = () => ({ width: 180, height: 40 });
      break;
    case 'table':
      plan.measure = () => ({ width: 320, height: 240 });
      break;
    default:
      throw new Error('Unknown Muser host type: ' + node.type);
  }
  if (plan.measure && (node.type === 'text' || node.type === 'raw' || node.type === 'button'))
    plan.measure = memoMeasure(plan.measure);
  return plan;
}

function widgetTheme(p: Props, button: boolean) {
  const theme: Partial<Theme> = { ...p.theme };
  if (p.fontSize || p.fontWeight || p.fontFamily || !theme.font)
    theme.font = font({ fontWeight: 500, ...p }, 13);
  if (button) {
    if (p.backgroundColor) theme.accent = p.backgroundColor;
    if (p.color) theme.surface = p.color;
  } else {
    if (p.backgroundColor) theme.surface = p.backgroundColor;
    if (p.color) theme.text = p.color;
  }
  return theme;
}

function propsFor(plan: Plan, children: Placement[], emit: Emit, old?: Placement): Props {
  const { node, label, style: p } = plan;
  const { id, type } = node;
  const { backgroundColor, borderColor, borderRadius, borderWidth, disabled, motion, locale } = p;
  const box = {
    backgroundColor,
    borderColor,
    borderRadius,
    borderWidth,
    click: !disabled && p.onClick ? () => emit(id, 'onClick') : undefined,
  };
  if (type === 'view') return { ...box, children };
  if (type === 'text' || type === 'raw') {
    const {
      color,
      fontSize,
      fontFamily,
      fontWeight,
      lineHeight,
      wrap,
      textAlign,
      padding,
      paddingTop,
      paddingRight,
      paddingBottom,
      paddingLeft,
    } = p;
    return {
      ...box,
      label,
      color,
      fontSize,
      fontFamily,
      fontWeight,
      lineHeight,
      wrap,
      textAlign,
      padding,
      paddingTop,
      paddingRight,
      paddingBottom,
      paddingLeft,
    };
  }
  if (type === 'table') {
    return {
      data: p.data ?? p.rows ?? [],
      dataConfig: p.dataConfig ?? p.columns ?? {},
      config: p.config,
      scrollTop: p.scrollTop,
      scrollLeft: p.scrollLeft,
      activate: p.activate,
      onRowClick: (_row: Row, index: number) => emit(id, 'onRowClick', index),
      onActivate: (index: number) => emit(id, 'onActivate', index),
    };
  }
  const theme = widgetTheme(p, type === 'button');
  const prior: Partial<Theme> | undefined = old?.props.theme;
  const sameTheme =
    prior &&
    Object.keys(prior).length === Object.keys(theme).length &&
    (Object.keys(theme) as (keyof Theme)[]).every((key) => Object.is(theme[key], prior[key]));
  const common = { theme: sameTheme ? prior : theme, disabled, motion, locale };
  const onChange = (value: unknown) => emit(id, 'onChange', value);
  switch (type) {
    case 'button':
      return { ...common, text: label, variant: p.variant, action: () => emit(id, 'onClick') };
    case 'switch':
      return { ...common, value: !!p.value, onChange };
    case 'slider':
      return { ...common, value: p.value ?? 0, min: p.min, max: p.max, step: p.step, onChange };
    case 'select':
      return {
        ...common,
        value: p.value ?? '',
        placeholder: p.placeholder,
        options: p.options ?? [],
        onChange,
      };
    case 'input':
      return {
        ...common,
        value: p.value ?? '',
        placeholder: p.placeholder,
        label: p.label,
        password: p.password,
        error: p.error,
        readOnly: p.readOnly,
        maxLength: p.maxLength,
        onChange,
        onSubmit: (value: string) => emit(id, 'onSubmit', value),
      };
    default:
      throw new Error('Unknown control: ' + type);
  }
}

class Surface extends Element<Props> {
  created() {
    this.addEventListener('click', ({ event }) => {
      if (this.props.click) {
        event.stopPropagation();
        this.props.click();
      }
    });
  }
  protected background(b: Brush) {
    const { width, height } = this.config;
    const { backgroundColor, borderRadius = 0, borderColor, borderWidth = 1 } = this.props;
    const stroke = borderColor && borderWidth > 0 ? borderWidth : 0;
    if (!backgroundColor && !stroke) return;
    b.circleRect(
      [stroke / 2, stroke / 2, Math.max(0, width - stroke), Math.max(0, height - stroke), borderRadius],
      {
        fillStyle: backgroundColor,
        strokeStyle: stroke ? borderColor : undefined,
        lineWidth: stroke * this.PR,
      }
    );
  }
  render() {
    return (b: Brush) => {
      this.background(b);
      const p = this.props;
      const pad = p.padding ?? 0;
      const left = p.paddingLeft ?? pad;
      const top = p.paddingTop ?? pad;
      const width = this.config.width - left - (p.paddingRight ?? pad);
      const height = this.config.height - top - (p.paddingBottom ?? pad);
      if (width <= 0 || height <= 0) return;
      const box = paragraph(b, this.PR, p.label, p, width);
      const align = p.textAlign ?? 'left';
      const x = left + (align === 'right' ? width : align === 'center' ? width / 2 : 0);
      const y = top + Math.max(0, (height - box.height) / 2) + box.lineHeight / 2;
      for (const line of box.lines) {
        if (line.y >= height) break;
        brushLabel(b, this.PR, line.text, [x, y + line.y, width], {
          font: font(p),
          fillStyle: p.color ?? '#182622',
          textAlign: align,
          textBaseline: 'middle',
        });
      }
    };
  }
}

class Group extends Surface {
  render() {
    return (b: Brush) => {
      this.background(b);
      const live = new Set<string>();
      for (const item of this.props.children as Placement[]) {
        const key = String(item.id);
        live.add(key);
        const Ctor = hosts[item.type];
        const fresh = this.childMap[key]?.constructor !== Ctor;
        const child = useElement(Ctor, {
          key,
          width: item.width,
          height: item.height,
          alpha: true,
          cache: item.cache,
        })(item.props);
        child.element.config.cache = item.cache;
        if (fresh) {
          // Capture the id alone; retaining a placement here would pin the
          // original subtree and its table data for the lifetime of the parent.
          const id = item.id;
          const previous = child.element.beforeRender?.bind(child.element);
          const record = this.props.record;
          child.element.beforeRender = () => {
            record(id);
            previous?.();
          };
        }
        child.paste({ x: item.x, y: item.y });
      }
      for (const key of Object.keys(this.childMap)) {
        if (live.has(key)) continue;
        this.childMap[key].destroy();
        delete this.childMap[key];
      }
    };
  }
}

const hosts: Record<string, Host> = {
  view: Group,
  text: Surface,
  raw: Surface,
  button: Button,
  input: Input,
  switch: Switch,
  slider: Slider,
  select: Select,
  table: TableElement,
};

function pick(items: Placement[], x: number, y: number): number | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const dx = x - item.x,
      dy = y - item.y;
    if (dx < 0 || dx >= item.width || dy < 0 || dy >= item.height) continue;
    const nested = pick(item.children, dx, dy);
    if (nested !== undefined) return nested;
    if (item.clickable) return item.id;
  }
}

export function createBackend(canvas: Canvas, emit: Emit) {
  let stage: Group | undefined;
  let previous = new Map<number, Placement>();
  let top: Placement[] = [];
  let paints: Set<number> | undefined;
  const record = (id: number) => paints?.add(id);

  function render(
    nodes: SceneNode[],
    width: number,
    height: number,
    pixelRatio: number,
    cache = true
  ): Stats {
    if (!stage || stage.PR !== pixelRatio) {
      stage?.destroy();
      // transferToImageBitmap empties the stage in worker mode. Recompose the root
      // on every commit, retaining each child surface across commits.
      stage = new Group({ canvas, width, height, pixelRatio, alpha: true, cache: false });
      previous.clear();
    } else if (stage.config.width !== width || stage.config.height !== height) {
      Object.assign(stage.config, { width, height });
      stage.view.resize();
    }
    const root = stage;
    const plans = nodes.map((node) => prepare(node, root, previous, cache));
    const boxes = layout({ children: plans }, width, height);
    const next = new Map<number, Placement>();
    function arrange(plan: Plan, box: LayoutBox): Placement {
      const { node } = plan;
      const old = previous.get(node.id);
      const enabled = cache && plan.style.cache !== false;
      const { x, y } = box;
      // A positive logical size can still round to zero backing pixels.
      const width = Math.round(box.width * pixelRatio) ? box.width : 0;
      const height = Math.round(box.height * pixelRatio) ? box.height : 0;
      let children = plan.children.map((p, i) => arrange(p, box.children[i]));
      if (old && children.length === old.children.length && children.every((c, i) => c === old.children[i]))
        children = old.children;
      const identical =
        old && old.type === node.type && old.revision === node.revision && old.children === children;
      if (
        identical &&
        enabled &&
        old.cache &&
        x === old.x &&
        y === old.y &&
        width === old.width &&
        height === old.height
      ) {
        next.set(node.id, old);
        return old;
      }
      const props = identical ? old.props : propsFor(plan, children, emit, old);
      if (node.type === 'view') props.record = record;
      const item: Placement = {
        id: node.id,
        revision: node.revision,
        measure: plan.measure,
        x,
        y,
        width,
        height,
        cache: enabled,
        type: node.type,
        clickable: !!plan.style.onClick && !plan.style.disabled,
        children,
        props,
      };
      next.set(node.id, item);
      return item;
    }
    top = plans.map((p, i) => arrange(p, boxes.children[i]));
    paints = new Set();
    try {
      root.init({ children: top, record });
      previous = next;
      return { nodes: next.size, paints: paints.size, reused: next.size - paints.size };
    } finally {
      paints = undefined;
    }
  }
  return {
    render,
    hitTest(x: number, y: number) {
      if (!stage || x < 0 || y < 0 || x >= stage.config.width || y >= stage.config.height) return;
      return pick(top, x, y);
    },
    destroy() {
      stage?.destroy();
      stage = undefined;
      previous.clear();
      top = [];
    },
  };
}
