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

export interface Binding {
  elementId: string;
  focus: number;
  gap: number;
}
export type Point = [number, number];
export type Kind =
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "text"
  | "arrow"
  | "line"
  | "freedraw"
  | "image";
export interface PngFile {
  id: string;
  mimeType: "image/png";
  dataURL: string;
  created: number;
}
export interface Label {
  text: string;
  fontSize: number;
  fontFamily: number;
  strokeColor: string;
  originalText?: string;
}

interface StrokeData {
  pressures?: number[];
  simulatePressure?: boolean;
  customData?: { excalictl: { d: string } };
}
export interface Item extends StrokeData {
  id: string;
  type: Kind;
  x: number;
  y: number;
  width?: number;
  height?: number;
  strokeColor: string;
  backgroundColor?: string;
  strokeWidth?: number;
  fillStyle?: string;
  strokeStyle?: string;
  opacity?: number;
  angle?: number;
  roughness?: number;
  roundness?: { type: number; value?: number } | null;
  seed?: number;
  text?: string;
  originalText?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: "left" | "center" | "right";
  label?: Label;
  start?: { id: string };
  end?: { id: string };
  points?: Point[];
  groupIds?: string[];
  fileId?: string;
  status?: "saved";
}
export type IconShape = { type: "icon"; id: string; x: number; y: number; size?: number } & (
  | { name: `lucide:${string}`; stroke?: string }
  | { name: `logos:${string}` | `lib:${string}`; stroke?: never }
);
export interface LibraryEntry {
  id: string;
  name?: string;
  ref: `lib:${string}`;
}
export interface LibraryAsset {
  elements: Element[];
  warnings: string[];
}
export interface IconPlacement {
  id: string;
  name: string;
  x: number;
  y: number;
  size: number;
  stroke?: string;
  index: number;
  groups: string[];
}
export interface IconAsset {
  left: number;
  top: number;
  width: number;
  height: number;
  body: string;
}
export interface Drawing {
  icons?: IconPlacement[];
  instances?: { index: number; elements: Element[] }[];
  rasterized?: boolean;
  items: Item[];
  files: Record<string, PngFile>;
  warnings: string[];
}
export type ParsedSvg = Drawing | { payload: string; preview: string };

export interface Element extends Box, StrokeData {
  roundness?: { type: number; value?: number } | null;
  strokeWidth?: number;
  backgroundColor?: string;
  opacity?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  type: Kind;
  index?: string | null;
  groupIds: string[];
  locked: boolean;
  angle: number;
  strokeColor: string;
  fileId?: string;
  textAlign?: "left" | "center" | "right";
  autoResize?: boolean;
  fontFamily?: number;
  fontSize?: number;
  boundElements?: { id: string; type: Kind }[] | null;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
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
  files: Record<string, PngFile>;
}
export interface Quality {
  text: { retained: number; total: number };
  connections: { retained: number; total: number };
  editable: number;
  total: number;
  images: string[];
}
export type Fidelity = "exact" | "approximate" | "rasterized";
export interface VisualReport {
  textRuns: number;
  findings: {
    kind: string;
    severity: "warn" | "fail";
    selector?: string;
    message: string;
  }[];
}
export interface Result {
  visual?: VisualReport;
  fidelity: Fidelity;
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
  /** Contents of a local .excalidrawlib file (UTF-8 JSON). */
  library?: string;
  visual?: boolean;
  profile?: "compact" | "import";
  text?: string;
  nativeOnly?: boolean;
}
export interface PatchOptions extends SyncOptions {
  layout?: boolean;
}
export interface SyncOptions {
  library?: string;
  profile?: "compact";
}
export interface Editor {
  lint(
    input: string,
    options?: ConvertOptions,
  ): Promise<Pick<Result, "quality" | "warnings" | "fidelity" | "visual">>;
  convert(input: string, options?: ConvertOptions): Promise<Result>;
  patch(
    input: string,
    ops: readonly Operation[],
    options?: PatchOptions,
  ): Promise<SourceResult | Result>;
  sync(
    source: string,
    edited: string,
    options?: SyncOptions,
  ): Promise<SourceResult & { ops: Operation[] }>;
  close(): Promise<void>;
}

export interface Rename {
  id: string;
  text: string;
}
// Chromium で呼び出す SDK のうち、この変換経路で使用する範囲。
export interface SceneSdk {
  getCommonBounds(elements: Element[]): [number, number, number, number];
  restoreElements(items: Item[], localElements: null): Element[];
  convertToExcalidrawElements(
    items: (Item | Pick<Item, "x" | "y" | "type" | "text" | "fontFamily" | "fontSize">)[],
    options?: { regenerateIds: boolean },
  ): Element[];
  newElementWith(element: Element, changes: Partial<Element>): Element;
  exportToSvg(options: {
    elements: Element[];
    files: Scene["files"];
    exportPadding: number;
    skipInliningFonts: boolean;
    appState: Record<string, unknown>;
  }): Promise<SVGSVGElement>;
  loadFromBlob(blob: Blob, localAppState: null, localElements: null): Promise<Scene>;
  serializeAsJSON(
    elements: Element[],
    appState: Scene["appState"],
    files: Scene["files"],
    source: "local",
  ): string;
}
