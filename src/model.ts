/** Stable host ids survive reordering. revision changes on visual or descendant edits. */
export interface SceneNode {
  id: number;
  type: string;
  props: Record<string, any>;
  children: SceneNode[];
  revision: number;
}
export interface Stats {
  nodes: number;
  paints: number;
  reused: number;
}
export interface Size {
  width: number;
  height: number;
  pixelRatio: number;
  cache: boolean;
}
export type WireNode = Omit<SceneNode, 'children' | 'props'> & {
  children: number[];
  props?: SceneNode['props'];
};
export interface Patch extends Size {
  roots: number[];
  updates: WireNode[];
  removed: number[];
}
