import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Preview, ExpandIcon } from './node-preview.tsx';
import { PetFrame } from './pet-shapes.tsx';
import { PetRoom } from './pet-room.tsx';
import { supportsEditor, parseGraph, serializeGraph, finishNode, LIMITS, MAX_ZOOM, RELEASE, length, normalize, truncate, type Direction, type Edge, type Graph, type GraphNode, type Field, type Shape } from './model.ts';
import { FileSession, FileReadError, readSnapshot, sameSnapshot, type FileHandle, type SessionHandle, type Snapshot } from './file-session.ts';
import { prepareHandle, recall } from './handles.ts';
import { BindingError, preboundFile } from './prebound-file.ts';
import { bindingReason, recoverBinding, sameEntry, type BindingIssue } from './binding-recovery.ts';
import { resumeFile } from './resume-file.ts';
import { saveTemporaryGraph } from './first-save.ts';
import { openHTML, downloadHTML, prepareCopy } from './browser-files.ts';
import { OriginalAccess } from './original-access.tsx';
import { openRegisteredFile } from './local-open.ts';
import { browserEntry } from './browser-entry.ts';
import { bindCanvasPan, type View } from './canvas-pan.ts';
import { bindNodeMarquee, isSelectionToggle, toggleSelection } from './node-marquee.ts';
import { bindNodeDrag, type ScreenPoint } from './node-drag.ts';
import { fitNodeRatio, fixedSize, type NodeFrame } from './node-size.ts';
import { useNodeResize } from './node-resize.tsx';
import { freeGroupDelta, nearestFreePosition, positionAtCenter, screenToGraph, type Bounds, type Position, type Size } from './node-position.ts';
import { HoldProgress, type HoldProgressState } from './hold-progress.tsx';
import { AutoTextarea } from './auto-textarea.tsx';
import { Toolbar, NodeOutline, ShapeIcon, type DirectionOptions } from './toolbar.tsx';
import { ContextMenu, contextTarget, type ContextAction, type ContextTarget } from './context-menu.tsx';
import { changeNodeShape, copyContent, copyNodes, deleteNodes, deleteObject, objectExists, objectShortcut, restoreDeletedNodes, type DeletedNodes, type ObjectTarget } from './object-commands.ts';
import { styleObjects } from './visual-actions.ts';
import { chooseNodeShape, createNode, NODE_SHAPES, nodeSidePort } from './node-tools.ts';
import { changeDirection, undoDirection, type DirectionChange, type DirectionChoice, changeEdgeKind, connectEndpoint, reconnectEdge, undoReconnect, type EdgeEnd, type Reconnection, ARROW_SIZE, edgePath, findEdge, fixedOutlinePort, nearestNodePort, type Endpoint, type ConnectionDraft } from './edge-tools.ts';
import { AutomaticPorts, graphWithAutomaticPorts, connectionGeometry, type PortSnapshot } from './automatic-ports.ts';
import { shapeLayoutStyle } from './shape-layout.ts';
import { EdgeCrossings, edgeColor, natureEdgeColor, nightEdgeColor, petEdgeColor } from './edge-crossings.ts';
import { browserResources, embedded, embedImages, imageSources, base64, imageType } from './portable.ts';
import { themeStyle,selectedTheme,retainUsedThemes } from './theme-pack.ts';
import { nodeThemeSlots, projectedStyles } from './node-theme.ts';
import { isFlatPalette, isNature } from './chart-palettes.ts';
import { bezierLayout } from './bezier-routing.ts';
import { changeEdgeLabel, EdgeLabelLayout } from './edge-label.ts';
import { EdgeEndpoints, type EndpointPreview } from './edge-endpoints.tsx';
import { emptyQuery, nextResult, searchGraph, type SearchQuery } from './graph-search.ts';
import { SearchBar } from './search-bar.tsx';
import { EdgeView } from './edge-view.tsx';
import { isDocumentSource, parseDocument, serializeDocument, fromGraph, syncNodeGraph, toGraph } from './document-codec.ts';
import { DocumentHistory, activeView, transact, type Mutation } from './document-engine.ts';
import { Workspace } from './workspace.tsx';
import { DraftStatus } from './draft-status.tsx';
import { DraftJournal, browserDrafts, unpack, type DraftState } from './draft-journal.ts';
import { content, draftSource, mergeDraft, projectDraft } from './draft-content.ts';
import { floatingCardPosition, layoutNodeSizes, readerLimits, fitMeasuredNodes, measureNodeSizes, mergeRelocations, resolveMeasuredLayout, restoreRelocations, sameSizes, type Relocation } from './card-geometry.ts';
import './style.css';
import 'katex/dist/katex.min.css';

declare global {
  interface Window {
    showSaveFilePicker?: (options: unknown) => Promise<FileHandle>;
    showOpenFilePicker?: (options: unknown) => Promise<FileHandle[]>;
    FileSystemObserver?: new (callback: (records: { type: string }[]) => void) => {
      observe(handle: FileHandle): Promise<void>; disconnect(): void;
    };
  }
}
const initialBase = location.href.split('#')[0];
const script = document.currentScript as HTMLScriptElement | null;
const bootSource = browserEntry(document,script);
const runtimeScript = script?.dataset.mindmapRuntime ?? script?.src ?? '';
// A hosted standalone document always starts at its published snapshot. A
// picker may grant a local file for this tab, never a capability on next visit.
const hostedStandalone = /^https?:$/.test(location.protocol) && runtimeScript.startsWith('data:');
const prepareLocal = hostedStandalone
  ? async (_handle:FileHandle)=>({commit(){},async discard(){}})
  : prepareHandle;
const host = document.createElement('main');
host.id = 'mindmap-editor';
document.body.append(host);
document.querySelectorAll('section.map').forEach(el => el.setAttribute('hidden', ''));
const log = (event: string, details: object = {}) => console.info('[mindmap]', JSON.stringify({ event, at: new Date().toISOString(), release: RELEASE, ...details }));
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const errorDetails = (error: unknown) => error instanceof FileReadError
  ? { message: error.message, originalName: error.originalName, phase: error.phase, permission: error.permission, cause: errorText(error.cause) }
  : { message: errorText(error) };

function readingViewport() {
  const width = host.clientWidth, height = host.clientHeight;
  const warning = host.querySelector('.viewport-tools')?.getBoundingClientRect();
  const topClearance = warning ? Math.min(height / 2, warning.bottom + 12) : 0;
  const toolbar = host.querySelector('.toolbar')?.getBoundingClientRect();
  const leftClearance = toolbar ? toolbar.right + 12 : 16;
  return { width, height, topClearance, leftClearance };
}

type Draft = Pick<GraphNode, Field>;
type MenuRequest = { target: ContextTarget; graph: Graph; x: number; y: number; creationCenter: Position; serial: number };
type DeletedUI = { draft?: Draft; expanded: boolean; footprint?: Size; offset?: Position };
type CreationPlacement = { center: Position } | { leftMiddle: Position; sourceId: string };
const NEW_NODE_GAP_RATIO = 0.05;
// Geometry previews change on every pointer move. Reuse unchanged Markdown.
const NodePreview = React.memo(Preview);
type Undo = ({ kind: 'text'; id: string; field: Field; previous: string } | { kind: 'view'; previous: View }
  | { kind: 'navigate'; previous: View; query: SearchQuery | null; previousHit: string | null; float?: { id: string; offset: Position } }
  | { kind: 'move'; id: string; previous: Position } | { kind: 'float'; id: string; previous: Position }
  | { kind: 'size'; id: string; previous: NodeFrame }
  | { kind: 'shape'; id: string; previous: Shape } | { kind: 'create'; id: string; previousView?: View }
  | { kind: 'delete'; removed: DeletedNodes; ui: Map<string, DeletedUI>; members: string[] }
  | { kind: 'copy'; copies: Set<string>; previousSelection?: Set<string> }
  | { kind: 'group-move'; changes: Relocation[] }
  | { kind: 'selection'; previous: Set<string> }
  | { kind: 'direction'; id: string; change: DirectionChange }
  | { kind: 'default-direction'; previous?: Direction }
  | { kind: 'reconnect'; id: string; change: Reconnection }
  | { kind: 'edge-create'; id: string } | { kind: 'edge-kind'; id: string; previous: Edge['kind'] }
  | { kind: 'edge-label'; id: string; previous: string }
  | { kind: 'expand'; id: string; previous: boolean; footprint: Size; offset: Position }) & { relocations?: Relocation[]; ports?: PortSnapshot };
function App({ liveHandle, sessionBase, reload, justSaved }: { liveHandle: SessionHandle | null; sessionBase: string | null; justSaved:boolean; reload: (handle: SessionHandle, base: string | null, saved:boolean) => void }) {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const menuRef = React.useRef<MenuRequest | null>(null), menuSerial = React.useRef(0);
  const closeMenu = () => { menuRef.current = null; setMenu(null); };
  const suspendedDrafts = React.useRef(new Map<string, Draft>());
  const editingPreview = React.useRef<Draft | null>(null);
  const composing = React.useRef(false);
  const [query, setQuery] = useState<SearchQuery | null>(null);
  const [located, setLocated] = useState<string | null>(null);
  const searchInput = React.useRef<HTMLInputElement>(null);
  const searchButton = React.useRef<HTMLButtonElement>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [grantSave, setGrantSave] = useState(false);
  useEffect(() => {
    if (!downloadNotice) return;
    const timer = setTimeout(() => setDownloadNotice(''), 5500);
    return () => clearTimeout(timer);
  }, [downloadNotice]);
  const [focus, setFocus] = useState<string | null>(null);
  const [selection, setSelection] = useState(new Set<string>());
  const selectionRef = React.useRef(selection);
  const [marquee, setMarquee] = useState<Bounds | null>(null);
  const marqueeRef = React.useRef<ReturnType<typeof bindNodeMarquee> | null>(null);
  const groupDrag = React.useRef<{ origin: Position; members: Map<string, Bounds>; ports: PortSnapshot } | null>(null);
  const updateSelection = (next: Set<string>, record = false) => {
    const previous = selectionRef.current;
    if (previous.size === next.size && [...next].every(id => previous.has(id))) return;
    if (record) state.current.history.push({ kind: 'selection', previous });
    selectionRef.current = next; setSelection(next);
  };
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [endpointPreview, setEndpointPreview] = useState<EndpointPreview | null>(null);
  const selectedEdgeRef = React.useRef<string | null>(null);
  const edgeDraft = React.useRef<{ id: string; value: string; composing: boolean } | null>(null);
  const [labelLayer, setLabelLayer] = useState<SVGGElement | null>(null);
  const labelLayout = React.useRef(new EdgeLabelLayout());
  const [connection, setConnection] = useState<ConnectionDraft | null>(null);
  const connectionRef = React.useRef<ConnectionDraft | null>(null);
  const updateEdgeSelection = (id: string | null) => {
    if (edgeDraft.current && edgeDraft.current.id !== id) finishEdgeEditing();
    selectedEdgeRef.current = id; setSelectedEdgeId(id);
  };
  const updateConnection = (next: ConnectionDraft | null) => { connectionRef.current = next; setConnection(next); };
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const expandedRef = React.useRef(expanded);
  const sizesRef = React.useRef(new Map<string, Size>());
  const baseSizes = React.useRef(new Map<string, Size>());
  const fitAfterMeasure = React.useRef(false);
  const fittedViewport = React.useRef<Size | null>(null);
  const fittedScale = React.useRef<number | null>(null);
  const manualZoom = React.useRef(new Map<string, number>());
  const layoutAnchor = React.useRef<string | null>(null);
  const pendingLayoutUndo = React.useRef<Undo | null>(null);
  const pendingPlacement = React.useRef<({ id: string } & CreationPlacement) | null>(null);
  const pendingCopyPlacement = React.useRef<Set<string> | null>(null);
  const pendingTitleFocus = React.useRef<string | null>(null);
  const expandedFootprints = React.useRef(new Map<string, Size>());
  const floatingOffsets = React.useRef(new Map<string, Position>());
  const [viewport, setViewport] = useState(readingViewport);
  const [version, redraw] = useState(0);
  const [view, setView] = useState({ scale: 1, x: 160, y: 140 });
  const [hold, setHold] = useState<HoldProgressState | null>(null);
  const viewRef = React.useRef(view);
  const canvasRef = React.useRef<HTMLElement>(null);
  const panRef = React.useRef<ReturnType<typeof bindCanvasPan> | null>(null);
  const dragRef = React.useRef<ReturnType<typeof bindNodeDrag> | null>(null);
  const minimumZoom = React.useRef(0.01);
  const sliderDragging = React.useRef(false);
  const zoomGesture = React.useRef<{ kind: 'slider' | 'wheel'; undo: Undo; time: number } | null>(null);
  const portLayout = React.useRef(new AutomaticPorts());
  const crossings = React.useRef(new EdgeCrossings());
  const [edgeColors, setEdgeColors] = useState(new Map<string, number>());
  const dragOrigin = React.useRef<{ id: string; previous: Position; offset: Position; floating: boolean; ports: PortSnapshot } | null>(null);
  const updateView = (next: View) => { fittedViewport.current = null; if (menuRef.current) closeMenu(); viewRef.current = next; setView(next); };
  const state = React.useRef({ graph: null as Graph | null, draft: null as Draft | null, focus: null as string | null,
    book: null as DocumentHistory | null, copies: new Map<string,string>(), frames:new Map<Undo,Graph>(), reading:false,
    history: [] as Undo[], deleted: new Set<string>(), session: null as FileSession | null,
    bindingIssue: null as BindingIssue|null, importedName: null as string|null,
    stopWatch: () => {}, base: sessionBase, busy: false, switching: 0, alive: true });
  // A temporary fit, including after a pan, never replaces the original zoom
  // in the file or in a snapshot taken before switching views.
  const snapshotZoom = (model: Graph) => state.current.book && fittedScale.current === viewRef.current.scale
    ? model.zoom : viewRef.current.scale;
  const render = () => redraw(n => n + 1);
  const journal=React.useRef<DraftJournal|null>(null);
  const conflict=React.useRef(false);
  const [conflictRequest,showConflict]=React.useReducer(n=>n+1,0);
  const saveState=React.useRef<DraftState|null>(null);
  const writing=React.useRef<string|null>(null);
  const inlinePreview=React.useRef<Mutation|false|null>(null);
  const uncommitted=React.useRef(false);
  const initialFrame=React.useRef<{model:object;value:string}|null>(null);
  const currentModel=()=>state.current.book?.current??state.current.graph;
  const startJournal=(handle:SessionHandle|null,saved=false)=>{
    journal.current?.close();
    journal.current=null;
    saveState.current=null;
    conflict.current=false;
    uncommitted.current=false;
    inlinePreview.current=null;
    const model=currentModel();
    if(!model||hostedStandalone)return;
    const original=content(model);
    initialFrame.current={model,value:original};
    const bound=handle && 'replaceIfCurrent' in handle;
    const path=bound?handle.originalURL:location.protocol==='file:'?location.pathname:undefined;
    // A file input only reveals a name. Never offer recovery for an unrelated
    // same-named import unless the complete original model matches.
    const direct=path && !state.current.importedName && (!handle||bound||decodeURIComponent(path.split('/').pop()!)===handle.name);
    const store=bound && handle.drafts || (direct?browserDrafts(path):
      browserDrafts('picker:'+(state.current.importedName??handle?.name),original));
    const j=new DraftJournal(store,original,saved?'saved':handle?'clean':'temporary',()=>{
      if(journal.current===j && state.current.alive)render();
    });
    journal.current=j;
    void j.discover();
  };
  const changeSize = (node: GraphNode, next: NodeFrame) => {
    const s = state.current;
    if (s.busy || s.reading || !s.graph?.nodes.includes(node)) return;
    const previous = { x: node.x, y: node.y, size: node.size };
    const undo: Undo = { kind: 'size', id: node.id, previous, ports: portLayout.current.snapshot() };
    node.x = next.x; node.y = next.y;
    if (next.size) node.size = next.size;
    else delete node.size;
    s.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id;
    render();
  };
  const resize = useNodeResize({
    enabled: () => !state.current.busy && !state.current.reading && !composing.current &&
      !connectionRef.current && !dragRef.current?.dragging() &&
      !canvasRef.current?.matches('[data-pan-ready], [data-panning], [data-reconnecting], [data-marquee]'),
    measure: id => baseSizes.current.get(id), commit: changeSize,
  });
  const warn = (message: string) => setWarnings(existing => [...existing.filter(m => m !== message), message]);
  const zoomAt = (scale: number, anchor: Position, kind: 'wheel' | 'slider') => {
    const s = state.current;
    if (!s.graph || s.busy || resize.active() || dragRef.current?.dragging() || canvasRef.current?.matches('[data-panning], [data-reconnecting], [data-marquee]')) return;
    const previous = viewRef.current;
    const next = Math.min(MAX_ZOOM, Math.max(minimumZoom.current, scale));
    if (previous.scale === next) return;
    const last = zoomGesture.current, now = performance.now();
    const continuing = last?.kind === kind && last.undo === s.history.at(-1) &&
      (kind === 'wheel' ? now - last.time < 250 : sliderDragging.current);
    const undo: Undo = continuing ? last.undo : { kind: 'view', previous };
    if (!continuing) s.history.push(undo);
    zoomGesture.current = { kind, undo, time: now };
    const ratio = next / previous.scale;
    updateView({ scale: next, x: anchor.x + (previous.x - anchor.x) * ratio, y: anchor.y + (previous.y - anchor.y) * ratio });
  };
  const discard = () => {
    marqueeRef.current?.cancel(); updateSelection(new Set());
    setQuery(null); setLocated(null);
    sliderDragging.current = false; zoomGesture.current = null;
    edgeDraft.current = null;
    labelLayout.current.clear();
    closeMenu(); suspendedDrafts.current.clear(); composing.current = false;
    resize.cancel();
    dragRef.current?.cancel();
    panRef.current?.reset();
    state.current.draft = null; state.current.focus = null; state.current.history = []; state.current.frames.clear();
    state.current.deleted.clear(); setFocus(null);
    expandedRef.current = new Set(); setExpanded(expandedRef.current);
    pendingLayoutUndo.current = null; layoutAnchor.current = null; expandedFootprints.current.clear(); floatingOffsets.current.clear();
    pendingPlacement.current = null; pendingCopyPlacement.current = null; pendingTitleFocus.current = null;
    portLayout.current.restore(new Map());
    crossings.current = new EdgeCrossings();
    updateEdgeSelection(null); updateConnection(null);
  };
  const forceRefresh = (handle: SessionHandle, reason: string) => {
    if (!state.current.alive) return;
    const s=state.current,j=journal.current;
    trackDraft();
    if(reason!=='load-disk' && (reason==='saved'
        ? writing.current!==null && writing.current!==j?.working
        : j?.dirty || uncommitted.current || dragOrigin.current || groupDrag.current || resize.active())){
      s.stopWatch();s.session?.stop();
      conflict.current=true;
      saveState.current=null;
      void j?.flush();
      log('draft-conflict',{reason});render();
      return;
    }
    log('refresh', { reason });
    state.current.stopWatch(); state.current.session?.stop(); discard();
    state.current.alive = false; state.current.graph = null; state.current.book = null; setGraph(null);
    // Remount the complete editor session. Only the capability survives, never its data.
    // Navigating file:// then restoring a serialized handle can lose its browser grant.
    const remount=()=>reload(handle,s.base,reason==='saved');
    if(reason==='saved'&&j)void j.saved().catch(()=>log('draft-cleanup-failed')).then(remount);
    else remount();
  };
  const projectDocument = () => {
    const doc = state.current.book!.current;
    const model = activeView(doc).kind === 'nodeGraph' ? toGraph(doc) : null;
    discard();
    state.current.copies.clear();
    state.current.graph = model;
    fitAfterMeasure.current = !!model;
    sizesRef.current = new Map(); baseSizes.current = new Map();
    setGraph(model); render();
  };
  const applySource = (source: string, base: string | null) => {
    if (isDocumentSource(source)) {
      const doc = parseDocument(source);
      manualZoom.current.clear();
      state.current.book = new DocumentHistory(doc);
      state.current.base = doc.assetBase ?? base;
      setWarnings([]); projectDocument();
      log('loaded', { datasets: doc.datasets.length, views: doc.views.length });
      return;
    }
    const parsed = parseGraph(source);
    if (!parsed.graph) throw new Error(parsed.diagnostics.map(d => d.message).join(' '));
    const model = toGraph(fromGraph(parsed.graph), 'free', !parsed.graph.format);
    if (!supportsEditor(model.format, model.resources)) {
      throw new Error('此图引用其他运行资源版本，当前版本尚不能安全切换。原图未替换。');
    }
    discard(); state.current.book = null; state.current.reading=false; state.current.graph = model; state.current.base = model.assetBase ?? base;
    fitAfterMeasure.current = true;
    sizesRef.current = new Map(); baseSizes.current = new Map();
    setWarnings(parsed.diagnostics.map(d => `${d.object} · ${d.field}：${d.message}`)); setGraph(model);
    log('loaded', { nodes: model.nodes.length, edges: model.nodes.reduce((n, node) => n + node.edges.length, 0), warnings: parsed.diagnostics.length });
    return model;
  };
  useLayoutEffect(() => {
    const model = state.current.graph, canvas = canvasRef.current;
    // Drag previews have their own bounds. Settle collisions and ports just once on release.
    if (!model || !canvas || resize.active()) return;
    const measured = measureNodeSizes(canvas);
    if (measured.size !== model.nodes.length) return;
    const changedSizes = !sameSizes(sizesRef.current, measured);
    sizesRef.current = measured;
    const layoutSizes = layoutNodeSizes(measured, expandedFootprints.current);
    const placement = pendingPlacement.current;
    if (placement) {
      const node = model.nodes.find(n => n.id === placement.id), size = layoutSizes.get(placement.id);
      if (node && size) {
        const obstacles = model.nodes.filter(n => n.id !== node.id).flatMap(n => {
          const box = layoutSizes.get(n.id); return box ? [{ ...box, x: n.x, y: n.y }] : [];
        });
        const center = 'center' in placement ? placement.center
          : { x: placement.leftMiddle.x + size.width / 2, y: placement.leftMiddle.y };
        Object.assign(node, positionAtCenter(center, size, obstacles));
        if ('sourceId' in placement) {
          const undo = pendingLayoutUndo.current, previous = viewRef.current;
          revealBounds({ x: node.x, y: node.y, ...size }, readingViewport().leftClearance);
          if (undo?.kind === 'create' && previous !== viewRef.current) undo.previousView = previous;
        }
      }
      pendingPlacement.current = null;
    }
    // Copies render collapsed; measure their own cards before placing the formation.
    const copies = pendingCopyPlacement.current;
    if (copies) {
      const members: Bounds[] = [], obstacles: Bounds[] = [];
      for (const node of model.nodes) {
        const box = { ...layoutSizes.get(node.id)!, x: node.x, y: node.y };
        (copies.has(node.id) ? members : obstacles).push(box);
      }
      const delta = freeGroupDelta({ x: 0, y: 0 }, members, obstacles);
      for (const node of model.nodes) {
        if (copies.has(node.id)) { node.x += delta.x; node.y += delta.y; }
      }
      pendingCopyPlacement.current = null;
    }
    const typing = pendingLayoutUndo.current?.kind === 'text' && !changedSizes;
    const changes = typing ? [] : resolveMeasuredLayout(model.nodes, layoutSizes, layoutAnchor.current ?? state.current.focus);
    for (const change of changes) Object.assign(model.nodes.find(n => n.id === change.id)!, change.after);
    const undo = pendingLayoutUndo.current;
    if (undo && changes.length) undo.relocations = mergeRelocations(undo.relocations ?? [], changes);
    pendingLayoutUndo.current = null; layoutAnchor.current = null;
    baseSizes.current = layoutSizes;
    const portsChanged = !typing && portLayout.current.sync(model, connectionGeometry(model, layoutSizes), !!dragOrigin.current || !!groupDrag.current);
    if (changedSizes || changes.length || portsChanged) render();
    const s=state.current, last=s.history.at(-1);
    if (s.book && last && !s.frames.has(last) &&
        !['selection','view','navigate','float','expand'].includes(last.kind)) {
      if(s.frames.size>=100)s.frames.delete(s.frames.keys().next().value!);
      s.frames.set(last,{...structuredClone({...model,resources:undefined,zoom:snapshotZoom(model)}),
        resources:{scripts:[...model.resources.scripts],css:[...model.resources.css]}});
    }
    const { width, height } = host.getBoundingClientRect();
    const lastFit = fittedViewport.current;
    // A queued tab can mount before its split pane has a layout. ResizeObserver
    // triggers another measurement when the pane opens. Respect later manual pans.
    if (width > 1 && height > 1 && (fitAfterMeasure.current ||
        (lastFit && (width !== lastFit.width || height !== lastFit.height)))) {
      fitAfterMeasure.current = false;
      const manual = !!s.book && model.zoom !== undefined && manualZoom.current.get(s.book.current.active) === model.zoom;
      const fitted = fitMeasuredNodes(model.nodes, layoutSizes, s.book ? readingViewport() : { width, height }, model.zoom, manual);
      minimumZoom.current = Math.min(0.01, fitted.scale);
      updateView(fitted);
      fittedScale.current = manual ? null : fitted.scale;
      fittedViewport.current = manual ? null : { width, height };
    }

  });
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const paths = canvas.querySelectorAll<SVGPathElement>('.edge-visible');
    const colors = crossings.current.update(Array.from(paths, measure => ({
      id: measure.closest('g.edge')!.getAttribute('data-edge-id')!, path: measure.getAttribute('d')!, measure,
    })));
    if (colors !== edgeColors) setEdgeColors(colors);
  });
  useLayoutEffect(() => {
    const id = pendingTitleFocus.current;
    if (!id || state.current.focus !== id) return;
    const node = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>('article[data-node-id]') ?? []).find(el => el.dataset.nodeId === id);
    const title = node?.querySelector<HTMLTextAreaElement>('.node-heading textarea');
    if (!title) return;
    pendingTitleFocus.current = null;
    title.focus({ preventScroll: true }); title.select();
  });
  useLayoutEffect(() => {
    // Re-observing the host inside its own resize delivery queues another
    // notification at the same depth, which browsers report as a resize loop.
    const observer = new ResizeObserver(() => {
      const next = readingViewport();
      flushSync(() => setViewport(previous =>
        next.width === previous.width && next.height === previous.height &&
        next.topClearance === previous.topClearance && next.leftClearance === previous.leftClearance
          ? previous : next));
    });
    observer.observe(host);
    host.querySelectorAll('.toolbar, .viewport-tools').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !graph) return;
    const observer = new ResizeObserver(() => {
      if (state.current.alive && state.current.graph === graph && !resize.active() && !sameSizes(sizesRef.current, measureNodeSizes(canvas))) {
        // Image/font sizing is delivered before paint; settle positions and edges in that frame.
        flushSync(() => render());
      }
    });
    canvas.querySelectorAll('article[data-node-id]').forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [graph, graph?.nodes.length]);
  const interruptBinding = (issue:BindingIssue) => {
    const s=state.current;
    s.stopWatch(); s.session?.stop(); s.session=null;
    s.bindingIssue=issue;
    render();
  };
  const attach = async (handle: SessionHandle, snapshot: Snapshot, recovered=false) => {
    state.current.stopWatch(); state.current.session?.stop();
    state.current.bindingIssue=null;
    const session = new FileSession(handle, snapshot, reason => forceRefresh(handle, reason), error => {
      if (state.current.session!==session || !state.current.alive) return;
      if ('replaceIfCurrent' in handle && (error instanceof BindingError || error instanceof FileReadError)) {
        interruptBinding({handle,baseline:snapshot,reason:bindingReason(error)});
        log('binding-lost');return;
      }
      if (session.invalidated) {
        state.current.stopWatch();conflict.current=true;
        void journal.current?.flush();render();
      }
      warn(errorText(error)); log('file-error', errorDetails(error));
    });
    state.current.session = session;
    render();
    const interval = setInterval(() => void session.check(), 500);
    const onFocus = () => void session.check(); window.addEventListener('focus', onFocus);
    let observer: InstanceType<NonNullable<Window['FileSystemObserver']>> | null = null;
    let watching = true;
    state.current.stopWatch = () => { watching = false; clearInterval(interval); observer?.disconnect(); window.removeEventListener('focus', onFocus); };
    if (window.FileSystemObserver && !('replaceIfCurrent' in handle)) {
      try {
        observer = new window.FileSystemObserver(records => { if (records.length) void session.check(true); });
        await observer.observe(handle);
        if (!watching) { observer.disconnect(); return; }
        log('watching', { observer: true, polling: true });
      } catch (error) { observer?.disconnect(); if (watching) log('watching', { observer: false, polling: true, reason: errorText(error) }); }
    } else log('watching', { observer: false, polling: true });
    if(!recovered)await session.check();
  };
  const retryBinding = async () => {
    const s=state.current, issue=s.bindingIssue;
    if(!issue||s.busy||!s.alive||issue.reason!=='offline')return false;
    const token=++s.switching;
    s.busy=true;render();
    try {
      const next=await recoverBinding(issue);
      if(!s.alive || token!==s.switching || s.bindingIssue!==issue)return false;
      // A reconnect reattaches the working copy. Re-parsing would destroy unsaved edits.
      if(!s.graph&&!s.book){applySource(next.snapshot.source,s.base);startJournal(next.handle)}
      await attach(next.handle,next.snapshot,true);
      log('binding-restored');
      return s.alive && s.session!==null && !s.bindingIssue;
    } catch(error) {
      if(s.alive&&token===s.switching) {
        s.bindingIssue={...issue,reason:bindingReason(error)};
        if(s.bindingIssue.reason==='changed')conflict.current=true;
        log('binding-retry-failed',{reason:s.bindingIssue.reason});
      }
      return false;
    } finally {s.busy=false;if(s.alive)render();}
  };
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.cancelable || !event.deltaY || !state.current.graph || state.current.busy || menuRef.current) return;
      if (!event.ctrlKey && !event.metaKey && event.target instanceof Element &&
          event.target.closest('.node, .edge-label')) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvas.clientHeight : 1;
      const change = Math.max(-1, Math.min(1, event.deltaY * unit * 0.002));
      const rect = canvas.getBoundingClientRect();
      zoomAt(viewRef.current.scale * Math.exp(-change), { x: event.clientX - rect.left, y: event.clientY - rect.top }, 'wheel');
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    const binding = bindNodeMarquee(canvasRef.current!, {
      enabled: () => !state.current.reading && !!state.current.graph && !state.current.busy && !resize.active() && !dragRef.current?.dragging(),
      begin: () => {
        // Marquee pointerdown prevents native blur, even for an ordinary blank click.
        const active = document.activeElement;
        if ((active instanceof SVGElement || active instanceof HTMLElement) && active.closest('[data-edge-id]')) active.blur();
        closeMenu(); updateConnection(null); updateEdgeSelection(null); finish();
      },
      preview: setMarquee,
      commit: ids => updateSelection(ids, true),
    });
    marqueeRef.current = binding;
    return () => { binding.destroy(); marqueeRef.current = null; };
  }, []);
  useEffect(() => {
    const pan = bindCanvasPan(canvasRef.current!, {
      enabled: () => state.current.alive && !!state.current.graph && !state.current.busy && !menuRef.current && !canvasRef.current?.matches('[data-reconnecting], [data-marquee]') && !resize.active() && !dragRef.current?.dragging(),
      readView: () => viewRef.current,
      renderView: updateView,
      recordPan: previous => state.current.history.push({ kind: 'view', previous }),
    });
    panRef.current = pan;
    return () => { pan.destroy(); panRef.current = null; };
  }, []);
  useEffect(() => {
    const drag = bindNodeDrag(canvasRef.current!, {
      enabled: () => !state.current.reading && state.current.alive && !!state.current.graph && !state.current.busy && !menuRef.current && !canvasRef.current?.matches('[data-reconnecting], [data-marquee]') && !resize.active() && !connectionRef.current,
      hold: point => setHold(point ? { point, startedAt: performance.now() } : null),
      begin: (id, point) => beginNodeDrag(id, point),
      move: point => moveNode(point),
      end: cancel => endNodeDrag(cancel),
    });
    dragRef.current = drag;
    return () => { drag.destroy(); dragRef.current = null; };
  }, []);
  useEffect(() => {
    let disposed = false;
    const mayInitialize = () => !disposed && state.current.alive && !state.current.graph && !state.current.book;
    void (async () => {
      let opening: SessionHandle|null=null;
      try {
        opening = liveHandle ?? (hostedStandalone ? null : preboundFile(location.href));
        const current = await resumeFile(opening, hostedStandalone ? async()=>null : recall);
        if (!mayInitialize()) return;
        if (current) {
          applySource(current.snapshot.source, opening && 'replaceIfCurrent' in opening ? opening.originalURL??sessionBase : opening ? sessionBase : null);
          startJournal(current.handle,justSaved);
          await attach(current.handle, current.snapshot);
        } else {
          applySource(bootSource, initialBase);
          startJournal(null);
        }
      } catch (error) {
        if (!mayInitialize()) return;
        // The original entry HTML is a fallback only for a dead launch binding.
        // A later Open or Save may have switched this tab to a different file.
        if ((!liveHandle && new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) ||
            (opening && 'replaceIfCurrent' in opening)) {
          const handle=opening && 'replaceIfCurrent' in opening ? opening : null;
          if(!liveHandle) {
            try { applySource(handle?.restoreEntry?.(bootSource)??bootSource, handle?.originalURL??initialBase); startJournal(handle); }
            catch (sourceError) { warn(errorText(sourceError)); }
          }
          interruptBinding({handle,entry:liveHandle?undefined:bootSource,reason:handle?bindingReason(error):'expired'});
          log('binding-unavailable');
          return;
        }
        warn(errorText(error)); log('startup-error', errorDetails(error));
      }
    })();
    return () => { disposed = true; journal.current?.close();state.current.stopWatch(); state.current.session?.stop(); };
  }, []);
  const clearRemovedUI = (id: string | undefined, edgeIds: readonly string[]) => {
    const s = state.current;
    if (id) {
      if (selectionRef.current.has(id)) {
        const remaining = new Set(selectionRef.current); remaining.delete(id); updateSelection(remaining);
      }
      if (s.focus === id) { s.focus = null; s.draft = null; composing.current = false; setFocus(null); }
      suspendedDrafts.current.delete(id);
      expandedRef.current = new Set([...expandedRef.current].filter(value => value !== id)); setExpanded(expandedRef.current);
      expandedFootprints.current.delete(id); floatingOffsets.current.delete(id);
      if (pendingPlacement.current?.id === id) pendingPlacement.current = null;
      if (pendingTitleFocus.current === id) pendingTitleFocus.current = null;
    }
    if (selectedEdgeRef.current && edgeIds.includes(selectedEdgeRef.current)) updateEdgeSelection(null);
    if (connectionRef.current?.start?.nodeId === id) updateConnection(null);
  };
  const finalizeDraft = (id: string, draft: Draft) => {
    const s = state.current, model = s.graph;
    if (!model) return;
    const associated = model.nodes.flatMap(n => n.edges.filter(e => n.id === id || e.target === id).map(edge => ({ sourceId: n.id, index: 0, edge })));
    if (!finishNode(model, id, draft)) {
      // Automatic removals invalidate all inverse operations that could revive an endpoint or edge.
      s.deleted.add(id); associated.forEach(e => s.deleted.add(e.edge.id));
      clearRemovedUI(id, associated.map(e => e.edge.id));
    }
    suspendedDrafts.current.delete(id);
  };
  const finish = () => {
    finishEdgeEditing();
    const s = state.current;
    if (s.focus && s.draft) {
      const id = s.focus;
      finalizeDraft(id, s.draft);
      // The automatic footprint can change when the draft becomes a preview.
      const last = s.history.at(-1);
      if (last?.kind === 'text' && last.id === id) {
        pendingLayoutUndo.current = last; layoutAnchor.current = id;
      }
    }
    s.draft = null; s.focus = null; setFocus(null); render();
  };
  const select = (node: GraphNode) => {
    updateSelection(new Set());
    updateEdgeSelection(null);
    if (state.current.focus === node.id) return;
    finish(); state.current.focus = node.id;
    state.current.draft = suspendedDrafts.current.get(node.id) ?? { title: node.title, card: node.card, notes: node.notes };
    // Keep the hidden sizing content stable while the editable text wraps and scrolls.
    editingPreview.current = { ...state.current.draft };
    suspendedDrafts.current.delete(node.id); setFocus(node.id);
  };
  const bounds = () => {
    const sizes = layoutNodeSizes(canvasRef.current ? measureNodeSizes(canvasRef.current) : sizesRef.current, expandedFootprints.current);
    const result = new Map<string, Bounds>();
    for (const node of state.current.graph?.nodes ?? []) {
      const size = sizes.get(node.id);
      if (size) result.set(node.id, { x: node.x, y: node.y, ...size });
    }
    return result;
  };
  const beginNodeDrag = (id: string, point: ScreenPoint) => {
    const node = state.current.graph?.nodes.find(n => n.id === id);
    if (!node) return false;
    const ports = portLayout.current.snapshot();
    if (!expandedRef.current.has(id) && selectionRef.current.has(id)) {
      const members = new Map([...bounds()].filter(([key]) => selectionRef.current.has(key)));
      if (!members.size) return false;
      groupDrag.current = { origin: point, members, ports };
      return true;
    }
    select(node);
    if (expandedRef.current.has(id)) {
      dragOrigin.current = { id, floating: true, previous: { ...(floatingOffsets.current.get(id) ?? { x: 0, y: 0 }) }, offset: point, ports };
      return true;
    }
    const view = viewRef.current;
    dragOrigin.current = { id, floating: false, previous: { x: node.x, y: node.y }, ports,
      offset: { x: (point.x - view.x) / view.scale - node.x, y: (point.y - view.y) / view.scale - node.y } };
    return true;
  };
  const moveNode = (point: ScreenPoint) => {
    const group = groupDrag.current;
    if (group && state.current.graph) {
      const obstacles = [...bounds()].filter(([id]) => !group.members.has(id)).map(([, box]) => box);
      const scale = viewRef.current.scale;
      const delta = freeGroupDelta({ x: (point.x - group.origin.x) / scale, y: (point.y - group.origin.y) / scale },
        [...group.members.values()], obstacles);
      for (const node of state.current.graph.nodes) {
        const start = group.members.get(node.id);
        if (start) { node.x = start.x + delta.x; node.y = start.y + delta.y; }
      }
      render(); return;
    }
    const start = dragOrigin.current, view = viewRef.current;
    const node = state.current.graph?.nodes.find(n => n.id === start?.id);
    if (!start || !node) return;
    if (start.floating) {
      floatingOffsets.current.set(node.id, { x: start.previous.x + point.x - start.offset.x, y: start.previous.y + point.y - start.offset.y });
      render(); return;
    }
    const boxes = bounds(), size = boxes.get(node.id);
    if (!size) return;
    boxes.delete(node.id);
    const position = nearestFreePosition({ x: (point.x - view.x) / view.scale - start.offset.x,
      y: (point.y - view.y) / view.scale - start.offset.y }, size, [...boxes.values()]);
    Object.assign(node, position); render();
  };
  const endNodeDrag = (cancel: boolean) => {
    const group = groupDrag.current;
    if (group) {
      groupDrag.current = null;
      const changes: Relocation[] = [];
      for (const node of state.current.graph?.nodes ?? []) {
        const start = group.members.get(node.id);
        if (!start || (start.x === node.x && start.y === node.y)) continue;
        changes.push({ id: node.id, before: { x: start.x, y: start.y }, after: { x: node.x, y: node.y } });
        if (cancel) { node.x = start.x; node.y = start.y; }
      }
      if (cancel) portLayout.current.restore(group.ports);
      else if (changes.length) state.current.history.push({ kind: 'group-move', changes, ports: group.ports });
      render(); return;
    }
    const start = dragOrigin.current; dragOrigin.current = null;
    const node = state.current.graph?.nodes.find(n => n.id === start?.id);
    if (!start || !node) return;
    if (cancel) portLayout.current.restore(start.ports);
    if (start.floating) {
      const next = floatingOffsets.current.get(node.id) ?? start.previous;
      if (cancel) floatingOffsets.current.set(node.id, start.previous);
      else if (next.x !== start.previous.x || next.y !== start.previous.y) state.current.history.push({ kind: 'float', id: node.id, previous: start.previous, ports: start.ports });
      render();
      return;
    }
    if (cancel) Object.assign(node, start.previous);
    else if (node.x !== start.previous.x || node.y !== start.previous.y) {
      state.current.history.push({ kind: 'move', id: node.id, previous: start.previous, ports: start.ports });
    }
    // Always schedule a measured-layout pass after releasing the gesture, even if the
    // final pointer-up coordinates equal the last move event. That pass reselects ports.
    render();
  };
  const edit = (id: string, field: Field, next: string) => {
    const draft = state.current.draft;
    if (!draft || state.current.focus !== id) return;
    next = normalize(next);
    if (length(next) > LIMITS[field]) { render(); return; }
    if (draft[field] !== next) {
      const undo: Undo = { kind: 'text', id, field, previous: draft[field] };
      state.current.history.push(undo); pendingLayoutUndo.current = undo;
    }
    draft[field] = next;
    // Empty title remains a draft; valid fields update the effective in-memory model.
    const node = state.current.graph?.nodes.find(n => n.id === id);
    if (node && (field !== 'title' || next.trim())) node[field] = next;
    render();
  };
  const acceptEdgeText = (id: string, value: string) => {
    const model = state.current.graph;
    if (!model) return;
    const previous = changeEdgeLabel(model, id, value);
    if (previous !== null) state.current.history.push({ kind: 'edge-label', id, previous });
  };
  const finishEdgeEditing = () => {
    const draft = edgeDraft.current;
    if (!draft) return;
    acceptEdgeText(draft.id, draft.value);
    edgeDraft.current = null; composing.current = false; render();
  };
  const editEdgeText = (id: string, value: string) => {
    const draft = edgeDraft.current;
    if (!draft || draft.id !== id || state.current.busy) return;
    value = normalize(value);
    if (draft.composing) { draft.value = value; render(); return; }
    if (length(value) <= LIMITS.label) { draft.value = value; acceptEdgeText(id, value); }
    render();
  };
  const composeEdgeText = (id: string, active: boolean, value: string) => {
    const draft = edgeDraft.current;
    if (!draft || draft.id !== id) return;
    draft.composing = active;
    if (!active) {
      draft.value = state.current.graph ? findEdge(state.current.graph, id)?.edge.label ?? '' : '';
      editEdgeText(id, value);
    }
  };
  const revealBounds = (box: Bounds, leftMargin = 20) => {
    const view = viewRef.current, viewport = readingViewport(), gap = 20;
    const left = box.x * view.scale + view.x, top = box.y * view.scale + view.y;
    const width = box.width * view.scale, height = box.height * view.scale;
    const limitX = Math.max(leftMargin, viewport.width - width - gap);
    const limitY = Math.max(viewport.topClearance + gap, viewport.height - height - gap);
    const x = Math.max(leftMargin, Math.min(limitX, left)), y = Math.max(viewport.topClearance + gap, Math.min(limitY, top));
    if (left !== x || top !== y) updateView({ ...view, x: view.x + x - left, y: view.y + y - top });
  };
  const toggleExpanded = (node: GraphNode, acquireFocus = true) => {
    if (acquireFocus) select(node);
    const previous = expandedRef.current.has(node.id);
    const footprint = expandedFootprints.current.get(node.id) ?? (canvasRef.current ? measureNodeSizes(canvasRef.current) : sizesRef.current).get(node.id);
    if (!footprint) return;
    const offset = floatingOffsets.current.get(node.id) ?? { x: 0, y: 0 };
    const undo: Undo = { kind: 'expand', id: node.id, previous, footprint, offset };
    state.current.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id;
    const next = new Set(expandedRef.current);
    if (previous) { next.delete(node.id); expandedFootprints.current.delete(node.id); floatingOffsets.current.delete(node.id); }
    else { next.add(node.id); expandedFootprints.current.set(node.id, footprint); floatingOffsets.current.set(node.id, { x: 0, y: 0 }); }
    expandedRef.current = next; setExpanded(next);
  };
  const chooseShape = (shape: Shape) => {
    const model = state.current.graph;
    if (!model || state.current.busy) return;
    updateConnection(null); updateEdgeSelection(null);
    const box = host.getBoundingClientRect(), view = viewRef.current;
    const center = { x: (box.width / 2 - view.x) / view.scale, y: (box.height / 2 - view.y) / view.scale };
    const change = chooseNodeShape(model, state.current.focus, shape, center, () => `node-${crypto.randomUUID()}`);
    if (!change) return;
    const undo: Undo = change.kind === 'shape' ? { kind: 'shape', id: change.node.id, previous: change.previous }
      : { kind: 'create', id: change.node.id };
    if (change.kind === 'create') { pendingPlacement.current = { id: change.node.id, center }; select(change.node); }
    state.current.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = change.node.id;
    render();
  };
  const selectEdge = (id: string) => {
    updateSelection(new Set());
    if (selectedEdgeRef.current === id && edgeDraft.current?.id === id) return;
    updateConnection(null); finish();
    updateEdgeSelection(state.current.graph && findEdge(state.current.graph, id) ? id : null);
  };
  const beginEdgeEditing = (id: string) => {
    if (state.current.busy || edgeDraft.current?.id === id) return;
    selectEdge(id);
    const found = state.current.graph && findEdge(state.current.graph, id);
    if (!found) return;
    edgeDraft.current = { id, value: found.edge.label, composing: false }; render();
  };
  const chooseDirection = (choice: DirectionChoice, id = selectedEdgeRef.current) => {
    const s = state.current, model = s.graph;
    if (!model?.format || s.busy) return;
    if (!id) {
      if (choice === 'reverse' || choice === (model.defaultDirection ?? 'directed')) return;
      s.history.push({ kind: 'default-direction', previous: model.defaultDirection });
      model.defaultDirection = choice;
      if (connectionRef.current) updateConnection({ ...connectionRef.current, direction: choice });
    } else {
      const change = changeDirection(model, id, choice);
      if (!change) return;
      const pair = change.reversed && portLayout.current.get(id);
      if (pair) {
        const ports = portLayout.current.snapshot();
        ports.set(id, { start: pair.end, end: pair.start });
        portLayout.current.restore(ports);
      }
      s.history.push({ kind: 'direction', id, change, ports: pair ? new Map([[id, pair]]) : undefined });
    }
    render();
  };
  const chooseLine = (kind: Edge['kind']) => {
    const model = state.current.graph;
    if (!model || state.current.busy) return;
    dragRef.current?.cancel();
    const selected = findEdge(model, selectedEdgeRef.current);
    if (selected) {
      const previous = changeEdgeKind(model, selected.edge.id, kind);
      if (previous) state.current.history.push({ kind: 'edge-kind', id: selected.edge.id, previous });
      render(); return;
    }
    updateSelection(new Set()); finish(); updateEdgeSelection(null);
    updateConnection({ kind, start: null, direction: model.defaultDirection ?? 'directed' });
  };
  const dropEndpoint = (model: Graph, id: string, end: EdgeEnd, target: Endpoint) => {
    if (state.current.graph !== model || state.current.busy || selectedEdgeRef.current !== id) return;
    const pair = portLayout.current.get(id);
    const change = reconnectEdge(model, id, end, target.nodeId, target.point);
    if (!change) return;
    state.current.history.push({ kind: 'reconnect', id, change, ports: pair && new Map([[id, pair]]) });
    render();
  };
  const pickEndpoint = (node: GraphNode, event: React.MouseEvent<HTMLElement>) => {
    const model = state.current.graph, draft = connectionRef.current, size = sizesRef.current.get(node.id);
    if (!model || !draft || !size) return;
    const box = event.currentTarget.getBoundingClientRect();
    const point = nearestNodePort(size, node.shape, { x: (event.clientX - box.left) * size.width / box.width,
      y: (event.clientY - box.top) * size.height / box.height }, expandedRef.current.has(node.id));
    const result = connectEndpoint(model, draft, { nodeId: node.id, point }, () => `edge-${crypto.randomUUID()}`);
    updateConnection(result.draft);
    if (result.created) {
      state.current.history.push({ kind: 'edge-create', id: result.created.edge.id });
      updateEdgeSelection(result.created.edge.id);
    }
    render();
  };
  const removeTargets = (ids: ReadonlySet<string>, edgeId?: string) => {
    const s = state.current, model = s.graph;
    if (!model || s.busy) return;
    const ui = new Map<string, DeletedUI>();
    for (const id of ids) ui.set(id, {
      draft: structuredClone(s.focus === id ? s.draft ?? undefined : suspendedDrafts.current.get(id)),
      expanded: expandedRef.current.has(id), footprint: expandedFootprints.current.get(id), offset: floatingOffsets.current.get(id),
    });
    const removed = deleteNodes(model, ids, edgeId);
    if (!removed.nodes.length && !removed.edges.length) return;
    const edgeIds = removed.edges.map(e => e.edge.id), affected = new Set(edgeIds);
    const ports = new Map([...portLayout.current.snapshot()].filter(([id]) => affected.has(id)));
    const members = [...ids].filter(id => selectionRef.current.has(id));
    s.history.push({ kind: 'delete', removed, ui, members, ports });
    clearRemovedUI(undefined, edgeIds);
    for (const node of removed.nodes) clearRemovedUI(node.value.id, []);
    pendingLayoutUndo.current = null; render();
  };
  const removeTarget = (target: ObjectTarget) => removeTargets(
    new Set(target.kind === 'node' ? [target.id] : []), target.kind === 'edge' ? target.id : undefined);
  const duplicateTargets = (ids: ReadonlySet<string>, selectCopies: boolean) => {
    const s = state.current, model = s.graph;
    if (!model || s.busy || composing.current || !ids.size) return;
    const drafts = new Map(suspendedDrafts.current);
    if (s.focus && s.draft) drafts.set(s.focus, s.draft);
    const copied = copyNodes(model, ids, kind => kind + '-' + crypto.randomUUID(), drafts);
    if (!copied) return;
    const copies = new Set(copied.byOriginal.values());
    if (s.book) {
      for (const [oldId, newId] of copied.byOriginal) s.copies.set(newId, s.copies.get(oldId) ?? oldId);
      for (const [newId, oldId] of copied.edgeSources) s.copies.set(newId, s.copies.get(oldId) ?? oldId);
    }
    pendingCopyPlacement.current = copies;
    const undo: Undo = { kind: 'copy', copies, previousSelection: selectCopies ? selectionRef.current : undefined };
    if (selectCopies) updateSelection(copies);
    s.history.push(undo); pendingLayoutUndo.current = undo; render();
  };
  const showContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    if(state.current.reading)return;
    const model = state.current.graph, element = event.target instanceof Element ? event.target : null;
    const target = contextTarget(element);
    if (!model || !target || (target.kind !== 'canvas' && !objectExists(model, target))) { closeMenu(); return; }
    event.preventDefault(); event.stopPropagation();
    if (state.current.busy || resize.active() || dragRef.current?.dragging() || canvasRef.current?.matches('[data-panning], [data-reconnecting], [data-marquee]')) return;
    dragRef.current?.cancel(); updateConnection(null);
    const canvas = event.currentTarget.getBoundingClientRect();
    const creationCenter = screenToGraph({ x: event.clientX, y: event.clientY }, { x: canvas.left, y: canvas.top }, viewRef.current);
    const request = { target, graph: model, x: event.clientX, y: event.clientY, creationCenter, serial: ++menuSerial.current };
    menuRef.current = request; setMenu(request);
  };
  const createAt = (model: Graph, shape: Shape, placement: CreationPlacement) => {
    const node = createNode(model, shape, 'center' in placement ? placement.center : placement.leftMiddle, () => `node-${crypto.randomUUID()}`);
    updateConnection(null);
    select(node);
    if ('sourceId' in placement) {
      // Finalizing an empty source draft can remove it. Only surviving nodes own edges.
      const source = model.nodes.find(n => n.id === placement.sourceId);
      source?.edges.push({ id: `edge-${crypto.randomUUID()}`, target: node.id, kind: 'bezier', label: '',
        ...(model.format ? { direction: model.defaultDirection ?? 'directed' } : {}) });
    }
    pendingPlacement.current = { id: node.id, ...placement };
    pendingTitleFocus.current = node.id;
    const undo: Undo = { kind: 'create', id: node.id };
    state.current.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id; render();
  };
  const extendNode = (model: Graph, sourceId: string) => {
    const canvas = canvasRef.current;
    const source = canvas?.querySelector<HTMLElement>(`article[data-node-id="${CSS.escape(sourceId)}"]`);
    if (!canvas || !source) return;
    const rect = source.getBoundingClientRect(), origin = canvas.getBoundingClientRect();
    const leftMiddle = screenToGraph({ x: rect.right + window.innerWidth * NEW_NODE_GAP_RATIO, y: rect.top + rect.height / 2 },
      { x: origin.left, y: origin.top }, viewRef.current);
    createAt(model, 'round-rect', { sourceId, leftMiddle });
  };
  const performContextAction = (request: MenuRequest, action: ContextAction) => {
    const s = state.current, model = s.graph;
    if (!s.alive || s.busy || model !== request.graph) return;
    const { target } = request;
    if (target.kind === 'canvas') {
      if (action.kind === 'create') createAt(model, action.shape, { center: request.creationCenter });
      if (s.book&&action.kind==='restore') applyDocument(doc=>{delete activeView(doc).exclude});
      return;
    }
    if (!objectExists(model, target)) return;
    if (action.kind === 'delete') { removeTarget(target); return; }
    if (target.kind === 'node') {
      const node = model.nodes.find(n => n.id === target.id)!;
      if (action.kind === 'size-lock' || action.kind === 'size-auto' || action.kind === 'ratio') {
        const measured = baseSizes.current.get(node.id);
        if (!measured) return;
        const origin = { x: node.x, y: node.y };
        const size = node.size ?? fixedSize(measured);
        if (action.kind === 'size-lock') {
          const { locked, ...unlocked } = size;
          changeSize(node, { ...origin, size: locked ? unlocked : { ...size, locked: true } });
        } else if (!size.locked && !expandedRef.current.has(node.id)) {
          if (action.kind === 'size-auto') changeSize(node, origin);
          else if (action.kind === 'ratio' && action.value !== size.ratio)
            changeSize(node, action.value ? fitNodeRatio(node, size, action.value) : { ...origin, size: fixedSize(size) });
        }
        return;
      }
      if(s.book&&action.kind==='connect'){
        const size=sizesRef.current.get(node.id);
        if(!size)return;
        const point=nearestNodePort(size,node.shape,{x:request.creationCenter.x-node.x,y:request.creationCenter.y-node.y},expandedRef.current.has(node.id));
        clearCanvasSelection();
        if(objectExists(model,target))updateConnection({kind:'bezier',direction:action.directed?'directed':'undirected',start:{nodeId:node.id,point}});
        return;
      }
      if(s.book&&(action.kind==='hide'||action.kind==='color')){
        applyDocument(doc=>styleObjects(activeView(doc),[node.id],action.kind==='hide'?'hide':'color',action.kind==='color'?action.value:undefined));
        return;
      }
      if (action.kind === 'extend') extendNode(model, node.id);
      if (action.kind === 'copy') duplicateTargets(new Set([node.id]), false);
      if (action.kind === 'expand') toggleExpanded(node, false);
      if (action.kind === 'shape') {
        const previous = changeNodeShape(model, node.id, action.shape);
        if (!previous) return;
        const undo: Undo = { kind: 'shape', id: node.id, previous };
        s.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id; render();
      }
    } else if (action.kind === 'direction') {
      chooseDirection(action.choice, target.id);
    } else if (action.kind === 'line') {
      const previous = changeEdgeKind(model, target.id, action.line);
      if (previous) { s.history.push({ kind: 'edge-kind', id: target.id, previous }); render(); }
    }
  };
  useEffect(() => {
    if (menu && (menu.graph !== state.current.graph || (menu.target.kind !== 'canvas' && !objectExists(menu.graph, menu.target)))) closeMenu();
  }, [menu, graph, version]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const element = event.target instanceof Element ? event.target : null, draft = edgeDraft.current;
      if (!draft || event.button !== 0 || event.ctrlKey || !element) return;
      // Opening tools or a context menu must not discard an active object's text.
      if (element.closest('.toolbar, .mm-context-root') || element.closest('[data-edge-id]')?.getAttribute('data-edge-id') === draft.id) return;
      finishEdgeEditing();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  });
  const clearCanvasSelection = () => { updateSelection(new Set()); closeMenu(); updateConnection(null); updateEdgeSelection(null); finish(); };
  // A file: URL alone does not grant access. Link the selected original without
  // loading its contents over a draft, or use the usual open-and-replace path.
  const canLinkOriginal = () => !state.current.importedName && !liveHandle && !state.current.session &&
    !state.current.bindingIssue && location.protocol==='file:' && !!window.showOpenFilePicker;
  const open = async (linkOriginal=false,saveAfter=false,dropped?:Promise<FileHandle>) => {
    if (state.current.busy) return;
    closeMenu(); updateConnection(null);
    const token = ++state.current.switching;
    let prepared: Awaited<ReturnType<typeof prepareHandle>> | undefined;
    try {
      const file=dropped && await dropped;
      const opened = file ? {handle:file,snapshot:await readSnapshot(file),importedName:null} : await openHTML();
      if (!opened || !state.current.alive || token !== state.current.switching) return;
      const { handle, snapshot, importedName } = opened;
      const { source } = snapshot;
      if (linkOriginal) {
        if (!handle || handle.name !== decodeURIComponent(new URL(initialBase).pathname.split('/').pop()!))
          throw new Error('请选择当前打开的同名 HTML 文件。草稿已保留。');
        if (!sameEntry(bootSource, source))
          throw new Error('所选文件与打开时的内容不同，未关联。请先将草稿保存到其他位置。');
        prepared = await prepareHandle(handle);
        const latest = await readSnapshot(handle);
        if (!state.current.alive || token !== state.current.switching) return;
        if (!sameSnapshot(snapshot,latest)) throw new Error('关联期间文件已变化，未关联。草稿已保留。');
        prepared.commit();
        setWarnings([]);
        await attach(handle, latest);
        if (state.current.alive && state.current.session?.handle === handle && token === state.current.switching) {
          if(saveAfter)await save();
          else setDownloadNotice('已关联 '+handle.name+'，外部修改会自动刷新。首次保存时请允许写入。');
        }
        return;
      }
      const candidate = isDocumentSource(source) ? transact(parseDocument(source),()=>{}) : parseGraph(source).graph;
      if (!candidate) throw new Error('无法识别此图，当前图保持不变。');
      if (!supportsEditor(candidate.format, candidate.resources)) throw new Error('目标图的运行资源版本尚不受当前版本支持，当前图保持不变。');
      // Prepare durable storage without changing what an old-file refresh will restore.
      if (handle) prepared = await prepareLocal(handle);
      if (!state.current.alive || token !== state.current.switching) return;
      trackDraft();
      if(uncommitted.current || journal.current?.dirty && !await journal.current.flush())
        throw Error('当前修改未能备份，请先保存或下载副本。');
      if(!state.current.alive || token!==state.current.switching)return;
      prepared?.commit();
      if (new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) history.replaceState(null, '', initialBase);
      state.current.stopWatch(); state.current.session?.stop();
      state.current.session = null;
      state.current.bindingIssue = null;
      state.current.importedName = importedName;
      setDownloadNotice('');
      applySource(source, null);
      startJournal(handle);
      if (handle) await attach(handle, snapshot);
    } catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') warn(errorText(error));
      log('open-failed', errorDetails(error));
    } finally {
      await prepared?.discard().catch(error => log('capability-cleanup-error', { message: errorText(error) }));
    }
  };
  // Only committed node drags leave an automatic arrangement. Panning, floating
  // previews and measured collision adjustments do not change the chosen mode.
  const movedNodes=(step:Undo)=>step.kind==='move'||step.kind==='group-move';
  // Read through refs even when the watcher is still using the callback
  // installed at startup. Recording a draft must not commit a focused input.
  const trackDraft=()=>{
    const s=state.current,j=journal.current,model=currentModel();
    if(!s.alive||!j||!model)return;
    const preview=inlinePreview.current;
    const pending=edgeDraft.current;
    const changed=s.history.some(step=>!['selection','view','navigate','float','expand'].includes(step.kind));
    const zoom=s.graph&&s.history.some(step=>step.kind==='view'&&step.previous.scale!==viewRef.current.scale);
    const before=j.working;
    uncommitted.current=preview===false || !!(s.draft && !s.draft.title.trim());
    try {
      if(preview && s.book)j.update(content(transact(s.book.current,preview,true)));
      else if(s.graph && (changed||zoom||s.deleted.size||suspendedDrafts.current.size||pending?.composing)){
        const frame={...s.graph,zoom:zoom?snapshotZoom(s.graph):s.graph.zoom};
        if(pending?.composing){
          frame.nodes=structuredClone(frame.nodes);
          const found=findEdge(frame,pending.id);
          if(found)found.edge.label=pending.value;
        }
        j.update(content(s.book?projectDraft(s.book.current,frame,s.copies,s.history.some(movedNodes)):frame));
      }else {
        const initial=initialFrame.current;
        j.update(initial?.model===model?initial.value:content(model));
      }
    }catch{uncommitted.current=true}
    if(j.working!==before && saveState.current==='error')saveState.current=null;
  };
  useLayoutEffect(()=>{trackDraft()});
  useEffect(()=>{
    const checkpoint=()=>{trackDraft();if(journal.current?.dirty)void journal.current.flush()};
    const hidden=()=>{if(document.visibilityState==='hidden')checkpoint()};
    const leaving=(event:BeforeUnloadEvent)=>{
      trackDraft();
      const j=journal.current;
      if(!uncommitted.current && (!j?.dirty||j.status==='backed'))return;
      checkpoint();
      event.preventDefault();event.returnValue=true;
    };
    window.addEventListener('beforeunload',leaving);
    window.addEventListener('pagehide',checkpoint);
    document.addEventListener('visibilitychange',hidden);
    return ()=>{
      window.removeEventListener('beforeunload',leaving);
      window.removeEventListener('pagehide',checkpoint);
      document.removeEventListener('visibilitychange',hidden);
    };
  },[]);
  const restoreDraft=()=>{
    const j=journal.current,model=currentModel();
    if(!j||!model||state.current.busy)return;
    trackDraft();
    const record=j.candidate;
    if(!record||uncommitted.current)return;
    try {
      const {original,working}=unpack(record);
      const source=draftSource(working,model);
      const changed=original!==j.original;
      applySource(source,state.current.base);
      initialFrame.current={model:currentModel()!,value:working};
      j.restore(record);
      if(changed){
        conflict.current=true;
        state.current.stopWatch();state.current.session?.stop();
      }
      saveState.current=null;
      render();
    } catch(error){warn(errorText(error))}
  };
  const resolveConflict=async(merge:boolean)=>{
    const s=state.current,j=journal.current;
    const handle=s.session?.handle??s.bindingIssue?.handle;
    if(!conflict.current||!j||s.busy||!s.alive)return;
    s.busy=true;render();
    try {
      trackDraft();
      if(uncommitted.current)throw Error('请完成当前输入后重试。');
      const current=j.working;
      if(!await j.flush())throw Error('无法确认草稿已备份，请先下载当前副本。');
      const snapshot=handle?await readSnapshot(handle):null;
      if(!s.alive||j!==journal.current||j.working!==current)throw Error('当前编辑已变化，请重试。');
      const raw=snapshot?.source??bootSource;
      const disk=isDocumentSource(raw)?parseDocument(raw):parseGraph(raw,false).graph;
      if(!disk)throw Error('磁盘文件无法解析，已保留当前编辑。');
      if(!merge){
        if(handle)forceRefresh(handle,'load-disk');
        else {applySource(raw,initialBase);startJournal(null)}
        return;
      }
      const latest=content(disk);
      const result=mergeDraft(j.original,current,latest);
      applySource(draftSource(result,disk),s.base);
      initialFrame.current={model:currentModel()!,value:result};
      j.update(result,latest);
      conflict.current=false;saveState.current=null;
      if(handle&&snapshot)await attach(handle,snapshot);
      setDownloadNotice(j.dirty?'已合并到编辑区，请确认后保存。':'当前内容已与原文件一致。');
    }catch(error){warn(errorText(error))}
    finally{s.busy=false;if(s.alive)render()}
  };
  const recordGraph=(frame:Graph,manual:boolean):Mutation=>doc=>{
    syncNodeGraph(doc,doc.active,frame,state.current.copies);
    if(manual)activeView(doc).layout!.mode='free';
  };
  // Keep legacy graph operations as a working projection of the current node graph.
  // Flush before data inspection or switching, never feed statistical pixels into card geometry.
  const captureGraph = () => {
    flushSync(() => { finish(); for (const [id,draft] of suspendedDrafts.current) finalizeDraft(id,draft); });
    const model = state.current.graph!;
    const geometry = connectionGeometry(model, layoutNodeSizes(measureNodeSizes(canvasRef.current!), expandedFootprints.current));
    const snapshot=graphWithAutomaticPorts(model, geometry, portLayout.current.snapshot());
    return { ...snapshot, zoom: snapshotZoom(model) };
  };
  const prepareDocument = () => {
    const s=state.current;
    if (!s.alive || !s.book || s.busy) return false;
    if (!s.graph || s.reading) return true;
    try {
      resize.finish(); dragRef.current?.finish(); panRef.current?.finish(); marqueeRef.current?.cancel();
      const snapshot=captureGraph();
      let manual=false;
      const edits=s.history.flatMap(step=>{
        manual ||= movedNodes(step);
        const frame=s.frames.get(step);
        return frame?[{frame,manual}]:[];
      });
      const previous=edits.slice(0,-1).filter(e=>!e.frame.nodes.some(n=>s.deleted.has(n.id)));
      s.book.flush(previous.map(e=>recordGraph(e.frame,e.manual)),recordGraph(snapshot,manual),edits.length>0,s.deleted);
      if (fittedScale.current !== viewRef.current.scale) manualZoom.current.set(s.book.current.active,viewRef.current.scale);
      else manualZoom.current.delete(s.book.current.active);
      s.history=[];s.frames.clear();s.deleted.clear();
      s.copies.clear();
      render();
      return true;
    } catch(error) { setWarnings([errorText(error)]); return false; }
  };
  const applyDocument = (action:Mutation, remember=true) => {
    if (state.current.reading && remember || !prepareDocument()) return false;
    try {
      const s=state.current;
      if (s.book!.apply(action,remember)) {
        projectDocument();
        // View navigation alone must not turn a clean file into a conflict.
        if(!remember && journal.current && !journal.current.dirty)
          initialFrame.current={model:s.book!.current,value:journal.current.original};
      }
      setWarnings([]);
      return true;
    } catch(error) { setWarnings([errorText(error)]); return false; }
  };
  const undoDocument = () => {
    if (!state.current.busy && state.current.book?.undo()) {
      setWarnings([]); projectDocument();
    }
  };
  const exportHTML = async () => {
    const s=state.current;
    if(s.busy||!s.book&&!s.graph)return;
    try{
      if(s.book&&!prepareDocument())return;
      const doc=s.book?parseDocument(serializeDocument(s.book.current),{upgrade:true}):fromGraph(captureGraph());
      const name=(s.importedName??s.session?.handle.name??decodeURIComponent(new URL(initialBase).pathname.split('/').pop()||'思维导图.html'))
        .replace(/\.html?$/i,'-独立.html');
      const missing=imageSources(doc).filter(url=>!doc.images?.[url]);
      // A file: page has no general read permission. Only attach files the
      // user explicitly chooses, never fetch a path taken from Markdown.
      const selected=new Map<string,File>();
      if(missing.length){
        const names=missing.map(url=>decodeURIComponent(new URL(url,'file:///').pathname.split('/').pop()??''));
        if(new Set(names).size!==names.length)throw Error('图片重名，请使用 CLI 导出独立 HTML。');
        if(!window.confirm('请在下一步选择这些图片以便离线显示。\n'+names.join('\n')))return;
        const input=document.createElement('input');
        input.type='file';input.multiple=true;input.accept='image/png,image/jpeg,image/webp,image/gif,image/avif';
        const files=await new Promise<File[]|null>(resolve=>{
          input.onchange=()=>resolve(Array.from(input.files??[]));
          input.oncancel=()=>resolve(null);
          input.click();
        });
        if(!files)return;
        for(const file of files)selected.set(file.name,file);
      }
      await embedImages(doc,async url=>{
        const name=decodeURIComponent(new URL(url,'file:///').pathname.split('/').pop()??'');
        const file=selected.get(name);
        if(!file)throw Error('缺少图片 '+name);
        return 'data:'+imageType(name)+';base64,'+base64(new Uint8Array(await file.arrayBuffer()));
      });
      retainUsedThemes(doc);
      doc.resources=await browserResources();
      delete doc.localOpen;
      downloadHTML(name,serializeDocument(doc));
      setDownloadNotice('已请求下载 '+name+'，原文件保持不变。');
    }catch(error){warn(errorText(error));}
  };
  const save = async (copy=false,downloadCopy=false) => {
    if (state.current.busy || (!state.current.graph && !state.current.book)) return;
    if(!copy && conflict.current){showConflict();return}
    if(!copy && canLinkOriginal()){setGrantSave(true);return}
    if(state.current.bindingIssue && !copy && !(await retryBinding()))return;
    closeMenu(); updateConnection(null);
    resize.finish();
    dragRef.current?.finish();
    panRef.current?.finish(); marqueeRef.current?.cancel();
    const session = copy ? null : state.current.session;
    const savingGraph = state.current.graph, book=state.current.book, token = ++state.current.switching;
    const active = () => state.current.alive && state.current.book === book && state.current.graph === savingGraph && state.current.switching === token;
    state.current.busy = true;
    if (book) render();
    const { importedName, bindingIssue } = state.current;
    const picker = downloadCopy || !copy && !importedName && location.protocol==='file:' ? undefined : window.showSaveFilePicker;
    const base = importedName ? null : bindingIssue ? bindingIssue.handle?.originalURL ?? null :
      copy&&state.current.session?state.current.base:initialBase;
    const runtime = importedName || !picker || !base || copy&&state.current.session ? runtimeScript : undefined;
    const source = () => {
      if (book) {
        const snapshot=savingGraph && captureGraph();
        const doc=snapshot?transact(book.current,recordGraph(snapshot,state.current.history.some(movedNodes)),true)
          :structuredClone(book.current);
        if (!session)delete doc.localOpen;
        if (!session && !embedded(doc.resources)) prepareCopy(doc, base, runtime);
        return serializeDocument(doc);
      }
      const graph = captureGraph();
      if (!session) prepareCopy(graph, base, runtime);
      return serializeGraph(graph);
    };
    try {
      if (session) {
        const permission = session.handle.requestPermission({ mode: 'readwrite' });
        const output=source();
        trackDraft();
        writing.current=journal.current?.working??null;
        saveState.current='saving';render();
        if(!await session.save(output, permission) && !conflict.current)saveState.current='error';
      } else {
        const name = importedName ?? decodeURIComponent(new URL(initialBase).pathname.split('/').pop() || '思维导图.html');
        const suggestedName = copy ? name.replace(/\.html?$/i,'-副本.html') : name;
        if (!picker) {
          downloadHTML(suggestedName, source());
          setDownloadNotice('已请求下载 ' + suggestedName + '，请在浏览器下载列表中确认。原文件未自动更新。');
          return;
        }
        await saveTemporaryGraph({ active, source, prepare: prepareLocal,
          pick: () => picker.call(window, { suggestedName,
            types: [{ description: 'MindMap HTML', accept: { 'text/html': ['.html', '.htm'] } }] }),
          saved: handle => {
            if (new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) history.replaceState(null, '', initialBase);
            forceRefresh(handle, 'saved');
          },
        });
      }
    }
    catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') {
        if(!copy)saveState.current='error';
        warn(errorText(error));
      }
    }
    finally {
      writing.current=null;state.current.busy = false; if (state.current.alive) render();
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing||event.defaultPrevented) return;
      if (resize.active() && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')) {
        event.preventDefault(); return;
      }
      if (state.current.graph&&!state.current.busy&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f') {
        event.preventDefault();openSearch();return;
      }
      if (state.current.book) {
        const inWorkspace = event.target instanceof Element && event.target.closest('.mm-workspace');
        const key=(event.metaKey || event.ctrlKey) && event.key.toLowerCase();
        if(state.current.reading){
          if(key==='z'||key==='s'||key==='d')event.preventDefault();
          return;
        }
        if (key==='s') {
          event.preventDefault();
          if (inWorkspace && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          void save(); return;
        }
        if (key==='z' && inWorkspace && event.target instanceof HTMLElement &&
            (event.target.matches('input,textarea') || event.target.isContentEditable)) return;
        if (key==='z' && !state.current.graph)return;
        if (key==='z' && !event.shiftKey && !state.current.history.length) {
          event.preventDefault(); undoDocument(); return;
        }
        if (!state.current.graph || inWorkspace) return;
      }
      if (event.key === 'Tab' && !event.defaultPrevented && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const { graph, focus, busy } = state.current, target = event.target;
        if (!graph || !focus || busy || menuRef.current || composing.current || connectionRef.current ||
          dragRef.current?.dragging() || canvasRef.current?.matches('[data-panning], [data-reconnecting], [data-marquee]')) return;
        if (target !== document.body && target !== canvasRef.current &&
          (!(target instanceof Element) || target.closest('[data-node-id]')?.getAttribute('data-node-id') !== focus)) return;
        event.preventDefault();
        if (!event.repeat) extendNode(graph, focus);
        return;
      }
      if (menuRef.current) {
        if (event.key === 'Delete' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd')) { event.preventDefault(); return; }
        if ((event.metaKey || event.ctrlKey) && ['z', 's'].includes(event.key.toLowerCase())) closeMenu();
      }
      const duplicating = objectShortcut(event)==='copy';
      if (duplicating && (selectionRef.current.size||state.current.focus)) {
        event.preventDefault();
        if (!event.repeat && !dragRef.current?.dragging() && !canvasRef.current?.hasAttribute('data-marquee')) {
          if(selectionRef.current.size)duplicateTargets(selectionRef.current,true);
          else duplicateTargets(new Set([state.current.focus!]),false);
        }
        return;
      }
      if (objectShortcut(event)==='delete') {
        event.preventDefault();
        if (event.repeat || dragRef.current?.dragging() || canvasRef.current?.hasAttribute('data-marquee')) return;
        if (selectionRef.current.size) { removeTargets(selectionRef.current); return; }
        const id = state.current.focus ?? selectedEdgeRef.current;
        if (id) removeTarget({ kind: state.current.focus ? 'node' : 'edge', id });
        return;
      }
      if (event.key === 'Escape' && connectionRef.current) { event.preventDefault(); updateConnection(null); return; }
      if (event.key === 'Escape' && edgeDraft.current) { event.preventDefault(); finishEdgeEditing(); return; }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); if (event.shiftKey) return;
        if (connectionRef.current) { updateConnection(null); return; }
        if (dragRef.current?.cancel()) return;
        if (panRef.current?.cancel() || marqueeRef.current?.cancel()) return;
        const s = state.current;
        pendingLayoutUndo.current = null;
        let item: Undo | undefined;
        while ((item = s.history.pop())) {
          if (item.kind === 'navigate') {
            if (item.query === query) setLocated(item.previousHit);
            if (item.float && expandedRef.current.has(item.float.id)) floatingOffsets.current.set(item.float.id, item.float.offset);
            updateView(item.previous); render(); break;
          }
          if (item.kind === 'view') { updateView(item.previous); break; }
          if (!s.graph) break;
          if (item.kind === 'default-direction') {
            if (item.previous) s.graph.defaultDirection = item.previous;
            else delete s.graph.defaultDirection;
            render(); break;
          }
          if (item.kind === 'selection') {
            finish(); updateEdgeSelection(null);
            const previous = item.previous;
            updateSelection(new Set(s.graph.nodes.filter(n => previous.has(n.id)).map(n => n.id)));
            break;
          }
          if (item.kind === 'group-move') {
            const boxes = bounds(), ids = new Set(item.changes.map(c => c.id));
            const members: Bounds[] = [];
            for (const change of item.changes) {
              const current = boxes.get(change.id);
              if (current && current.x === change.after.x && current.y === change.after.y)
                members.push({ ...current, ...change.before });
            }
            if (members.length !== ids.size) continue;
            const obstacles = [...boxes].filter(([id]) => !ids.has(id)).map(([, box]) => box);
            const safe = freeGroupDelta({ x: 0, y: 0 }, members, obstacles);
            if (safe.x || safe.y) continue;
            restoreRelocations(s.graph.nodes, item.changes);
            if (item.ports) portLayout.current.restore(item.ports);
            render(); break;
          }
          if (item.kind === 'delete') {
            if (!restoreDeletedNodes(s.graph, item.removed, s.deleted)) continue;
            for (const [id, ui] of item.ui) {
              if (ui.draft) suspendedDrafts.current.set(id, structuredClone(ui.draft));
              if (ui.expanded && ui.footprint) {
                expandedRef.current = new Set([...expandedRef.current, id]); setExpanded(expandedRef.current);
                expandedFootprints.current.set(id, ui.footprint);
                floatingOffsets.current.set(id, ui.offset ?? { x: 0, y: 0 });
              }
            }
            if (!s.focus && !selectedEdgeRef.current) updateSelection(new Set([...selectionRef.current, ...item.members]));
            if (item.ports) portLayout.current.restore(new Map([...portLayout.current.snapshot(), ...item.ports]));
            render(); break;
          }
          if (item.kind === 'copy') {
            const removed = deleteNodes(s.graph, item.copies);
            if (!removed.nodes.length) continue;
            clearRemovedUI(undefined, removed.edges.map(e => e.edge.id));
            for (const node of removed.nodes) clearRemovedUI(node.value.id, []);
            const previous = item.previousSelection;
            if (previous && !s.focus && !selectedEdgeRef.current)
              updateSelection(new Set(s.graph.nodes.filter(n => previous.has(n.id)).map(n => n.id)));
            restoreRelocations(s.graph.nodes, item.relocations ?? []); render(); break;
          }
          if (s.deleted.has(item.id)) continue;
          if (item.kind === 'reconnect' || item.kind === 'direction') {
            const restored = item.kind === 'reconnect' ? undoReconnect(s.graph, item.id, item.change)
              : undoDirection(s.graph, item.id, item.change);
            if (!restored) continue;
            if (item.ports) portLayout.current.restore(new Map([...portLayout.current.snapshot(), ...item.ports]));
            render(); break;
          }
          if (item.kind === 'edge-create' || item.kind === 'edge-kind' || item.kind === 'edge-label') {
            const found = s.graph && findEdge(s.graph, item.id);
            if (!found) continue;
            if (item.kind === 'edge-label') {
              found.edge.label = item.previous;
              if (edgeDraft.current?.id === item.id) { edgeDraft.current.value = item.previous; edgeDraft.current.composing = false; }
            }
            else if (item.kind === 'edge-kind') found.edge.kind = item.previous;
            else {
              const edgeId = item.id;
              found.source.edges = found.source.edges.filter(edge => edge.id !== edgeId);
              if (selectedEdgeRef.current === item.id) updateEdgeSelection(null);
            }
            render(); break;
          }
          const edit = item;
          const node = s.graph?.nodes.find(n => n.id === edit.id);
          if (!node || s.deleted.has(edit.id)) continue;
          if (edit.kind === 'create') {
            const removed = deleteObject(s.graph, { kind: 'node', id: node.id })!;
            clearRemovedUI(node.id, removed.edges.map(e => e.edge.id));
            if (edit.previousView) updateView(edit.previousView);
            restoreRelocations(s.graph!.nodes, edit.relocations ?? []); render(); break;
          }
          if (edit.kind === 'size') {
            node.x = edit.previous.x; node.y = edit.previous.y;
            if (edit.previous.size) node.size = edit.previous.size;
            else delete node.size;
            layoutAnchor.current = node.id;
            if (edit.ports) portLayout.current.restore(edit.ports);
            restoreRelocations(s.graph.nodes, edit.relocations ?? []); render(); break;
          }
          if (edit.kind === 'shape') {
            node.shape = edit.previous; layoutAnchor.current = node.id;
            restoreRelocations(s.graph!.nodes, edit.relocations ?? []); render(); break;
          }
          if (edit.kind === 'expand') {
            const next = new Set(expandedRef.current);
            if (edit.previous) { next.add(node.id); expandedFootprints.current.set(node.id, edit.footprint); floatingOffsets.current.set(node.id, edit.offset); }
            else { next.delete(node.id); expandedFootprints.current.delete(node.id); floatingOffsets.current.delete(node.id); }
            expandedRef.current = next; setExpanded(next);
            layoutAnchor.current = node.id;
            restoreRelocations(s.graph!.nodes, edit.relocations ?? []);
            render(); break;
          }
          if (edit.kind === 'float') {
            floatingOffsets.current.set(node.id, edit.previous);
            if (edit.ports) portLayout.current.restore(edit.ports);
            render(); break;
          }
          if (edit.kind === 'move') {
            const boxes = bounds(), size = boxes.get(node.id); boxes.delete(node.id);
            if (!size) continue;
            const safe = nearestFreePosition(edit.previous, size, [...boxes.values()]);
            // Later independent size changes must not make undo restore an overlapping layout.
            if (safe.x !== edit.previous.x || safe.y !== edit.previous.y) continue;
            Object.assign(node, edit.previous);
            if (edit.ports) portLayout.current.restore(edit.ports);
            render(); break;
          }
          const draft = s.focus === node.id ? s.draft : suspendedDrafts.current.get(node.id)
            ?? { title: node.title, card: node.card, notes: node.notes };
          if (draft) draft[edit.field] = edit.previous;
          if (s.focus !== node.id && draft) suspendedDrafts.current.set(node.id, draft);
          if (edit.field !== 'title' || edit.previous.trim()) node[edit.field] = edit.previous;
          restoreRelocations(s.graph!.nodes, edit.relocations ?? []);
          render(); break;
        }
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  const previewFrame = resize.preview;
  const visibleNodes = previewFrame ? graph?.nodes.map(n => n.id === previewFrame.id ? { ...n, ...previewFrame } : n) : graph?.nodes;
  const nodeById = new Map(visibleNodes?.map(n => [n.id, n]));
  const displaySize = (id: string) => previewFrame?.id === id ? previewFrame.size : baseSizes.current.get(id);
  const curves = graph && bezierLayout(graph);
  const selectedLine = graph ? findEdge(graph, selectedEdgeId)?.edge.kind : undefined;
  const directionOptions = (id: string | null): DirectionOptions | undefined => {
    if (!graph?.format) return;
    const found = id && findEdge(graph, id);
    if (!found) return { value: graph.defaultDirection ?? 'directed' };
    return { value: found.edge.direction!, ends: [found.source.title, nodeById.get(found.edge.target)!.title] };
  };
  const visualPosition = (node: GraphNode) => {
    const size = sizesRef.current.get(node.id);
    return expanded.has(node.id) && size
      ? floatingCardPosition(size, viewport, view, viewport.topClearance, floatingOffsets.current.get(node.id)) : node;
  };
  const hits = searchGraph(graph, query);
  const currentIndex = hits.findIndex(hit => hit.id === located);
  const currentHit = hits[currentIndex];
  useEffect(() => {
    if (located && currentIndex < 0) setLocated(null);
  }, [located, currentIndex]);
  const endNavigationFocus = () => {
    if (selectionRef.current.size || state.current.focus || selectedEdgeRef.current || connectionRef.current || menuRef.current) {
      flushSync(clearCanvasSelection);
    }
  };
  const openSearch = () => {
    endNavigationFocus();
    if (!query) flushSync(() => setQuery({ ...emptyQuery }));
    searchInput.current?.focus();
  };
  const navigate = (step?: -1 | 1) => {
    const model = state.current.graph, canvas = canvasRef.current;
    if (!model || !canvas || state.current.busy) return;
    endNavigationFocus();
    const hit = step && nextResult(searchGraph(model, query), located, step);
    if (step && !hit) return;
    const previous = viewRef.current, area = readingViewport();
    const center = { x: (area.width + area.leftClearance) / 2, y: (area.height + area.topClearance) / 2 };
    const undo: Undo = { kind: 'navigate', previous, query, previousHit: currentHit?.id ?? null };
    let point: Position = { x: 0, y: 0 };
    if (hit?.kind === 'node') {
      const element = canvas.querySelector<HTMLElement>(`article[data-node-id="${CSS.escape(hit.id)}"]`);
      if (!element) return;
      const rect = element.getBoundingClientRect(), origin = canvas.getBoundingClientRect();
      if (expandedRef.current.has(hit.id)) {
        // Reading floats are pinned to the viewport. Center the float without panning the graph underneath.
        undo.float = { id: hit.id, offset: floatingOffsets.current.get(hit.id) ?? { x: 0, y: 0 } };
        const offset = {
          x: (center.x - rect.width / 2 - Math.max(area.leftClearance, (area.width - rect.width) / 2)) / previous.scale,
          y: (center.y - rect.height / 2 - Math.max(16, area.topClearance, (area.height - rect.height) / 2)) / previous.scale,
        };
        if (located === hit.id && offset.x === undo.float.offset.x && offset.y === undo.float.offset.y) return;
        floatingOffsets.current.set(hit.id, offset);
        state.current.history.push(undo); setLocated(hit.id); render(); return;
      }
      point = screenToGraph({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        { x: origin.left, y: origin.top }, previous);
    } else if (hit) {
      const edge = canvas.querySelector(`g.edge[data-edge-id="${CSS.escape(hit.id)}"]`);
      const label = canvas.querySelector<SVGForeignObjectElement>(`[data-edge-id="${CSS.escape(hit.id)}"] .edge-label-host[visibility="visible"]`);
      if (label) {
        const b = label.getBBox();
        point = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      } else {
        const path = edge?.querySelector<SVGPathElement>('.edge-visible');
        if (!path) return;
        point = path.getPointAtLength(path.getTotalLength() / 2);
      }
    }
    const x = center.x - point.x * previous.scale, y = center.y - point.y * previous.scale;
    const id = hit?.id ?? null;
    if (id === undo.previousHit && Math.abs(x - previous.x) < 0.01 && Math.abs(y - previous.y) < 0.01) return;
    state.current.history.push(undo);
    setLocated(id); updateView({ ...previous, x, y });
  };
  const zoomPercent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumSignificantDigits: 3 }).format(view.scale);
  const book=state.current.book;
  const currentView=book&&activeView(book.current);
  const colors=projectedStyles(currentView?.colors,state.current.copies);
  const fixedNodeCount=graph && colors ? graph.nodes.filter(n=>colors[n.id]).length +
    (currentView?.exclude?.filter(id=>colors[id]).length??0) : 0;
  const slots=graph && currentView?.kind==='nodeGraph'
    ? nodeThemeSlots(graph,{...currentView,themeSlots:projectedStyles(currentView.themeSlots,state.current.copies)}) : undefined;
  const graphTheme=graph&&currentView&&book?selectedTheme(book.current,currentView):undefined;
  const graphPalette=graphTheme?.base;
  const nature=isNature(graphPalette);
  const pets=graphPalette==='pets';
  const edgeInk=graphTheme&&(graphTheme.id!==graphTheme.base||graphTheme.version!=='1.0.0')
    ? (index:number)=>graphTheme.colors[index]??edgeColor(index)
    : nature ? (index:number)=>natureEdgeColor(graphPalette,index)
    : pets?petEdgeColor:graphPalette==='miami-night'?nightEdgeColor:edgeColor;
  const gridSize=pets||nature?Math.max(18,24*view.scale):24*view.scale;
  const reading=!!book&&state.current.reading;
  const issue=state.current.bindingIssue;
  const temporary = !!(graph || book) && !state.current.session && !issue;
  const linkOriginal = temporary && canLinkOriginal() ? () => void open(true) : undefined;
  const download = temporary && !linkOriginal && (!window.showSaveFilePicker ||
    location.protocol==='file:' && !state.current.importedName);
  const locked=conflict.current || !!issue && issue.reason!=='offline';
  const j=journal.current;
  const saveStatus=j && <DraftStatus key={conflictRequest} conflict={conflict.current} recovery={j.recovery}
    status={saveState.current??(uncommitted.current?'limited':j.status==='temporary'&&!temporary?'clean':j.status)}
    onRestore={restoreDraft} onDownload={()=>void save(true,true)}
    onDiscard={()=>void j.discardCandidate().catch(e=>warn(errorText(e)))}
    onReload={()=>void resolveConflict(false)} onResolve={()=>void resolveConflict(true)}/>;
  const menuTarget = menu?.target;
  const labelObstacles = visibleNodes?.flatMap(node => {
    const size = displaySize(node.id); return size ? [{ x: node.x, y: node.y, ...size }] : [];
  }) ?? [];
  const menuNode = menuTarget?.kind === 'node' ? graph?.nodes.find(n => n.id === menuTarget.id) : undefined;
  const menuEdge = menuTarget?.kind === 'edge' && graph ? findEdge(graph, menuTarget.id)?.edge : undefined;
  return <>
    {grantSave && linkOriginal && <OriginalAccess onCancel={()=>setGrantSave(false)}
      onGrant={file=>{setGrantSave(false);void open(true,true,file)}}/>}
    {downloadNotice && <div className="download-notice" role="status">{downloadNotice}</div>}
    {issue && <aside className="binding-problem" role="alert" data-binding={issue.reason}>
      <div><strong>{issue.reason==='changed'?'原文件已变化':issue.reason==='expired'?'原文件绑定已失效':'未连接到原文件'}</strong>
        <span>{graph||book?'草稿保留在本页，尚未写回。':'暂无连接，请重试或重新打开文件。'}</span>
      </div>
      <div>
        {!locked && <button type="button" disabled={state.current.busy} onClick={()=>void retryBinding()}>重试连接</button>}
        {(graph||book)&&<button type="button" disabled={state.current.busy||reading} onClick={()=>void save(true)}>{window.showSaveFilePicker?'保存副本…':'下载副本'}</button>}
      </div>
    </aside>}
    {book && <Workspace doc={book.current} base={state.current.base} apply={applyDocument} reading={reading} fixedNodeCount={fixedNodeCount}
      saveStatus={saveStatus} saveBlocked={conflict.current}
      onPreview={next=>{inlinePreview.current=next;trackDraft();render()}}
      allowEmbedNavigation={hostedStandalone && window.parent!==window && temporary && !state.current.importedName && !liveHandle}
      onReading={next=>{
        if(next&&!prepareDocument())return;
        clearCanvasSelection();
        state.current.reading=next;
        if(state.current.graph)projectDocument();
        else render();
      }}
      onCopy={()=>void save(true,true)} onExport={()=>void exportHTML()}
      onSave={()=>void save()} onOpen={()=>void open()} onLinkOriginal={linkOriginal} busy={state.current.busy}
      canUndo={book.canUndo || !!state.current.history.length} manuallyMoved={state.current.history.some(movedNodes)}
      onUndo={()=>{if(state.current.graph)window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true}));else undoDocument()}}
      error={warnings.at(-1)} onError={message=>setWarnings(message?[message]:[])} temporary={temporary} download={download}
      bindingIssue={issue?.reason} />}
    <div className={book ? 'mm-node-graph' : undefined} data-palette={graphPalette} style={themeStyle(graphTheme)} data-nature={nature||undefined}
      data-flat={isFlatPalette(graphPalette)||undefined}
      data-reading={reading||undefined} hidden={!!book && !graph}>
    <Toolbar onExport={book?undefined:()=>void exportHTML()} contextMenuOpen={!!menu} enabled={!!graph && !state.current.busy} saveLocked={locked} download={download} selectedShape={graph?.nodes.find(n => n.id === focus)?.shape}
      direction={directionOptions(selectedEdgeId)} onDirection={chooseDirection}
      selectedLine={selectedLine} drawingLine={connection ? { kind: connection.kind, hasStart: !!connection.start } : undefined}
      onOpen={() => void open()} onSave={() => void save()} onShape={chooseShape} onLine={chooseLine} />
    <div className="viewport-tools">
      {!book&&saveStatus}
      <div className="navigation-tools">
      <label className="zoom-control">
        <span>缩放</span>
        <input type="range" aria-label="画布缩放" min={minimumZoom.current * 100} max={MAX_ZOOM * 100} step="any"
          value={view.scale * 100} aria-valuetext={zoomPercent} disabled={!graph || state.current.busy}
          onPointerDown={() => { sliderDragging.current = true; zoomGesture.current = null; }}
          onPointerUp={() => { sliderDragging.current = false; }} onPointerCancel={() => { sliderDragging.current = false; }}
          onBlur={() => { sliderDragging.current = false; }}
          onChange={event => {
            const value = event.currentTarget.valueAsNumber;
            zoomAt(value <= minimumZoom.current * 100 ? minimumZoom.current : Math.max(1, Math.round(value)) / 100,
              { x: (viewport.width + viewport.leftClearance) / 2, y: (viewport.height + viewport.topClearance) / 2 }, 'slider');
          }} />
        <span className="zoom-value" aria-hidden="true">{zoomPercent}</span>
      </label>
      <button type="button" disabled={!graph || state.current.busy} onClick={() => navigate()}>回到原点</button>
      <button type="button" ref={searchButton} aria-expanded={!!query} disabled={!graph || state.current.busy} onClick={openSearch}>查找</button>
      </div>
      {!book && (temporary || warnings.length > 0) && <aside className="warnings" aria-label="警告栏" role="status">
        {temporary && <div>{download?'保存或按 Ctrl+S 会下载 HTML 副本，原文件不会自动更新。':linkOriginal?
          '首次保存需要授权写入原文件。':'这是一个临时图，需要选定一个位置保存。'}</div>}
        {linkOriginal && <button type="button" className="link-original" disabled={state.current.busy}
          onClick={linkOriginal} title="选择当前 HTML，启用原地保存和外部修改自动刷新">关联原文件</button>}
        {warnings.map((w, i) => <div key={i}>{w}</div>)}
      </aside>}
      {query && <SearchBar query={query} count={hits.length} index={currentIndex} inputRef={searchInput}
        onActivate={endNavigationFocus} onChange={next => { setQuery(next); setLocated(null); }}
        onClose={() => { setQuery(null); setLocated(null); searchButton.current?.focus(); }} onLocate={navigate} />}
    </div>
    {menu && (menu.target.kind === 'canvas' || menuNode || menuEdge) && <ContextMenu key={menu.serial} target={menu.target} x={menu.x} y={menu.y}
      nodeGraph={book?{hidden:!!activeView(book.current).exclude?.length}:undefined}
      color={book&&menuNode?colors?.[menuNode.id]??null:undefined}
      direction={menuEdge && directionOptions(menuEdge.id)}
      shape={menuNode?.shape} size={menuNode?.size} line={menuEdge?.kind} expanded={!!menuNode && expanded.has(menuNode.id)}
      canCopy={!!menuNode && !composing.current && !!copyContent(menuNode, state.current.focus === menuNode.id ? state.current.draft : suspendedDrafts.current.get(menuNode.id))}
      onAction={action => performContextAction(menu, action)} onClose={closeMenu} />}
    {hold && <HoldProgress key={hold.startedAt} {...hold} />}
    <section ref={canvasRef} className="canvas" aria-label="图画布" data-connecting={connection ? '' : undefined}
      onPointerDownCapture={event => {
        if ((event.button === 2 || (event.button === 0 && event.ctrlKey)) && contextTarget(event.target instanceof Element ? event.target : null)) event.preventDefault();
      }}
      onContextMenu={showContextMenu}
      onCompositionStartCapture={() => { composing.current = true; }} onCompositionEndCapture={() => { composing.current = false; }}
      style={{ backgroundSize: `${gridSize}px ${gridSize}px`, backgroundPosition: `${view.x}px ${view.y}px` }}>
      {graph && pets && <PetRoom/>}
      {marquee && <div className="node-marquee" aria-hidden="true" style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }} />}
      <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, visibility: fitAfterMeasure.current ? 'hidden' : 'visible' }}>
        <svg className="edges" aria-label="图连线"><defs>
          {[...new Set([0, ...edgeColors.values()])].map(color => <marker key={color} id={`mm-arrow-${color}`} viewBox="0 0 8 8" markerWidth={ARROW_SIZE} markerHeight={ARROW_SIZE} refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
            <path d="M0,0 L8,4 L0,8" fill={edgeInk(color)} />
          </marker>)}
        </defs>
          {graph && visibleNodes?.flatMap(owner => owner.edges.map(e => {
            const preview = endpointPreview?.edgeId === e.id ? endpointPreview : null;
            const n = preview?.side === 'start' ? nodeById.get(preview.nodeId) ?? owner : owner;
            const target = nodeById.get(preview?.side === 'end' ? preview.nodeId : e.target); if (!target) return null;
            const sourceSize = displaySize(n.id), targetSize = displaySize(target.id);
            if (!sourceSize || !targetSize) return null;
            const ports = portLayout.current.get(e.id), startPort = ports?.start ?? e.start, endPort = ports?.end ?? e.end;
            const sp = preview?.side === 'start' ? preview.point : e.fixedStart && startPort ?
              fixedOutlinePort(sourceSize, n.shape, startPort) : startPort && nearestNodePort(sourceSize, n.shape, { x: startPort[0] * sourceSize.width, y: startPort[1] * sourceSize.height });
            const ep = preview?.side === 'end' ? preview.point : e.fixedEnd && endPort ?
              fixedOutlinePort(targetSize, target.shape, endPort) : endPort && nearestNodePort(targetSize, target.shape, { x: endPort[0] * targetSize.width, y: endPort[1] * targetSize.height });
            const start = sp ? { x: sp[0] * sourceSize.width, y: sp[1] * sourceSize.height } : nodeSidePort(sourceSize, n.shape, true);
            const end = ep ? { x: ep[0] * targetSize.width, y: ep[1] * targetSize.height } : nodeSidePort(targetSize, target.shape, false);
            const x1 = n.x + start.x, y1 = n.y + start.y;
            const x2 = target.x + end.x, y2 = target.y + end.y;
            const path = edgePath(e.kind, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: n.x, y: n.y, ...sourceSize }, { x: target.x, y: target.y, ...targetSize }, n.id === target.id, curves?.lanes.get(e.id) ?? 0, ports?.outsideLane, curves?.mixed.has(e.id));
            const selected = selectedEdgeId === e.id;
            return <React.Fragment key={e.id}><EdgeView id={e.id} kind={e.kind} direction={e.direction} labelLayer={labelLayer} path={path} color={edgeColors.get(e.id) ?? 0} edgeInk={edgeInk}
              title={`连线 ${n.title} ${e.direction === 'undirected' ? '与' : '→'} ${target.title}，双击或按 F2 编辑说明`}
              scale={view.scale} selected={selected} located={currentHit?.id === e.id} editing={edgeDraft.current?.id === e.id}
              value={edgeDraft.current?.id === e.id ? edgeDraft.current.value : e.label}
              layout={labelLayout.current} obstacles={labelObstacles}
              onSelect={() => {if(!reading)selectEdge(e.id)}} onEdit={() => {if(!reading)beginEdgeEditing(e.id)}} onChange={value => editEdgeText(e.id, value)}
              onComposition={(active, value) => composeEdgeText(e.id, active, value)} onReveal={revealBounds} />
              {selected && canvasRef.current && !state.current.busy &&
                <EdgeEndpoints undirected={e.direction === 'undirected'} canvas={canvasRef.current} edgeId={e.id} start={{ x: x1, y: y1 }} end={{ x: x2, y: y2 }}
                  onPreview={setEndpointPreview} onDrop={(side, target) => dropEndpoint(graph, e.id, side, target)} />}
            </React.Fragment>;
          }))}
          <g ref={setLabelLayer} className="edge-label-layer" />
        </svg>
        {visibleNodes?.map((node,nodeIndex) => {
          const isExpanded = expanded.has(node.id), editing = focus === node.id;
          const connectionStart = connection?.start?.nodeId === node.id;
          const draft = editing ? state.current.draft : null;
          const position = visualPosition(node);
          const reader = isExpanded ? readerLimits(viewport, view.scale) : undefined;
          const fieldView = (field: Field) => <div key={field} className={`field ${field}`}>
            {editing && draft ? <AutoTextarea expanded={isExpanded} aria-label={`${node.id} ${field}`} value={draft[field]}
              onChange={event => edit(node.id, field, event.target.value)}
              onPaste={event => {
                event.preventDefault(); const input = event.currentTarget;
                const before = input.value.slice(0, input.selectionStart), after = input.value.slice(input.selectionEnd);
                const pasted = truncate(event.clipboardData.getData('text/plain'), LIMITS[field] - length(before + after));
                edit(node.id, field, before + pasted + after);
                requestAnimationFrame(() => input.setSelectionRange(before.length + pasted.length, before.length + pasted.length));
              }} /> : <NodePreview images={book?.current.images} source={node[field]} hideImages={field === 'title' && !isExpanded} base={state.current.base} />}
          </div>;
          const shaped = !isExpanded && ['diamond', 'parallelogram', 'circle'].includes(node.shape);
          const size = !isExpanded ? node.size : undefined;
          const sizing = editing && editingPreview.current ? editingPreview.current : node;
          const footprint = expandedFootprints.current.get(node.id);
          const customColor = colors && Object.hasOwn(colors,node.id) ? colors[node.id] : undefined;
          const slot = !customColor && slots && Object.hasOwn(slots,node.id) ? slots[node.id] : undefined;
          return <React.Fragment key={node.id}>
            {isExpanded && footprint && <div aria-hidden="true" className="node-footprint" data-footprint-id={node.id}
              data-shape={node.shape} style={{ left: node.x, top: node.y, ...footprint }} />}
            <article data-node-id={node.id} data-selected={selection.has(node.id) ? '' : undefined} data-shape={node.shape} data-located={currentHit?.id === node.id ? '' : undefined} data-source-x={node.x} data-source-y={node.y}
            data-custom-color={customColor} data-theme-slot={slot}
            data-sized={size ? '' : undefined} data-size-locked={size?.locked} data-ratio={size?.ratio}
            data-compact={size && !shaped && size.height < 112 ? '' : undefined}
            data-resizing={previewFrame?.id === node.id ? '' : undefined}
            data-connection-start={connectionStart ? '' : undefined} className={`node ${shaped ? 'shaped' : ''} ${editing ? 'focused' : ''} ${isExpanded ? 'expanded' : ''}`}
            aria-label={`节点 ${node.id}${connectionStart ? (connection?.direction === 'undirected' ? '，已选为连线端点' : '，已选为连线起点') : ''}`} style={{ left: position.x, top: position.y,
              ...(shaped ? shapeLayoutStyle(node.shape, size) : {}),
              ...(size ? { width: size.width, height: size.height, minWidth: 0, maxWidth: 'none', aspectRatio: 'auto' } : {}),
              ...(customColor ? {'--node-color':customColor} :
                slot !== undefined ? {'--node-theme-color':graphTheme?.colors[slot]} : {}),
              ...(reader ? { ...reader, '--reader-height': `${reader.maxHeight}px`,
                // The floating reader keeps screen-space type sizes inside the scaled world.
                '--card-title-size': `${26 / view.scale}px`, '--card-text-size': `${18 / view.scale}px` } : {}) }}
            onClick={event => {
              if (reading || event.button !== 0 || (event.ctrlKey||event.metaKey)&&event.target instanceof Element&&event.target.closest('a[href]')) return;
              if (connectionRef.current) { event.preventDefault(); event.stopPropagation(); pickEndpoint(node, event); }
              else if (isSelectionToggle(event)) {
                event.preventDefault(); finish(); updateEdgeSelection(null);
                if (state.current.graph?.nodes.some(n => n.id === node.id))
                  updateSelection(toggleSelection(selectionRef.current,node.id),true);
              } else if (!selectionRef.current.has(node.id)) select(node);
            }}>
            {!size && !isExpanded && <div className="node-sizing" aria-hidden="true">
              {(['title', 'card'] as const).map(field => <div key={field} className={`field ${field}`}>
                <NodePreview images={book?.current.images} source={sizing[field]} hideImages={field === 'title'} base={state.current.base} />
              </div>)}
            </div>}
            {shaped && <NodeOutline shape={node.shape} />}
            {pets&&<PetFrame index={nodeIndex}/>}
            <div className="node-content">
            {isExpanded && <span className="shape-caption" aria-label={`收起形状：${NODE_SHAPES.find(s => s.value === node.shape)!.label}`}>
              <ShapeIcon shape={node.shape} />{NODE_SHAPES.find(s => s.value === node.shape)!.label}
            </span>}
            <button className="expand" aria-label={isExpanded ? '收起节点' : '展开节点'} onClick={event => {
              if (!isSelectionToggle(event) && event.button === 0 && !connectionRef.current) { event.stopPropagation(); toggleExpanded(node,!reading); }
            }}>
              <ExpandIcon/>
            </button>
            <div className="node-heading">{fieldView('title')}</div>
            <div className="node-body">
              {fieldView('card')}
              {isExpanded && (node.notes || editing) ? fieldView('notes') : null}
            </div>
            </div>
            {!isExpanded && !reading && !size?.locked && !connection && !state.current.busy && resize.controls(node, view.scale)}
          </article></React.Fragment>;
        })}
      </div>
    </section>
    </div>
  </>;
}
function FileHost() {
  const [session, setSession] = useState({ epoch: 0, handle: null as SessionHandle | null, base: initialBase as string | null,saved:false });
  return <App key={session.epoch} liveHandle={session.handle} sessionBase={session.base}
    justSaved={session.saved} reload={(handle, base,saved) => setSession(previous => ({ epoch: previous.epoch + 1, handle, base,saved }))} />;
}
// Complete the file handoff before accepting input in either editor.
void openRegisteredFile(bootSource).then(opened=>{
  if(!opened)createRoot(host).render(<FileHost />);
});
