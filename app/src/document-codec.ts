import { parse, type DefaultTreeAdapterMap } from 'parse5';
import {embedded,validEmbedded} from './portable.ts';
import {checkTheme,themeKey,themeByKey,upgradeThemes} from './theme-pack.ts';
import { isChartPalette } from './chart-palettes.ts';
import { DOCUMENT_FORMAT, NODE_GRAPH_NAME, graphLayouts, viewKinds, type Calculation, type ChartView, type DocumentModel, type Field, type NodeGraphLayout, type LineLayout, type Relation } from './document.ts';
import { numeric, newRow } from './document-defaults.ts';
import { validNodeSize, type NodeSize } from './node-size.ts';
import { linePairKey, retainLineEdges } from './line-edges.ts';
import { DOCUMENT_RELEASES, LEGACY_CARD_SIZE_RELEASES, LEGACY_GRAPH_VIEW_RELEASES, LEGACY_PALETTE_RELEASES, FORMAT, LIMITS, RELEASE, blank, length, validDirection, validZoom, type Graph, type GraphNode } from './model.ts';

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const object = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
const safeKey = (k: string) => !Object.hasOwn(Object.prototype,k) && k !== 'prototype';
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && !/[\s\0]/u.test(v);
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const cell = (v: unknown) => v === null || typeof v === 'string' || typeof v === 'boolean' || number(v);
const optional = (v: unknown, test: (value: unknown) => boolean) => v === undefined || test(v);
const isText = (v: unknown) => typeof v === 'string';
const isBool = (v: unknown) => typeof v === 'boolean';

function indexById<T extends { id: string }>(items: T[], what: string) {
  check(Array.isArray(items), what + '必须为列表。');
  const index = new Map<string, T>();
  for (const item of items) {
    check(object(item) && id(item.id), what + '标识缺失或包含空白。');
    check(safeKey(item.id), what + '标识使用了保留名称：' + item.id);
    check(!index.has(item.id), what + '标识重复：' + item.id);
    index.set(item.id, item);
  }
  return index;
}

export function validateCell(v: unknown, field: Field, where: string, targets?: Map<string, unknown>) {
  if (v === undefined || v === null || (v === '' && field.type === 'text')) {
    check(!field.required, where + '为必填项。');
    return;
  }
  if (numeric(field)) {
    check(number(v), where + '必须为有限数值。');
    check((field.min === undefined || v >= field.min) && (field.max === undefined || v <= field.max), where + '超出数值范围。');
    if (field.step !== undefined) {
      const units = v / field.step;
      const tolerance = Math.min(1e-7, 8 * Number.EPSILON * Math.max(1, Math.abs(units)));
      check(Number.isFinite(units) && Math.abs(units - Math.round(units)) <= tolerance,
        where + ' 需要为 ' + field.step + ' 的整数倍。');
    }
  } else if (field.type === 'boolean') {
    check(typeof v === 'boolean', where + '必须为布尔值。');
  } else {
    check(typeof v === 'string', where + '必须为字符串。');
    if (field.type === 'reference') check(targets?.has(v), where + '引用的记录不存在。');
    if (field.type === 'date') {
      const t = Date.parse(v);
      check(/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v,
        where + '需要有效日期（YYYY-MM-DD）。');
    }
    if (field.options?.length) check(field.options.includes(v), where + '不在可选值中。');
  }
}

function validateLayout(layout: NodeGraphLayout, cardIds: Map<string, unknown>, edgeIds: Set<string>, nodeGraph: boolean) {
  check(object(layout) && object(layout.cards) && object(layout.lines), '节点关系图缺少卡片或连线配置。');
  check(layout.mode===undefined||typeof layout.mode==='string'&&Object.hasOwn(graphLayouts,layout.mode),'节点关系图排版方式无效。');
  check(layout.zoom === undefined || (number(layout.zoom) && validZoom(layout.zoom)), '布局缩放比例无效。');
  check(optional(layout.defaultDirection, validDirection), '新连线默认方向无效。');
  for (const [key, c] of Object.entries(layout.cards)) {
    check(cardIds.has(key) && object(c) && number(c.x) && number(c.y) && strings(c.classes) && c.classes.every(id) &&
      Object.keys(c).every(k => ['x','y','shape','classes','size'].includes(k)) &&
      ['round-rect', 'rect', 'diamond', 'parallelogram', 'circle'].includes(c.shape), '卡片位置、形状或引用无效：' + key);
    check(c.size === undefined || (nodeGraph && validNodeSize(c.size)), '节点尺寸或比例无效：' + key);
  }
  for (const [key, e] of Object.entries(layout.lines)) {
    check(edgeIds.has(key) && object(e) && Object.keys(e).every(k => ['kind','start','end','fixedStart','fixedEnd'].includes(k)) &&
      ['bezier', 'straight', 'orthogonal'].includes(e.kind), '线型或引用无效：' + key);
    for (const [point, fixed] of [[e.start, e.fixedStart], [e.end, e.fixedEnd]] as const) {
      check((fixed === undefined || (fixed === true && point !== undefined)) &&
        (point === undefined || (Array.isArray(point) && point.length === 2 && point.every(n => number(n) && n >= 0 && n <= 1))),
      '连线端点无效：' + key);
    }
  }
}

/** Geometry belongs to the current projection. Validate stable references here
 * so changing a field or a filter cannot invalidate the whole document. */
function validateLineEdges(view:ChartView,rows:ReadonlyMap<string,unknown>) {
  if(view.lineEdges===undefined)return;
  check(view.kind==='line',view.name+' 仅折线图支持比较线和线段说明。');
  const pairs=new Set<string>();
  for(const edge of indexById(view.lineEdges,view.name+' 折线连线').values()){
    check(strings(edge.source)&&strings(edge.target)&&edge.source.length&&edge.target.length,
      view.name+' 折线连线缺少来源。');
    const ends=[...edge.source,...edge.target];
    check(ends.every(id=>rows.has(id))&&new Set(ends).size===ends.length,view.name+' 折线连线来源缺失或重复。');
    check((edge.kind==='segment'&&edge.direction==='undirected'||edge.kind==='comparison'&&validDirection(edge.direction))&&
      isText(edge.label)&&length(edge.label)<=LIMITS.label,view.name+' 折线连线类型、方向或说明无效。');
    const pair=edge.kind+linePairKey(edge.source,edge.target);
    check(!pairs.has(pair),view.name+' 折线连线重复。');
    pairs.add(pair);
  }
}

/** Dependencies between calculations are separate from user relationships, which may contain cycles. */
export function orderFormulas(calculations: Calculation[]): Calculation[] {
  const pending = new Map(calculations.map(c => [c.field, c]));
  const result: Calculation[] = [];
  const visiting = new Set<string>();
  function visit(key: string) {
    const formula = pending.get(key);
    if (!formula) return;
    check(!visiting.has(key), '计算字段循环引用：' + key);
    visiting.add(key);
    if (formula.op !== 'degree') { visit(formula.left); visit(formula.right); }
    result.push(formula);
    visiting.delete(key);
    pending.delete(key);
  }
  for (const key of pending.keys()) visit(key);
  return result;
}

/** Strict checks before adopting or saving a v3 document. Never repair broken data into a new empty chart. */
export function validateDocument(doc: DocumentModel): void {
  check(object(doc) && doc.format === DOCUMENT_FORMAT && typeof doc.title === 'string' && typeof doc.lang === 'string' &&
    strings(doc.classes) && doc.classes.includes('map') && doc.classes.every(id), '文档格式、标题、语言或样式引用无效。');
  check(object(doc.resources) && strings(doc.resources.css) && strings(doc.resources.scripts), '缺少运行资源引用。');
  const local=doc.localOpen;
  if(local!==undefined)check(object(local)&&Object.keys(local).length===2&&Number.isInteger(local.port)&&
    local.port>=1024&&local.port<=65535&&typeof local.id==='string'&&/^[a-f0-9]{64}$/.test(local.id),'本机打开信息无效。');
  if(doc.themes!==undefined) {
    check(Array.isArray(doc.themes)&&new Set(doc.themes.map(t=>themeKey(checkTheme(t)))).size===doc.themes.length,'主题列表无效或重复。');
  }
  if(doc.images!==undefined)check(object(doc.images)&&Object.values(doc.images).every(v=>
    typeof v==='string' && /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+=*$/.test(v)),'内嵌图片无效。');
  if (doc.assetBase !== undefined) check(typeof doc.assetBase === 'string' && URL.canParse(doc.assetBase) &&
    ['file:', 'http:', 'https:'].includes(new URL(doc.assetBase).protocol), '文档资源基址无效。');
  const sets = indexById(doc.datasets, '数据集');
  if(doc.datasetThemes!==undefined)check(object(doc.datasetThemes)&&Object.entries(doc.datasetThemes).every(
    ([id,key])=>sets.has(id)&&typeof key==='string'&&!!themeByKey(doc,key)),'数据集主题缺失或引用无效。');
  const views = indexById(doc.views, '视图');
  check(views.has(doc.active), '需要至少一个视图及有效的当前视图标识。');
  const rows = new Map(doc.datasets.map(set => [set.id, indexById(set.rows, set.id + ' 记录')]));
  const fields = new Map(doc.datasets.map(set => [set.id, indexById(set.fields, set.id + ' 字段')]));
  const links = indexById(doc.relations, '关系');
  const linkIds = new Map(doc.datasets.map(set => [set.id, new Set<string>()]));

  check(doc.calculations === undefined || Array.isArray(doc.calculations), '计算规则必须是列表。');
  const computed = new Map<string, Map<string, Calculation>>();
  for (const c of doc.calculations ?? []) {
    check(object(c) && sets.has(c.dataset) && ['+', '-', '*', '/', 'degree'].includes(c.op), '计算规则或所属数据集无效。');
    const defs = fields.get(c.dataset)!;
    const degree = c.op === 'degree';
    if (degree) check(isText(c.left) && ['both','in','out'].includes(c.right), '关系计数规则无效。');
    for (const key of degree ? [c.field] : [c.field, c.left, c.right]) {
      check(defs.has(key) && numeric(defs.get(key)!), '公式字段必须为已声明的数值字段：' + key);
    }
    const deps = computed.get(c.dataset) ?? new Map<string, Calculation>();
    check(!deps.has(c.field), '计算结果字段重复：' + c.field);
    deps.set(c.field, c);
    computed.set(c.dataset, deps);
  }
  for (const deps of computed.values()) orderFormulas([...deps.values()]);

  for (const set of sets.values()) {
    check(typeof set.name === 'string', '数据集名称无效。');
    const defs = fields.get(set.id)!;
    for (const f of defs.values()) {
      check(typeof f.name === 'string' && ['text', 'number', 'date', 'category', 'boolean', 'duration', 'reference', 'resource'].includes(f.type)
        && optional(f.unit, isText) && optional(f.required, isBool) && optional(f.readonly, isBool) && optional(f.options, strings)
        && optional(f.min, number) && optional(f.max, number) && (f.max === undefined || f.min === undefined || f.min <= f.max),
      '字段定义无效：' + f.id);
      if (f.step !== undefined) check(numeric(f) && number(f.step) && f.step > 0, f.name + ' 步长应为正数。');
      if (f.type === 'reference') check(f.ref && sets.has(f.ref), '字段引用的数据集不存在：' + f.id);
    }
    for (const r of set.rows) {
      check(object(r.values) && Object.keys(r.values).every(k => defs.has(k)), r.id + ' 包含未声明的字段。');
      for (const f of defs.values()) {
        const v = Object.hasOwn(r.values, f.id) ? r.values[f.id] : undefined;
        if (computed.get(set.id)?.has(f.id)) {
          check(v === undefined, r.id + ' · ' + f.name + ' 是计算字段，不能保存结果值。');
          continue;
        }
        validateCell(v, f, r.id + ' · ' + f.name, f.ref ? rows.get(f.ref) : undefined);
      }
    }
  }
  for (const link of links.values()) {
    const ids = rows.get(link.dataset);
    check(ids && ids.has(link.source) && ids.has(link.target) && !ids.has(link.id), '关系端点不存在或标识与记录冲突：' + link.id);
    check(validDirection(link.direction) && typeof link.label === 'string' && length(link.label) <= LIMITS.label &&
      optional(link.semantic, isText) && (link.values === undefined ||
        (object(link.values) && Object.entries(link.values).every(([k,value]) => safeKey(k) && cell(value)))), '关系方向、说明或属性无效：' + link.id);
    linkIds.get(link.dataset)!.add(link.id);
  }
  for (const v of views.values()) {
    const defs = fields.get(v.dataset);
    check(defs && typeof v.name === 'string' && viewKinds.includes(v.kind) && object(v.encoding), '视图类型或数据来源无效：' + v.id);
    if (v.compare !== undefined) {
      const other=views.get(v.compare);
      check(v.kind!=='nodeGraph' && other && other!==v && other.dataset===v.dataset && other.kind!=='nodeGraph',
        v.name+' 需要同一数据集中的另一个图表作为对照。');
    }
    check(Object.keys(v.encoding).every(safeKey), '字段映射使用了保留名称。');
    check(Object.values(v.encoding).every(k => k === undefined || defs.has(k)) &&
      (v.metrics === undefined || (strings(v.metrics) && v.metrics.every(k => defs.has(k)))), v.name + ' 引用不存在的字段。');
    if (v.filter !== undefined) check(v.kind !== 'nodeGraph' && object(v.filter) && defs.has(v.filter.field) && cell(v.filter.equals), v.name + ' 筛选条件无效。');
    if (v.exclude !== undefined) check(strings(v.exclude) && v.exclude.every(key => rows.get(v.dataset)!.has(key)),
      v.name + ' 隐藏的记录无效。');
    if(v.colors!==undefined)check(object(v.colors)&&!Array.isArray(v.colors)&&Object.entries(v.colors).every(([id,c])=>
      rows.get(v.dataset)!.has(id)&&typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)),v.name+' 对象颜色无效。');
    if(v.themeSlots!==undefined)check(v.kind==='nodeGraph'&&object(v.themeSlots)&&
      (Object.getPrototypeOf(v.themeSlots)===Object.prototype||Object.getPrototypeOf(v.themeSlots)===null)&&
      Object.entries(v.themeSlots).every(([id,slot])=>rows.get(v.dataset)!.has(id)&&Number.isInteger(slot)&&slot>=0&&slot<8),
      v.name+' 节点主题色分组无效，仅节点关系图支持按记录指定 0 到 7 的整数。');
    if(v.barBounds!==undefined)check(['bar','balance','stacked'].includes(v.kind)&&object(v.barBounds)&&
      Object.entries(v.barBounds).every(([id,b])=>rows.get(v.dataset)!.has(id)&&Array.isArray(b)&&b.length===2&&
        number(b[0])&&number(b[1])&&0<=b[0]&&b[0]<b[1]&&b[1]<=1),v.name+' 柱形左右边界无效。');
    if(v.lineKinds!==undefined)check(object(v.lineKinds)&&!Array.isArray(v.lineKinds)&&Object.entries(v.lineKinds).every(([id,k])=>
      linkIds.get(v.dataset)!.has(id)&&['straight','orthogonal','bezier'].includes(k)),v.name+' 连线样式无效。');
    validateLineEdges(v,rows.get(v.dataset)!);
    check((v.aggregate === undefined || ['sum','mean','count','min','max'].includes(v.aggregate)) &&
      (v.editPolicy === undefined || ['direct','positive','negative','adjacent','proportional','readonly'].includes(v.editPolicy)) &&
      (v.schedule === undefined || ['manual','check','auto'].includes(v.schedule)) &&
      (v.timeUnit === undefined || v.kind==='gantt' && ['day','week'].includes(v.timeUnit)) &&
      (v.xScale === undefined || ['scatter','bubble'].includes(v.kind) && ['linear','log'].includes(v.xScale)) &&
      (v.bubbleLabels === undefined || v.kind==='bubble' && ['outside','adaptive'].includes(v.bubbleLabels)) &&
      (v.palette === undefined || isChartPalette(v.palette)) &&
      (v.theme === undefined || typeof v.theme==='string' && doc.themes?.find(t=>themeKey(t)===v.theme)?.base===v.palette && !!v.palette) &&
      (v.bins === undefined || Number.isInteger(v.bins) && v.bins > 0 && v.bins <= 512) &&
      (v.sizeReference === undefined || v.kind==='bubble' && number(v.sizeReference) && v.sizeReference>0) &&
      optional(v.editable, isBool) && optional(v.overlay, isBool) && optional(v.semantic, isText) &&
      optional(v.positive, isText) && optional(v.negative, isText), v.name + ' 视图配置无效。');
    check(!Object.hasOwn(v, 'nodeSizes'), '请在节点关系图 layout.cards 中指定节点尺寸。');
    if (v.layout !== undefined) validateLayout(v.layout, rows.get(v.dataset)!, linkIds.get(v.dataset)!, v.kind === 'nodeGraph');
    if (v.kind === 'nodeGraph') {
      for (const key of ['title','card','notes'] as const) {
        check(defs.get(key)?.type === 'text', v.name + ' 缺少卡片文本字段 ' + key);
        for (const r of rows.get(v.dataset)!.values()) {
          const value = r.values[key] ?? '';
          check(typeof value === 'string' && length(value) <= LIMITS[key] && (key !== 'title' || !blank(value)),
            r.id + ' 卡片文本无效：' + key);
        }
      }
    }
  }
}

type Tree = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
const children = (node: Tree): Tree[] => 'childNodes' in node ? node.childNodes : [];
const elements = (node: Tree) => children(node).filter((n): n is Element => 'tagName' in n);
const rawText = (node: Element) => children(node).map(n => 'value' in n ? n.value : '').join('');
const attr = (el: Element, name: string) => el.attrs.find(a => a.name === name)?.value;
const esc = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const payloadId = 'mindmap-data';

export function isDocumentSource(source: string): boolean {
  // Check actual tags. Words inside notes or a card title are not format identifiers.
  if (!source.includes(DOCUMENT_FORMAT) && !source.includes(payloadId) && !source.includes('&#')) return false;
  const root = elements(parse(source.replace(/data:text\/(?:javascript|css);base64,[a-zA-Z0-9+/=]+#/g,'data:#')))[0];
  const head = elements(root).find(el => el.tagName === 'head');
  return !!head && elements(head).some(el => el.tagName === 'meta' && attr(el, 'name') === 'format' && attr(el, 'content') === DOCUMENT_FORMAT);
}

function runtime(resources: Graph['resources']) {
  const current=DOCUMENT_RELEASES.find(release=>resources.scripts[0]?.endsWith('runtime/'+release+'/app.js'))??RELEASE;
  for (const [urls, ext] of [[resources.css, 'css'], [resources.scripts, 'js']] as const) {
    const url = urls[0];
    if(embedded(resources)) {
      check(urls.length===1 && validEmbedded(url,current,ext),'独立 HTML 的编辑器或样式无效。');
      continue;
    }
    const suffix = 'runtime/' + current + '/app.' + ext;
    const base = 'file:///workspace/';
    check(urls.length === 1 && (url === suffix || url.endsWith('/' + suffix)) &&
      URL.canParse(url, base) && ['file:', 'http:', 'https:'].includes(new URL(url, base).protocol) && !/[\u0000-\u001f]/u.test(url),
    '文档与运行资源版本不匹配，需引用 ' + suffix);
  }
  return current;
}

// Older v3 editors check each card's keys strictly but preserve extra view properties.
// Keep their on-disk cards readable without changing the layout used by the editor or CLI.
function legacyView(view: ChartView, release: string) {
  if (view.kind !== 'nodeGraph') return view;
  const stored = LEGACY_GRAPH_VIEW_RELEASES.includes(release) ? { ...view, kind: 'free' } : view;
  if (!view.layout || !Object.values(view.layout.cards).some(card => card.size)) return stored;
  const nodeSizes: Record<string, NodeSize> = {};
  const cards = Object.fromEntries(Object.entries(view.layout.cards).map(([id, {size, ...card}]) => {
    if (size) nodeSizes[id] = size;
    return [id, card];
  }));
  return { ...stored, layout: { ...view.layout, cards }, nodeSizes };
}

function restoreLegacySizes(view: ChartView & {nodeSizes?: Record<string, NodeSize>}) {
  const cards = view.layout?.cards;
  check(view.kind === 'nodeGraph' && cards && object(cards) && view.nodeSizes && object(view.nodeSizes),
    '旧版节点尺寸需要节点关系图和卡片配置。');
  for (const [id, size] of Object.entries(view.nodeSizes)) {
    check(Object.hasOwn(cards, id) && object(cards[id]) && !Object.hasOwn(cards[id], 'size'),
      '节点尺寸引用无效或重复：' + id);
    cards[id].size = size;
  }
  delete view.nodeSizes;
}

export function serializeDocument(doc: DocumentModel): string {
  validateDocument(doc);
  const {format, lang, title, classes, resources, ...payload} = doc;
  // A bound older editor still verifies the exact bytes it writes against its own schema.
  const release = runtime(resources);
  const content=LEGACY_CARD_SIZE_RELEASES.includes(release)
    ?{...payload,views:doc.views.map(v=>legacyView(v,release))}
    :payload;
  check(!/[\0\r]/u.test(title + lang), '标题或语言包含无效字符。');
  // <script type=application/json> is raw text. Never allow a literal closing tag in data.
  return documentEnvelope({format,lang,title,classes,resources},JSON.stringify(content, null, 2));
}

/** Shared canonical envelope. A DOM snapshot must still go through the same
 * strict parser as an on-disk document, including duplicate JSON key checks. */
export function documentEnvelope({format,lang,title,classes,resources}:
  Pick<DocumentModel,'format'|'lang'|'title'|'classes'|'resources'>,payload:string):string {
  const json = payload.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
  return [
    '<!doctype html>',
    '<html lang="' + esc(lang) + '">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="format" content="' + format + '">',
    '  <title>' + esc(title) + '</title>',
    '  <link rel="stylesheet" href="' + esc(resources.css[0]) + '">',
    '  <script defer src="' + esc(resources.scripts[0]) + '"></script>',
    '</head>',
    '<body>',
    '  <section class="' + esc(classes.join(' ')) + '">',
    '    <script type="application/json" id="' + payloadId + '">',
    json,
    '    </script>',
    '  </section>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// JSON.parse keeps only the last duplicate key. Detect duplicates before such a document can be edited and saved.
function readPayload(source: string) {
  const data = JSON.parse(source);
  check(object(data), '数据块需要一个 JSON 对象。');
  const stack: Set<string>[] = [];
  for (const m of source.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    const token = m[0];
    if (token === '{') stack.push(new Set());
    else if (token === '}') stack.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      const current = stack.at(-1)!;
      check(safeKey(key), 'JSON 字段使用了保留名称：' + key);
      check(!current.has(key), 'JSON 字段重复：' + key);
      current.add(key);
    }
  }
  for (const name of ['format','title','lang','classes','resources']) check(!Object.hasOwn(data,name), '数据块不得重复声明 ' + name);
  return data;
}

export function parseDocument(source: string, options:{upgrade?:boolean}={}): DocumentModel {
  // Avoid millions of tokenizer operations on each standalone open. Replace
  // only canonical quoted base64 attributes and restore them before validation.
  const refs=new Map<string,string>();
  const compact=source.includes('data:text/javascript;base64,')?source.replace(
    /(?:src|href)="(data:text\/(?:javascript|css);base64,[a-zA-Z0-9+/=]+#\/runtime\/[a-zA-Z0-9.-]+\/app\.(?:css|js))"/g,
    (attribute:string,uri:string)=>{
      const marker='mindmap-embedded-'+refs.size;
      if(refs.size>=2||source.includes(marker))return attribute;
      refs.set(marker,uri);
      return attribute.replace(uri,marker);
    }):source;
  const restore=(url='')=>refs.get(url)??url;
  const doc = parse(compact, { sourceCodeLocationInfo: true, onParseError: e => { throw new Error('HTML 行 ' + e.startLine + ' · ' + e.code); } });
  const only = (node: Tree, tag: string) => {
    const list = elements(node).filter(el => el.tagName === tag);
    check(list.length === 1, '文档需要唯一的 ' + tag + ' 元素。');
    return list[0];
  };
  const root = only(doc,'html'), head = only(root,'head'), body = only(root,'body'), section = only(body,'section');
  const meta = elements(head).filter(el => el.tagName === 'meta' && attr(el,'name') === 'format');
  check(meta.length === 1 && attr(meta[0], 'content') === DOCUMENT_FORMAT, '需要唯一的 mindmap/3 格式标识。');
  const title = only(head,'title'), style = only(head,'link'), app = only(head,'script'), script = only(section,'script');
  const allowed = (el: Element, names: string[]) => check(el.attrs.every(a => names.includes(a.name)),
    el.tagName + ' 包含不支持的属性。');
  allowed(root,['lang']); allowed(head,[]); allowed(body,[]); allowed(section,['class']);
  allowed(title,[]); allowed(style,['rel','href']); allowed(app,['defer','src']); allowed(script,['id','type']);
  for (const el of elements(head).filter(n => n.tagName === 'meta')) allowed(el, el === meta[0] ? ['name','content'] : ['charset']);
  for (const el of [head,body,section]) check(!rawText(el).trim(), el.tagName + ' 存在额外的文本。');
  check(elements(head).every(el => [title, style, app, meta[0]].includes(el) ||
    (el.tagName === 'meta' && attr(el,'charset')?.toLowerCase() === 'utf-8')) &&
    elements(body).length === 1 && elements(section).length === 1 && attr(script,'type') === 'application/json' &&
    attr(script,'id') === payloadId && !script.attrs.some(a => a.name === 'src') && script.sourceCodeLocation?.endTag &&
    attr(style,'rel') === 'stylesheet' && attr(app,'defer') !== undefined && !rawText(app).trim(),
  '文档结构无效或混入了其他格式的内容。');
  const payload=readPayload(rawText(script));
  const resources = {css: [restore(attr(style,'href'))], scripts: [restore(attr(app,'src'))]};
  const release = runtime(resources);
  // IDs (including the original "free" tab ID) are opaque. Convert just the
  // former type, and only translate generated labels in a new-runtime copy.
  const previous=new Set<ChartView>();
  if(Array.isArray(payload.views))for(const v of payload.views){
    if(v?.kind==='free'){
      v.kind='nodeGraph';
      previous.add(v);
    }
    if (v?.nodeSizes !== undefined && LEGACY_CARD_SIZE_RELEASES.includes(release)) restoreLegacySizes(v);
  }
  const result: DocumentModel = {
    ...payload, format: DOCUMENT_FORMAT, title: rawText(title), lang: attr(root,'lang'),
    classes: (attr(section,'class') ?? '').split(/\s+/).filter(Boolean),
    resources,
  };
  validateDocument(result);
  // Older node menus stored the blue default as "ocean". Only translate it in
  // upgraded copies. Bound originals must still round-trip byte for byte.
  if(options.upgrade&&LEGACY_PALETTE_RELEASES.includes(release)){
    for(const v of result.views)if(v.kind==='nodeGraph'&&v.palette==='ocean')v.palette='sky';
  }
  if(options.upgrade)upgradeThemes(result);
  if(options.upgrade||!LEGACY_GRAPH_VIEW_RELEASES.includes(release)){
    const datasets=new Map(result.datasets.map(d=>[d.id,d]));
    for(const v of previous){
      v.name=v.name.replace(/^(自由布局|自由关系图)(?=( 副本)*$)/,NODE_GRAPH_NAME);
      const dataset=datasets.get(v.dataset)!;
      dataset.name=dataset.name.replace(/^自由关系图(?=( [0-9]+)?$)/,NODE_GRAPH_NAME);
      if(v.layout)v.layout.mode??='free';
    }
  }
  return result;
}

/** The node graph editor works on a detached projection with its own positions and line styles. */
export function fromGraph(graph: Graph): DocumentModel {
  const dataset = 'cards';
  const fields: Field[] = [
    {id:'title', name:'标题', type:'text', required:true},
    {id:'card', name:'正文', type:'text'},
    {id:'notes', name:'笔记', type:'text'},
  ];
  const rows = graph.nodes.map(({id,title,card,notes}) => ({id, values:{title,card,notes}}));
  const cards = Object.fromEntries(graph.nodes.map(({id,shape,classes,x,y,size}) =>
    [id,{shape,classes,x,y,...(size !== undefined && {size})}]));
  const lines = Object.fromEntries(graph.nodes.flatMap(n => n.edges.map(({id,label,target,direction,...line}) => [id,line])));
  const relations = graph.nodes.flatMap(node => node.edges.map(({id,label,target,direction}): Relation => {
    check(graph.format ? validDirection(direction) : direction === undefined, '连线方向与原图格式不符。');
    return {id, dataset, source:node.id, target, direction:direction ?? 'directed', label};
  }));
  const layout: NodeGraphLayout = {cards,lines,mode:'free'};
  if (graph.defaultDirection !== undefined) layout.defaultDirection = graph.defaultDirection;
  if (graph.zoom !== undefined) layout.zoom = graph.zoom;
  const doc: DocumentModel = {
    format:DOCUMENT_FORMAT, title:graph.title, lang:graph.lang, classes:graph.classes, resources:graph.resources,
    datasets:[{id:dataset, name:'卡片', fields, rows}], relations, active:'free',
    views:[{id:'free', name:NODE_GRAPH_NAME, kind:'nodeGraph', dataset, encoding:{label:'title'}, layout}],
  };
  if (graph.assetBase !== undefined) doc.assetBase = graph.assetBase;
  return structuredClone(doc);
}

function nodeGraphView(doc: DocumentModel, viewId: string) {
  const view = doc.views.find(v => v.id === viewId);
  check(view?.kind === 'nodeGraph', '此视图无法转换为节点关系图。');
  const set = doc.datasets.find(d => d.id === view.dataset);
  check(set, '找不到节点关系图的数据集。');
  return {view, set};
}

export function toGraph(doc: DocumentModel, viewId = doc.active, legacy = false): Graph {
  const {view, set} = nodeGraphView(doc, viewId);
  const {cards,lines,zoom,defaultDirection} = view.layout ?? {cards:{},lines:{}};
  check(!legacy || !defaultDirection, '旧版格式无法保存默认连线方向。');
  const hidden=new Set(view.exclude);
  const nodes: GraphNode[] = set.rows.filter(row=>!hidden.has(row.id)).map(({id,values}, i) => {
    const card = Object.hasOwn(cards,id) ? cards[id] :
      {shape:'round-rect' as const,classes:['basic'],x:(i % 4)*300,y:Math.floor(i/4)*220};
    return {...card,id,title:String(values.title),card:String(values.card ?? ''),notes:String(values.notes ?? ''),edges:[]};
  });
  const graph: Graph = { title:doc.title, lang:doc.lang, classes:doc.classes, resources:doc.resources, nodes };
  if (!legacy) graph.format = FORMAT;
  if (defaultDirection !== undefined) graph.defaultDirection = defaultDirection;
  if (zoom !== undefined) graph.zoom = zoom;
  if (doc.assetBase !== undefined) graph.assetBase = doc.assetBase;
  const byId = new Map(nodes.map(n => [n.id,n]));
  for (const {id,source,target,direction,dataset,label} of doc.relations) {
    if (dataset !== set.id || hidden.has(source) || hidden.has(target)) continue;
    const node = byId.get(source);
    check(node && byId.has(target), '找不到关系端点：' + id);
    check(!legacy || direction === 'directed', '旧版格式无法保存无向边。');
    const line = Object.hasOwn(lines,id) ? lines[id] : {kind:'bezier' as const};
    node.edges.push({...line, id, target, label, ...(!legacy ? {direction} : {})});
  }
  return {...structuredClone({...graph,resources:undefined}),
    resources:{scripts:[...graph.resources.scripts],css:[...graph.resources.css]}};
}

/** Manual port constraints belong to endpoints. Swap them on reversal, clear only a replaced endpoint on reconnection. */
export function adjustLineAnchors(line: LineLayout, before: Relation, after: Relation) {
  if (before.source === after.source && before.target === after.target) return;
  if (before.source === after.target && before.target === after.source) {
    [line.start,line.end] = [line.end,line.start];
    [line.fixedStart,line.fixedEnd] = [line.fixedEnd,line.fixedStart];
  } else {
    if (before.source !== after.source) { delete line.start; delete line.fixedStart; }
    if (before.target !== after.target) { delete line.end; delete line.fixedEnd; }
  }
}

/** A new copy may already have its own placement and size from the live editor. */
export function copyRowStyle(view:ChartView,original:string,copy:string) {
  const cards=view.kind==='nodeGraph' ? view.layout?.cards : undefined;
  if(cards?.[original]?.size && !Object.hasOwn(cards,copy))cards[copy]=structuredClone(cards[original]);
  if(view.colors?.[original])view.colors[copy]=view.colors[original];
  if(view.themeSlots && Object.hasOwn(view.themeSlots,original))view.themeSlots[copy]=view.themeSlots[original];
  if(view.barBounds?.[original])view.barBounds[copy]=[...view.barBounds[original]];
}

/** Retained for scripts that use the previous API name. */
export {syncNodeGraph as syncFreeGraph};

/** Merge a node graph edit without replacing other fields, relationships or views. */
export function syncNodeGraph(doc: DocumentModel, targetView: ChartView|string, graph: Graph, copies?: Map<string,string>): void {
  const {view,set} = nodeGraphView(doc, typeof targetView === 'string' ? targetView : targetView.id);
  const update = fromGraph(graph);
  const previous = new Map(set.rows.map(r => [r.id,r.values]));
  const oldRelations = new Map(doc.relations.filter(r => r.dataset === set.id).map(r => [r.id,r]));
  const rows = update.datasets[0].rows.map(({id, values}) => {
    const before = previous.get(id) ?? previous.get(copies?.get(id) ?? '');
    if (!before) return { id, values:newRow(doc,set,values).values };
    const merged = {...before};
    // Empty projected text is also used for missing optional cells. A layout edit must not turn null into "".
    for (const [key,value] of Object.entries(values)) if (value !== '' || before[key] != null) merged[key] = value;
    for (const f of set.fields) if (f.readonly && before[f.id] !== merged[f.id]) throw Error(f.name + ' 为只读字段。');
    return {id,values:merged};
  });
  const links = update.relations.map(r => {
    const before = oldRelations.get(r.id) ?? oldRelations.get(copies?.get(r.id) ?? '');
    return { ...(before && structuredClone(before)), ...r, dataset:set.id };
  });
  const layout={...update.views[0].layout!,mode:view.layout?.mode??'free'};
  // The canvas never sees hidden records. Preserve them and their incident
  // links when merging edits, unless the other endpoint really was deleted.
  const hidden=new Set(view.exclude);
  if(hidden.size){
    const edited=new Map(rows.map(r=>[r.id,r]));
    set.rows=set.rows.flatMap(r=>hidden.has(r.id)?[r]:edited.has(r.id)?[edited.get(r.id)!]:[]);
    set.rows.push(...rows.filter(r=>!previous.has(r.id)));
    for(const id of hidden)if(view.layout?.cards[id])layout.cards[id]=view.layout.cards[id];
  } else set.rows=rows;
  const ids = new Set(set.rows.map(r => r.id));
  if(hidden.size)for(const rel of oldRelations.values()){
    if((hidden.has(rel.source)||hidden.has(rel.target))&&ids.has(rel.source)&&ids.has(rel.target)){
      links.push(rel);
      if(view.layout?.lines[rel.id])layout.lines[rel.id]=view.layout.lines[rel.id];
    }
  }
  view.layout=layout;
  const byId = new Map(links.map(r => [r.id,r]));
  // Keep unaffected links and other datasets in their original order. A reparented edge follows its new owner's links.
  const sameOwner = (r: Relation) => oldRelations.get(r.id)?.source === r.source;
  doc.relations = doc.relations.flatMap(r => {
    if (r.dataset !== set.id) return [r];
    const next = byId.get(r.id);
    return next && sameOwner(next) ? [next] : [];
  });
  doc.relations.push(...links.filter(r => !sameOwner(r)));
  for (const v of doc.views) {
    if (v.dataset !== set.id) continue;
    if(copies&&(v.colors||v.themeSlots||v.barBounds||v.layout))for(const [copy,original] of copies){
      if(ids.has(copy)&&!previous.has(copy))copyRowStyle(v,original,copy);
    }
    if(v.colors)for(const key of Object.keys(v.colors))if(!ids.has(key))delete v.colors[key];
    if(v.themeSlots){
      const keys=Object.keys(v.themeSlots);
      for(const key of keys)if(!ids.has(key))delete v.themeSlots[key];
      if(keys.length&&!Object.keys(v.themeSlots).length)delete v.themeSlots;
    }
    if(v.barBounds){
      for(const key of Object.keys(v.barBounds))if(!ids.has(key))delete v.barBounds[key];
      if(!Object.keys(v.barBounds).length)delete v.barBounds;
    }
    if(v.lineKinds)for(const key of Object.keys(v.lineKinds))if(!byId.has(key))delete v.lineKinds[key];
    retainLineEdges(v,id=>ids.has(id));
    if(v===view)continue;
    if (v.exclude) v.exclude = v.exclude.filter(key => ids.has(key));
    if (!v.layout) continue;
    for (const key of Object.keys(v.layout.cards)) if (!ids.has(key)) delete v.layout.cards[key];
    for (const [key, line] of Object.entries(v.layout.lines)) {
      const before = oldRelations.get(key), after = byId.get(key);
      if (!before || !after) { delete v.layout.lines[key]; continue; }
      adjustLineAnchors(line, before, after);
    }
  }
}
