import type { ThemePack } from './theme-pack.ts';
import type { ChartPalette } from './chart-palettes.ts';
import type { Direction, Edge, Graph, GraphNode } from './model.ts';

/** Persisted authoring model. Rendering, data lineage and pending gestures live outside this object. */
export const DOCUMENT_FORMAT = 'mindmap/3';
export type Cell = number | string | boolean | null;
export type Values = Record<string, Cell>;
export interface Field {
  id: string; name: string; type: 'text' | 'number' | 'date' | 'category' | 'boolean' | 'reference' | 'duration' | 'resource';
  unit?: string; min?: number; max?: number; step?: number; required?: boolean; readonly?: boolean;
  options?: string[]; ref?: string;
}
export interface DataRow { id: string; values: Values }
export interface Dataset { id: string; name: string; fields: Field[]; rows: DataRow[] }
export interface Relation {
  id: string; dataset: string; source: string; target: string; direction: Direction; label: string;
  semantic?: string; values?: Values;
}
/** A plotted point can summarize several source rows. Retain the complete
 * membership of each endpoint, independent of its label and screen location. */
export interface LineEdge {
  id:string; kind:'segment'|'comparison'; source:string[]; target:string[];
  label:string; direction:Direction;
}
export type CardLayout = Pick<GraphNode, 'x' | 'y' | 'shape' | 'classes' | 'size'>;
export type LineLayout = Pick<Edge, 'kind' | 'start' | 'end' | 'fixedStart' | 'fixedEnd'>;
export const NODE_GRAPH_NAME='节点关系图';
export const graphLayouts = {free:'自由布局',grid:'网格布局',network:'力导向布局',hierarchy:'按直属关系分层'} as const;
export type GraphLayoutMode=keyof typeof graphLayouts;
export interface NodeGraphLayout {
  mode?:GraphLayoutMode;
  cards: Record<string, CardLayout>; lines: Record<string, LineLayout>; zoom?: number; defaultDirection?: Direction;
}
export const viewKinds = ['nodeGraph','scatter','bubble','bar','stacked','balance','line','pie','histogram','heatmap','radar','box',
  'gantt','hierarchy','network','sankey','treemap','kanban'] as const;
export type ViewKind = typeof viewKinds[number];
export interface Encoding {
  label?:string; x?:string; y?:string; size?:string; color?:string; group?:string;
  value?:string; series?:string; start?:string; duration?:string; progress?:string;
  resource?:string; status?:string; source?:string; target?:string; parent?:string;
}
export interface ChartView {
  id:string; name:string; kind:ViewKind; dataset:string; encoding:Encoding;
  layout?:NodeGraphLayout; compare?:string;
  filter?: {field:string; equals:Cell}; exclude?:string[];
  aggregate?: 'sum'|'mean'|'count'|'min'|'max';
  bins?:number; overlay?:boolean; sizeReference?:number; semantic?:string; editable?:boolean;
  xScale?:'linear'|'log';
  bubbleLabels?:'outside'|'adaptive';
  timeUnit?:'day'|'week';
  positive?:string; negative?:string; editPolicy?:'direct'|'positive'|'negative'|'adjacent'|'proportional'|'readonly';
  schedule?:'manual'|'check'|'auto'; metrics?:string[];
  /** Legacy per-view settings. Rendering receives the dataset's resolved palette. */
  palette?:ChartPalette;
  theme?:string;
  colors?:Record<string,string>;
  /** Node graph only. Source row ID → theme color index (0..7), retained beneath fixed colors. */
  themeSlots?:Record<string,number>;
  /** Left and right edges as fractions of each bar's available horizontal slot. */
  barBounds?:Record<string,[number,number]>;
  lineKinds?:Record<string,LineLayout['kind']>;
  lineEdges?:LineEdge[];
}
export interface Calculation { dataset:string; field:string; left:string; right:string; op:'+'|'-'|'*'|'/'|'degree' }
export interface DocumentModel {
  format:typeof DOCUMENT_FORMAT; title:string; lang:string; classes:string[];
  resources:Graph['resources']; assetBase?:string;
  /** Local discovery hint. Only the machine's registry can select a file. */
  localOpen?:{port:number;id:string};
  datasets:Dataset[]; relations:Relation[]; views:ChartView[]; active:string;
  calculations?: Calculation[];
  /** Snapshots let a browser offer installed themes without filesystem access. */
  themes?:ThemePack[];
  /** Dataset id -> pinned theme key. Presentation is separate from source rows. */
  datasetThemes?:Record<string,string>;
  images?:Record<string,string>;
}
export interface RowChange { id:string; values:Values }
/** In-place text editing at a live rendered label. Coordinates stay owned by the chart. */
export interface InlineRequest {
  anchor:Element | (()=>Element|null);
  axisTitle?:string;
  row?:string; field?:string; relation?:string; property?:'label'|'weight';
  label?:string; value?:Cell; type?:'number'|'text'|'date';
  changes?:(value:Cell)=>RowChange[];
  tab?:(backwards:boolean)=>InlineRequest|undefined;
  ids?:string[];
}
export interface ChartProps {
  dataset:Dataset; rows:DataRow[]; relations:Relation[]; view:ChartView;
  selected:string[];
  batch?:boolean;
  selectedRelation?:string;
  lineStart?:{from:string;directed:boolean;targets:ReadonlySet<string>};
  onUndo?:()=>void;
  focused?:boolean;
  onConnect?:(from:string, to:string|undefined, directed:boolean)=>void;
  onRelation?:(id:string)=>void;
  onReconnect?:(id:string,end:'source'|'target',to:string)=>void;
  onSelect:(ids:string[], label?:string)=>void;
  onInline:(request:InlineRequest)=>void;
  onEdit:(changes:RowChange[], patch?:Partial<ChartView>)=>void;
  onError:(message:string)=>void;
}
