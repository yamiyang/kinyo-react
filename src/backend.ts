import { Element, useRenderNode, type RenderNode, type Brush, type Canvas, type ElementConfig } from 'motmot/core';
import { layout, type LayoutBox, type LayoutNode } from 'motmot-layout';
import { brushLabel, brushMeasure, layoutText, metrics } from 'motmot-text';
import { Button, defaultTheme, Input, Select, Slider, Switch, type Theme } from 'motmot-ui/layers';
import { TableElement, type Row } from 'motmot-table';
import type { SceneNode, Stats } from './model';

type Emit = (id: number, event: string, value?: unknown) => void;
type Props = SceneNode['props'];
type Host = new (config: ElementConfig) => RenderNode;
interface Plan extends LayoutNode {
  node: SceneNode;
  style: Props;
  label: string;
  children: Plan[];
}

// Operations such as moving a card affect the parent's composition but leave the
// card's pixels intact. Keep placement coordinates separate from paint props.
interface Placement {
  source: SceneNode;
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

function font(p: Props, size = 16, scale?: number) {
  const px = p.fontSize ?? size;
  return (
    (p.fontWeight ?? 400) +
    ' ' +
    (scale === undefined ? px + 'pr ' : px * scale + 'px ') +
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
      throw new Error('Unknown Motmot host type: ' + node.type);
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
    if (
      !stroke &&
      !borderRadius &&
      backgroundColor &&
      Number.isInteger(width * this.PR) &&
      Number.isInteger(height * this.PR)
    ) {
      const ctx = b.ctx;
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, width * this.PR, height * this.PR);
      return;
    }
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
      const align = p.textAlign ?? 'left';
      const x = left + (align === 'right' ? width : align === 'center' ? width / 2 : 0);
      // A leaf has a dedicated, saved drawing context. When the whole label
      // fits, a single Motmot Text measurement suffices. Only build grapheme
      // offsets and line records when wrapping or truncation is possible.
      if (!/[\r\n]/.test(p.label)) {
        const ctx = b.ctx;
        ctx.font = font(p, 16, this.PR);
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        if (metrics(ctx, p.label).width <= width * this.PR) {
          ctx.fillStyle = p.color ?? '#182622';
          const line = p.lineHeight ?? Math.ceil((p.fontSize ?? 16) * 1.4);
          ctx.fillText(p.label, x * this.PR, (top + Math.max(height, line) / 2) * this.PR);
          return;
        }
      }
      const box = paragraph(b, this.PR, p.label, p, width);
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
        const child = useRenderNode(Ctor, {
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

// Only fields that cannot change flex sizing belong here. Unknown properties,
// structural edits and automatic text sizes take the normal measurement path.
const paintOnly = new Set([
  'backgroundColor',
  'color',
  'borderRadius',
  'borderColor',
  'borderWidth',
  'textAlign',
  'onClick',
  'disabled',
  'motion',
  'variant',
]);
const typography = new Set(['fontWeight', 'fontSize', 'fontFamily', 'lineHeight', 'wrap', 'text', 'theme']);
function stableBox(old: SceneNode, node: SceneNode, style: Props) {
  if (old.type === 'view' && old.props === node.props) return true;
  const before = { ...old.props.style, ...old.props };
  const fixed = typeof style.width === 'number' && typeof style.height === 'number';
  if (!fixed && node.type !== 'view' && content(old) !== content(node)) return false;
  const changed = (key: string) =>
    key !== 'style' &&
    !Object.is(before[key], style[key]) &&
    !paintOnly.has(key) &&
    !(fixed && typography.has(key));
  for (const key in before) if (changed(key)) return false;
  for (const key in style) if (!(key in before) && changed(key)) return false;
  return true;
}

// A row or column is disjoint if adjacent boxes are ordered along one
// common axis. Layout sizes are nonnegative, so the proof is transitive.
// Mixed or overlapping layouts still use the per-region intersection test.
function separated(items: Placement[]) {
  let row = true,
    column = true;
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1],
      b = items[i];
    row = row && a.x + a.width <= b.x;
    column = column && a.y + a.height <= b.y;
    if (!row && !column) return false;
  }
  return true;
}

// Isolated leaves under transparent groups can be copied up the chain, without
// blending old pixels twice. Validate every path before touching any canvas.
interface Region {
  group: Group;
  child: RenderNode;
  items: Placement[];
  item: Placement;
  x: number;
  y: number;
  parent?: Region;
}
function patchRegions(root: Group, top: Placement[], size: number, paints: Set<number>) {
  const ratio = root.PR;
  const leaves: Region[] = [];
  // Bound both irregular overlap tests and the work of propagating each
  // dirty leaf up its ancestry. A full pass copies at most one image per node.
  let budget = size * 4;
  let copies = size;
  function collect(group: Group, items: Placement[], depth: number, parent?: Region): boolean {
    const prior: Placement[] = group.props.children;
    if (items === prior) return true;
    const disjoint = separated(items);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item === prior[i]) continue;
      const { x, y, width, height, type } = item;
      if (type !== 'text' && type !== 'raw' && type !== 'view') return false;
      if (
        width <= 0 ||
        height <= 0 ||
        x < 0 ||
        y < 0 ||
        x + width > group.config.width ||
        y + height > group.config.height ||
        !Number.isInteger(x * ratio) ||
        !Number.isInteger(y * ratio) ||
        !Number.isInteger(width * ratio) ||
        !Number.isInteger(height * ratio)
      )
        return false;
      if (!disjoint) {
        if ((budget -= items.length) < 0) return false;
        for (const other of items) {
          if (
            item !== other &&
            other.x < x + width &&
            x < other.x + other.width &&
            other.y < y + height &&
            y < other.y + other.height
          )
            return false;
        }
      }
      const child = group.childMap[item.id];
      if (!child || child.disposed) return false;
      const part = { group, child, items, item, x: x * ratio, y: y * ratio, parent };
      if (!item.children.length) {
        if ((copies -= depth) < 0) return false;
        leaves.push(part);
      } else if (
        !(child instanceof Group) ||
        item.props.backgroundColor ||
        item.props.borderColor ||
        item.source.props !== prior[i].source.props ||
        !collect(child, item.children, depth + 1, part)
      )
        return false;
    }
    return true;
  }
  if (!collect(root, top, 1)) return false;
  for (const leaf of leaves) {
    leaf.child.init(leaf.item.props);
    const dirty = paints.has(leaf.item.id);
    const w = leaf.item.width * ratio,
      h = leaf.item.height * ratio;
    let sx = 0,
      sy = 0;
    for (let part: Region | undefined = leaf; part; part = part.parent) {
      const { group, child, items, x, y, parent } = part;
      // Keep the retained inputs current for events and later full renders.
      if (group.props.children !== items) group.view.props.patch({ children: items });
      if (!dirty) continue;
      if (parent) paints.add(parent.item.id);
      const ctx = group.context;
      ctx.clearRect(x + sx, y + sy, w, h);
      ctx.drawImage(child.canvas, sx, sy, w, h, x + sx, y + sy, w, h);
      sx += x;
      sy += y;
    }
  }
  return true;
}

export function createBackend(canvas: Canvas, emit: Emit, preserveFrame = true) {
  let stage: Group | undefined;
  let previous = new Map<number, Placement>();
  let top: Placement[] = [];
  let retain = false;
  // Build replacements without mutating the active tree. A late sizing change
  // can invalidate an earlier sibling's position, so abort as one transaction.
  function refresh(
    nodes: SceneNode[],
    items: Placement[],
    root: Group,
    changes: Placement[]
  ): Placement[] | undefined {
    if (nodes.length !== items.length) return;
    let result = items;
    for (let i = 0; i < items.length; i++) {
      const old = items[i],
        node = nodes[i];
      if (old.source === node) continue;
      if (old.id !== node.id || old.type !== node.type) return;
      const group = node.type === 'view';
      const style = { ...node.props.style, ...node.props };
      if (!stableBox(old.source, node, style)) return;
      const children = group ? refresh(node.children, old.children, root, changes) : old.children;
      if (!children) return;
      const plan: Plan = group
        ? { node, style, label: '', children: [] }
        : prepare(node, root, previous, true);
      const props = propsFor(plan, children, emit, old);
      if (group) props.record = record;
      const item: Placement = {
        ...old,
        source: node,
        revision: node.revision,
        measure: plan.measure,
        clickable: !!style.onClick && !style.disabled,
        children,
        props,
      };
      if (result === items) result = items.slice();
      result[i] = item;
      changes.push(item);
    }
    return result;
  }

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
      retain = false;
    } else if (stage.config.width !== width || stage.config.height !== height) {
      Object.assign(stage.config, { width, height });
      stage.view.resize();
      retain = false;
    }
    const root = stage;
    if (retain && cache) {
      const changes: Placement[] = [];
      const updated = refresh(nodes, top, root, changes);
      if (updated) {
        for (const item of changes) previous.set(item.id, item);
        top = updated;
        return paint(root, preserveFrame && changes.length < previous.size);
      }
    }
    retain = cache;
    const plans = nodes.map((node) => prepare(node, root, previous, cache));
    const boxes = layout({ children: plans }, width, height);
    const next = new Map<number, Placement>();
    function arrange(plan: Plan, box: LayoutBox): Placement {
      const { node } = plan;
      const old = previous.get(node.id);
      const enabled = cache && plan.style.cache !== false;
      if (!enabled) retain = false;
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
        source: node,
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
    previous = next;
    return paint(root);
  }
  function paint(root: Group, partial = false) {
    paints = new Set();
    try {
      if (!partial || !patchRegions(root, top, previous.size, paints)) root.init({ children: top, record });
      return { nodes: previous.size, paints: paints.size, reused: previous.size - paints.size };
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
      retain = false;
      top = [];
    },
  };
}
