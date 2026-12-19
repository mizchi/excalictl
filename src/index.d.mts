export type Direction = "right-of" | "left-of" | "below" | "above";
export type Operation =
  | readonly ["move", id: string, dx: number, dy: number]
  | readonly ["text", id: string, value: string]
  | readonly ["insert", edge: string, id: string, label: string]
  | readonly ["add", id: string, label: string, direction: Direction, target: string, gap: number]
  | readonly ["place", id: string, direction: Direction, target: string, gap: number];

export interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Binding {
  elementId: string;
  focus: number;
  gap: number;
}
export interface Element extends Box {
  type: "rectangle" | "ellipse" | "diamond" | "text" | "arrow" | "line" | "image";
  text?: string;
  originalText?: string;
  containerId?: string | null;
  startBinding?: Binding | null;
  endBinding?: Binding | null;
  points?: [number, number][];
  [key: string]: unknown;
}

export interface Scene {
  type: "excalidraw";
  version: 2;
  elements: Element[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}
export interface Quality {
  text: { retained: number; total: number };
  connections: { retained: number; total: number };
  editable: number;
  total: number;
  images: string[];
}
export interface Result {
  svg: string;
  json: string;
  elements: Element[];
  quality: Quality;
  warnings: string[];
}
export interface SourceResult {
  svg: string;
  boxes: Box[];
  warnings: string[];
}
export interface Change {
  id: string;
  field: string;
  before: unknown;
  after: unknown;
}
export interface ConvertOptions {
  profile?: "compact" | "import";
  text?: string;
  nativeOnly?: boolean;
}
export interface Editor {
  lint(input: string, options?: ConvertOptions): Promise<Pick<Result, "quality" | "warnings">>;
  convert(input: string, options?: ConvertOptions): Promise<Result>;
  patch(
    input: string,
    ops: readonly Operation[],
    options?: { layout?: boolean; profile?: "compact" },
  ): Promise<SourceResult | Result>;
  sync(
    source: string,
    edited: string,
    options?: { profile?: "compact" },
  ): Promise<SourceResult & { ops: Operation[] }>;
  close(): Promise<void>;
}
export function openEditor(): Promise<Editor>;
export function diffScenes(base: Scene, next: Scene): Change[];
export function mergeScenes(base: Scene, left: Scene, right: Scene): Scene;
export function graphSource(elements: Element[], format: "mmd" | "d2"): string;
