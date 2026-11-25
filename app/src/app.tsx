import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { parseGraph, serializeGraph, finishNode, LIMITS, MAX_ZOOM, RELEASE, length, normalize, truncate, type Edge, type Graph, type GraphNode, type Field, type Shape } from './model.ts';
import { FileSession, FileReadError, readSnapshot, type FileHandle, type SessionHandle, type Snapshot } from './file-session.ts';
import { prepareHandle, recall } from './handles.ts';
import { preboundFile } from './prebound-file.ts';
import { resumeFile } from './resume-file.ts';
import { saveTemporaryGraph } from './first-save.ts';
import { bindCanvasPan, type View } from './canvas-pan.ts';
import { bindNodeDrag, type ScreenPoint } from './node-drag.ts';
import { nearestFreePosition, positionAtCenter, screenToGraph, type Bounds, type Position, type Size } from './node-position.ts';
import { HoldProgress, type HoldProgressState } from './hold-progress.tsx';
import { AutoTextarea } from './auto-textarea.tsx';
import { Toolbar, NodeOutline, ShapeIcon } from './toolbar.tsx';
import { ContextMenu, contextTarget, type ContextAction, type ContextTarget } from './context-menu.tsx';
import { changeNodeShape, copyContent, copyNode, deleteObject, objectExists, restoreDeletedObject, undoCopy, type CopiedNode, type DeletedObject, type ObjectTarget } from './object-commands.ts';
import { chooseNodeShape, createNode, NODE_SHAPES, nodeSidePort } from './node-tools.ts';
import { changeEdgeKind, connectEndpoint, edgePath, findEdge, nearestNodePort, type ConnectionDraft } from './edge-tools.ts';
import { AutomaticPorts, graphWithAutomaticPorts, type NodeGeometry, type PortSnapshot } from './automatic-ports.ts';
import { shapeLayoutStyle } from './shape-layout.ts';
import { bezierLanes } from './bezier-routing.ts';
import { changeEdgeLabel, EdgeLabelLayout } from './edge-label.ts';
import { EdgeView } from './edge-view.tsx';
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
const bootSource = '<!doctype html>\n' + document.documentElement.outerHTML;
const initialBase = location.href.split('#')[0];
const host = document.createElement('main');
host.id = 'mindmap-editor';
document.body.append(host);
document.querySelectorAll('section.map').forEach(el => el.setAttribute('hidden', ''));
const log = (event: string, details: object = {}) => console.info('[mindmap]', JSON.stringify({ event, at: new Date().toISOString(), release: RELEASE, ...details }));
const imageWarning = '图片无法显示：此处应有一张图片，但资源已失效或无法加载。';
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

function ImagePreview({ src, alt }: { src?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return failed || !src ? <span className="image-warning">{imageWarning}</span> : <img src={src} alt={alt ?? ''} onError={() => setFailed(true)} />;
}
function Preview({ source, hideImages, base }: { source: string; hideImages: boolean; base: string | null }) {
  return <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}
    components={{ img: ({ src, alt }) => {
      if (hideImages) return null;
      let resolved: string | undefined;
      try { resolved = /^(https?:|data:image\/)/i.test(src ?? '') ? src : base ? new URL(src ?? '', base).href : undefined; } catch { /* Fixed failure preview. */ }
      return <ImagePreview src={resolved} alt={alt} />;
    } }}>{source}</Markdown>;
}

type Draft = Pick<GraphNode, Field>;
type MenuRequest = { target: ContextTarget; graph: Graph; x: number; y: number; creationCenter: Position; serial: number };
type DeletedUI = { draft?: Draft; expanded: boolean; footprint?: Size; offset?: Position };
type CreationPlacement = { center: Position } | { leftMiddle: Position; sourceId: string };
const NEW_NODE_GAP_RATIO = 0.05;
type Undo = ({ kind: 'text'; id: string; field: Field; previous: string } | { kind: 'view'; previous: View }
  | { kind: 'move'; id: string; previous: Position } | { kind: 'float'; id: string; previous: Position }
  | { kind: 'shape'; id: string; previous: Shape } | { kind: 'create'; id: string; previousView?: View }
  | { kind: 'delete'; id: string; removed: DeletedObject; ui?: DeletedUI } | { kind: 'copy'; id: string; copied: CopiedNode }
  | { kind: 'edge-create'; id: string } | { kind: 'edge-kind'; id: string; previous: Edge['kind'] }
  | { kind: 'edge-label'; id: string; previous: string }
  | { kind: 'expand'; id: string; previous: boolean; footprint: Size; offset: Position }) & { relocations?: Relocation[]; ports?: PortSnapshot };
function App({ liveHandle, sessionBase, reload }: { liveHandle: SessionHandle | null; sessionBase: string | null; reload: (handle: SessionHandle, base: string | null) => void }) {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const menuRef = React.useRef<MenuRequest | null>(null), menuSerial = React.useRef(0);
  const closeMenu = () => { menuRef.current = null; setMenu(null); };
  const suspendedDrafts = React.useRef(new Map<string, Draft>());
  const composing = React.useRef(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const selectedEdgeRef = React.useRef<string | null>(null);
  const edgeDraft = React.useRef<{ id: string; value: string; composing: boolean } | null>(null);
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
  const [nodeSizes, setNodeSizes] = useState<Map<string, Size>>(new Map());
  const sizesRef = React.useRef(nodeSizes);
  const fitAfterMeasure = React.useRef(false);
  const fittedViewport = React.useRef<Size | null>(null);
  const layoutAnchor = React.useRef<string | null>(null);
  const pendingLayoutUndo = React.useRef<Undo | null>(null);
  const pendingPlacement = React.useRef<({ id: string } & CreationPlacement) | null>(null);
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
  const dragOrigin = React.useRef<{ id: string; previous: Position; offset: Position; floating: boolean; ports: PortSnapshot } | null>(null);
  const updateView = (next: View) => { fittedViewport.current = null; if (menuRef.current) closeMenu(); viewRef.current = next; setView(next); };
  const state = React.useRef({ graph: null as Graph | null, draft: null as Draft | null, focus: null as string | null,
    history: [] as Undo[], deleted: new Set<string>(), session: null as FileSession | null,
    stopWatch: () => {}, base: sessionBase, busy: false, switching: 0, alive: true });
  const render = () => redraw(n => n + 1);
  const warn = (message: string) => setWarnings(existing => [...existing.filter(m => m !== message), message]);
  const zoomAt = (scale: number, anchor: Position, kind: 'wheel' | 'slider') => {
    const s = state.current;
    if (!s.graph || s.busy || dragRef.current?.dragging() || canvasRef.current?.hasAttribute('data-panning')) return;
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
    sliderDragging.current = false; zoomGesture.current = null;
    edgeDraft.current = null;
    labelLayout.current.clear();
    closeMenu(); suspendedDrafts.current.clear(); composing.current = false;
    dragRef.current?.cancel();
    panRef.current?.reset();
    state.current.draft = null; state.current.focus = null; state.current.history = [];
    state.current.deleted.clear(); setFocus(null);
    expandedRef.current = new Set(); setExpanded(expandedRef.current);
    pendingLayoutUndo.current = null; layoutAnchor.current = null; expandedFootprints.current.clear(); floatingOffsets.current.clear();
    pendingPlacement.current = null; pendingTitleFocus.current = null;
    portLayout.current.restore(new Map());
    updateEdgeSelection(null); updateConnection(null);
  };
  const forceRefresh = (handle: SessionHandle, reason: string) => {
    if (!state.current.alive) return;
    log('refresh', { reason });
    state.current.stopWatch(); state.current.session?.stop(); discard();
    state.current.alive = false; state.current.graph = null; setGraph(null);
    // Remount the complete editor session. Only the capability survives, never its data.
    // Navigating file:// then restoring a serialized handle can lose its browser grant.
    reload(handle, state.current.base);
  };
  const applySource = (source: string, base: string | null): Graph => {
    const parsed = parseGraph(source);
    if (!parsed.graph) throw new Error(parsed.diagnostics.map(d => d.message).join(' '));
    const model = parsed.graph;
    // Switching resources across releases is not implemented in this first file milestone.
    if (model.resources.scripts.some(url => !url.endsWith(`/runtime/${RELEASE}/app.js`) && !url.endsWith(`runtime/${RELEASE}/app.js`))) {
      throw new Error('此图引用其他运行资源版本，当前版本尚不能安全切换。原图未替换。');
    }
    discard(); state.current.graph = model; state.current.base = model.assetBase ?? base;
    fitAfterMeasure.current = true;
    sizesRef.current = new Map(); setNodeSizes(sizesRef.current);
    setWarnings(parsed.diagnostics.map(d => `${d.object} · ${d.field}：${d.message}`)); setGraph(model);
    log('loaded', { nodes: model.nodes.length, edges: model.nodes.reduce((n, node) => n + node.edges.length, 0), warnings: parsed.diagnostics.length });
    return model;
  };
  useLayoutEffect(() => {
    const model = state.current.graph, canvas = canvasRef.current;
    if (!model || !canvas) return;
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
    const changes = resolveMeasuredLayout(model.nodes, layoutSizes, layoutAnchor.current ?? state.current.focus);
    for (const change of changes) Object.assign(model.nodes.find(n => n.id === change.id)!, change.after);
    const undo = pendingLayoutUndo.current;
    if (undo && changes.length) undo.relocations = mergeRelocations(undo.relocations ?? [], changes);
    pendingLayoutUndo.current = null; layoutAnchor.current = null;
    if (changedSizes) setNodeSizes(measured);
    const portsChanged = portLayout.current.sync(model, connectionGeometry(model, measured, true), !!dragOrigin.current);
    if ((changes.length || portsChanged) && !changedSizes) render();
    const { width, height } = host.getBoundingClientRect();
    const lastFit = fittedViewport.current;
    // A queued tab can mount before its split pane has a layout. ResizeObserver
    // triggers another measurement when the pane opens. Respect later manual pans.
    if (width > 1 && height > 1 && (fitAfterMeasure.current ||
        (lastFit && (width !== lastFit.width || height !== lastFit.height)))) {
      fitAfterMeasure.current = false;
      const fitted = fitMeasuredNodes(model.nodes, layoutSizes, { width, height }, model.zoom);
      minimumZoom.current = Math.min(0.01, fitted.scale);
      updateView(fitted);
      fittedViewport.current = { width, height };
    }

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
    const observer = new ResizeObserver(() => {
      const next = readingViewport();
      if (next.width === viewport.width && next.height === viewport.height && next.topClearance === viewport.topClearance && next.leftClearance === viewport.leftClearance) return;
      flushSync(() => setViewport(next));
    });
    observer.observe(host);
    host.querySelectorAll('.toolbar, .viewport-tools').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [viewport]);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !graph) return;
    const observer = new ResizeObserver(() => {
      if (state.current.alive && state.current.graph === graph && !sameSizes(sizesRef.current, measureNodeSizes(canvas))) {
        // Image/font sizing is delivered before paint; settle positions and edges in that frame.
        flushSync(() => render());
      }
    });
    canvas.querySelectorAll('article[data-node-id]').forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [graph, graph?.nodes.length]);
  const attach = async (handle: SessionHandle, snapshot: Snapshot) => {
    state.current.stopWatch(); state.current.session?.stop();
    const session = new FileSession(handle, snapshot, reason => forceRefresh(handle, reason), error => {
      if (session.invalidated) { discard(); state.current.graph = null; setGraph(null); }
      warn(errorText(error)); log('file-error', errorDetails(error));
    });
    state.current.session = session;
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
    await session.check();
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
    const pan = bindCanvasPan(canvasRef.current!, {
      enabled: () => state.current.alive && !!state.current.graph && !state.current.busy && !menuRef.current && !dragRef.current?.dragging(),
      readView: () => viewRef.current,
      renderView: updateView,
      recordPan: previous => state.current.history.push({ kind: 'view', previous }),
    });
    panRef.current = pan;
    return () => { pan.destroy(); panRef.current = null; };
  }, []);
  useEffect(() => {
    const drag = bindNodeDrag(canvasRef.current!, {
      enabled: () => state.current.alive && !!state.current.graph && !state.current.busy && !menuRef.current && !connectionRef.current,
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
    const mayInitialize = () => !disposed && state.current.alive && !state.current.graph;
    void (async () => {
      try {
        const opening = liveHandle ?? preboundFile(location.href);
        const current = await resumeFile(opening, recall);
        if (!mayInitialize()) return;
        if (current) {
          applySource(current.snapshot.source, opening ? sessionBase : null);
          await attach(current.handle, current.snapshot);
        } else {
          applySource(bootSource, initialBase);
        }
      } catch (error) {
        if (!mayInitialize()) return;
        // The original entry HTML is a fallback only for a dead launch binding.
        // A later Open or Save may have switched this tab to a different file.
        if (!liveHandle && new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) {
          try { applySource(bootSource, initialBase); }
          catch (sourceError) { warn(errorText(sourceError)); }
        }
        warn(errorText(error)); log('startup-error', errorDetails(error));
      }
    })();
    return () => { disposed = true; state.current.stopWatch(); state.current.session?.stop(); };
  }, []);
  const clearRemovedUI = (id: string | undefined, edgeIds: readonly string[]) => {
    const s = state.current;
    if (id) {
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
    if (s.focus && s.draft) finalizeDraft(s.focus, s.draft);
    s.draft = null; s.focus = null; setFocus(null); render();
  };
  const select = (node: GraphNode) => {
    updateEdgeSelection(null);
    if (state.current.focus === node.id) return;
    finish(); state.current.focus = node.id;
    state.current.draft = suspendedDrafts.current.get(node.id) ?? { title: node.title, card: node.card, notes: node.notes };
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
  const connectionGeometry = (model: Graph, measured: Map<string, Size>, visible: boolean): Map<string, NodeGeometry> => {
    const sizes = visible ? measured : layoutNodeSizes(measured, expandedFootprints.current);
    const viewport = readingViewport();
    return new Map(model.nodes.flatMap(node => {
      const size = sizes.get(node.id); if (!size) return [];
      const expanded = visible && expandedRef.current.has(node.id);
      const position = expanded ? floatingCardPosition(size, viewport, viewRef.current, viewport.topClearance, floatingOffsets.current.get(node.id)) : node;
      return [[node.id, { ...size, x: position.x, y: position.y, shape: node.shape, expanded }]];
    }));
  };
  const beginNodeDrag = (id: string, point: ScreenPoint) => {
    const node = state.current.graph?.nodes.find(n => n.id === id);
    if (!node) return false;
    select(node);
    const ports = portLayout.current.snapshot();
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
    finish(); updateEdgeSelection(null);
    updateConnection({ kind, start: null });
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
  const removeTarget = (target: ObjectTarget) => {
    const s = state.current, model = s.graph;
    if (!model || s.busy || !objectExists(model, target)) return;
    const ports = portLayout.current.snapshot();
    const ui: DeletedUI | undefined = target.kind === 'node' ? {
      draft: structuredClone(s.focus === target.id ? s.draft ?? undefined : suspendedDrafts.current.get(target.id)),
      expanded: expandedRef.current.has(target.id), footprint: expandedFootprints.current.get(target.id), offset: floatingOffsets.current.get(target.id),
    } : undefined;
    const removed = deleteObject(model, target);
    if (!removed) return;
    const affected = new Set(removed.edges.map(e => e.edge.id));
    s.history.push({ kind: 'delete', id: target.id, removed, ui, ports: new Map([...ports].filter(([id]) => affected.has(id))) });
    clearRemovedUI(removed.node?.value.id, removed.edges.map(e => e.edge.id)); pendingLayoutUndo.current = null; render();
  };
  const duplicateTarget = (id: string) => {
    const s = state.current, model = s.graph;
    if (!model || s.busy || composing.current) return;
    const originalBox = bounds().get(id), obstacles = [...bounds().values()];
    const copied = copyNode(model, id, kind => `${kind}-${crypto.randomUUID()}`,
      s.focus === id ? s.draft : suspendedDrafts.current.get(id));
    if (!copied) return;
    const node = model.nodes.find(n => n.id === copied.nodeId)!;
    if (originalBox) Object.assign(node, nearestFreePosition(node, originalBox, obstacles));
    const undo: Undo = { kind: 'copy', id: node.id, copied };
    s.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id; render();
  };
  const showContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    const model = state.current.graph, element = event.target instanceof Element ? event.target : null;
    const target = contextTarget(element);
    if (!model || !target || (target.kind !== 'canvas' && !objectExists(model, target))) { closeMenu(); return; }
    event.preventDefault(); event.stopPropagation();
    if (state.current.busy || dragRef.current?.dragging() || canvasRef.current?.hasAttribute('data-panning')) return;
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
      source?.edges.push({ id: `edge-${crypto.randomUUID()}`, target: node.id, kind: 'bezier', label: '' });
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
      return;
    }
    if (!objectExists(model, target)) return;
    if (action.kind === 'delete') { removeTarget(target); return; }
    if (target.kind === 'node') {
      const node = model.nodes.find(n => n.id === target.id)!;
      if (action.kind === 'extend') extendNode(model, node.id);
      if (action.kind === 'copy') duplicateTarget(node.id);
      if (action.kind === 'expand') toggleExpanded(node, false);
      if (action.kind === 'shape') {
        const previous = changeNodeShape(model, node.id, action.shape);
        if (!previous) return;
        const undo: Undo = { kind: 'shape', id: node.id, previous };
        s.history.push(undo); pendingLayoutUndo.current = undo; layoutAnchor.current = node.id; render();
      }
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
  const clearCanvasSelection = () => { closeMenu(); updateConnection(null); updateEdgeSelection(null); finish(); };
  const open = async () => {
    if (state.current.busy) return;
    closeMenu(); updateConnection(null);
    if (!window.showOpenFilePicker) { warn('当前宿主不提供文件选择能力。'); return; }
    const token = ++state.current.switching;
    let prepared: Awaited<ReturnType<typeof prepareHandle>> | undefined;
    try {
      const [handle] = await window.showOpenFilePicker({ multiple: false, types: [{ description: 'MindMap HTML', accept: { 'text/html': ['.html'] } }] });
      const snapshot = await readSnapshot(handle);
      if (!state.current.alive || token !== state.current.switching) return;
      const candidate = parseGraph(snapshot.source);
      if (!candidate.graph) throw new Error('无法识别此图，当前图保持不变。');
      if (candidate.graph.resources.scripts.some(url => !url.endsWith(`runtime/${RELEASE}/app.js`))) throw new Error('目标图的运行资源版本尚不受当前版本支持，当前图保持不变。');
      // Prepare durable storage without changing what an old-file refresh will restore.
      prepared = await prepareHandle(handle);
      if (!state.current.alive || token !== state.current.switching) return;
      prepared.commit();
      if (new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) history.replaceState(null, '', initialBase);
      state.current.stopWatch(); state.current.session?.stop();
      applySource(snapshot.source, null); await attach(handle, snapshot);
    } catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') warn(errorText(error));
      log('open-failed', errorDetails(error));
    } finally {
      await prepared?.discard().catch(error => log('capability-cleanup-error', { message: errorText(error) }));
    }
  };
  const save = async () => {
    if (state.current.busy || !state.current.graph) return;
    closeMenu(); updateConnection(null);
    dragRef.current?.finish();
    panRef.current?.finish();
    const session = state.current.session;
    const savingGraph = state.current.graph, token = ++state.current.switching;
    const active = () => state.current.alive && state.current.graph === savingGraph && state.current.switching === token;
    state.current.busy = true;
    const source = () => {
      // Finish editing and resolve measured geometry before serializing the saved coordinates.
      flushSync(() => { finish(); for (const [id, draft] of [...suspendedDrafts.current]) finalizeDraft(id, draft); });
      const model = state.current.graph!, preferred = portLayout.current.snapshot();
      for (const node of model.nodes) for (const edge of node.edges) {
        if (expandedRef.current.has(node.id) || expandedRef.current.has(edge.target)) preferred.delete(edge.id);
      }
      const geometry = connectionGeometry(model, measureNodeSizes(canvasRef.current!), false);
      const graph = graphWithAutomaticPorts(model, geometry, preferred);
      if (!session) {
        // Native file handles do not expose the destination directory. Anchor relative
        // assets to their original base so the chosen HTML opens from another folder.
        const resolveResource = (url: string) => new URL(url, initialBase).href;
        graph.resources = { scripts: graph.resources.scripts.map(resolveResource), css: graph.resources.css.map(resolveResource) };
        graph.assetBase = model.assetBase ?? new URL('.', state.current.base ?? initialBase).href;
      }
      return serializeGraph({ ...graph, zoom: viewRef.current.scale });
    };
    try {
      if (session) {
        const permission = session.handle.requestPermission({ mode: 'readwrite' });
        await session.save(source(), permission);
      } else {
        const picker = window.showSaveFilePicker;
        if (!picker) throw new Error('当前浏览器不支持选择保存位置，请在支持本地文件保存的浏览器中打开此图。');
        const name = decodeURIComponent(new URL(initialBase).pathname.split('/').pop() || '思维导图.html');
        await saveTemporaryGraph({ active, source, prepare: prepareHandle,
          pick: () => picker.call(window, { suggestedName: name, types: [{ description: 'MindMap HTML', accept: { 'text/html': ['.html', '.htm'] } }] }),
          saved: handle => {
            if (new URLSearchParams(location.hash.slice(1)).has('mindmap-session')) history.replaceState(null, '', initialBase);
            forceRefresh(handle, 'saved');
          },
        });
      }
    }
    catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') warn(errorText(error));
    }
    finally {
      state.current.busy = false; if (state.current.alive) render();
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Tab' && !event.defaultPrevented && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const { graph, focus, busy } = state.current, target = event.target;
        if (!graph || !focus || busy || menuRef.current || composing.current || connectionRef.current ||
          dragRef.current?.dragging() || canvasRef.current?.hasAttribute('data-panning')) return;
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
      if (event.key === 'Delete') {
        event.preventDefault(); if (event.repeat) return;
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
        if (panRef.current?.cancel()) return;
        const s = state.current;
        pendingLayoutUndo.current = null;
        let item: Undo | undefined;
        while ((item = s.history.pop())) {
          if (item.kind === 'view') { updateView(item.previous); break; }
          if (!s.graph) break;
          if (item.kind === 'delete') {
            if (!restoreDeletedObject(s.graph, item.removed, s.deleted)) continue;
            const id = item.removed.node?.value.id;
            if (id && item.ui) {
              if (item.ui.draft) suspendedDrafts.current.set(id, structuredClone(item.ui.draft));
              if (item.ui.expanded && item.ui.footprint) {
                expandedRef.current = new Set([...expandedRef.current, id]); setExpanded(expandedRef.current);
                expandedFootprints.current.set(id, item.ui.footprint);
                floatingOffsets.current.set(id, item.ui.offset ?? { x: 0, y: 0 });
              }
            }
            if (item.ports) portLayout.current.restore(new Map([...portLayout.current.snapshot(), ...item.ports]));
            render(); break;
          }
          if (item.kind === 'copy') {
            if (!undoCopy(s.graph, item.copied, s.deleted)) continue;
            clearRemovedUI(item.id, item.copied.edgeIds);
            restoreRelocations(s.graph.nodes, item.relocations ?? []); render(); break;
          }
          if (s.deleted.has(item.id)) continue;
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
  const nodeById = new Map(graph?.nodes.map(n => [n.id, n]));
  const lanes = graph ? bezierLanes(graph) : new Map<string, number>();
  const selectedLine = graph ? findEdge(graph, selectedEdgeId)?.edge.kind : undefined;
  const visualPosition = (node: GraphNode) => {
    const size = nodeSizes.get(node.id);
    return expanded.has(node.id) && size
      ? floatingCardPosition(size, viewport, view, viewport.topClearance, floatingOffsets.current.get(node.id)) : node;
  };
  const zoomPercent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumSignificantDigits: 3 }).format(view.scale);
  const temporary = !!graph && !state.current.session;
  const menuTarget = menu?.target;
  const labelObstacles = graph?.nodes.flatMap(node => {
    const size = nodeSizes.get(node.id); return size ? [{ ...visualPosition(node), ...size }] : [];
  }) ?? [];
  const menuNode = menuTarget?.kind === 'node' ? graph?.nodes.find(n => n.id === menuTarget.id) : undefined;
  const menuEdge = menuTarget?.kind === 'edge' && graph ? findEdge(graph, menuTarget.id)?.edge : undefined;
  return <>
    <Toolbar contextMenuOpen={!!menu} enabled={!!graph && !state.current.busy} selectedShape={graph?.nodes.find(n => n.id === focus)?.shape}
      selectedLine={selectedLine} drawingLine={connection ? { kind: connection.kind, hasStart: !!connection.start } : undefined}
      onOpen={() => void open()} onSave={() => void save()} onShape={chooseShape} onLine={chooseLine} />
    <div className="viewport-tools">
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
      {(temporary || warnings.length > 0) && <aside className="warnings" aria-label="警告栏" role="status">
        {temporary && <div>这是一个临时图，需要选定一个位置保存。</div>}
        {warnings.map((w, i) => <div key={i}>{w}</div>)}
      </aside>}
    </div>
    {menu && (menu.target.kind === 'canvas' || menuNode || menuEdge) && <ContextMenu key={menu.serial} target={menu.target} x={menu.x} y={menu.y}
      shape={menuNode?.shape} line={menuEdge?.kind} expanded={!!menuNode && expanded.has(menuNode.id)}
      canCopy={!!menuNode && !composing.current && !!copyContent(menuNode, state.current.focus === menuNode.id ? state.current.draft : suspendedDrafts.current.get(menuNode.id))}
      onAction={action => performContextAction(menu, action)} onClose={closeMenu} />}
    {hold && <HoldProgress key={hold.startedAt} {...hold} />}
    <section ref={canvasRef} className="canvas" aria-label="图画布" data-connecting={connection ? '' : undefined}
      onPointerDownCapture={event => {
        if ((event.button === 2 || (event.button === 0 && event.ctrlKey)) && contextTarget(event.target instanceof Element ? event.target : null)) event.preventDefault();
      }}
      onContextMenu={showContextMenu}
      onCompositionStartCapture={() => { composing.current = true; }} onCompositionEndCapture={() => { composing.current = false; }}
      onPointerDown={event => { if (event.button === 0 && !event.ctrlKey && event.target === event.currentTarget) clearCanvasSelection(); }}
      style={{ backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`, backgroundPosition: `${view.x}px ${view.y}px` }}>
      <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, visibility: fitAfterMeasure.current ? 'hidden' : 'visible' }}>
        <svg className="edges" aria-label="图连线"><defs>
          <marker id="mm-arrow" viewBox="0 0 8 8" markerWidth="16" markerHeight="16" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L8,4 L0,8" fill="#627ba5" /></marker>
          <marker id="mm-arrow-selected" viewBox="0 0 8 8" markerWidth="16" markerHeight="16" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L8,4 L0,8" fill="#2878e8" /></marker>
        </defs>
          {graph?.nodes.flatMap(n => n.edges.map(e => {
            const target = nodeById.get(e.target); if (!target) return null;
            const sourceSize = nodeSizes.get(n.id), targetSize = nodeSizes.get(target.id);
            if (!sourceSize || !targetSize) return null;
            const sourcePosition = visualPosition(n), targetPosition = visualPosition(target);
            const ports = portLayout.current.get(e.id), startPort = ports?.start ?? e.start, endPort = ports?.end ?? e.end;
            const sp = startPort && nearestNodePort(sourceSize, n.shape, { x: startPort[0] * sourceSize.width, y: startPort[1] * sourceSize.height }, expanded.has(n.id));
            const ep = endPort && nearestNodePort(targetSize, target.shape, { x: endPort[0] * targetSize.width, y: endPort[1] * targetSize.height }, expanded.has(target.id));
            const start = sp ? { x: sp[0] * sourceSize.width, y: sp[1] * sourceSize.height } : nodeSidePort(sourceSize, n.shape, true, expanded.has(n.id));
            const end = ep ? { x: ep[0] * targetSize.width, y: ep[1] * targetSize.height } : nodeSidePort(targetSize, target.shape, false, expanded.has(target.id));
            const x1 = sourcePosition.x + start.x, y1 = sourcePosition.y + start.y;
            const x2 = targetPosition.x + end.x, y2 = targetPosition.y + end.y;
            const path = edgePath(e.kind, { x: x1, y: y1 }, { x: x2, y: y2 }, { ...sourcePosition, ...sourceSize }, { ...targetPosition, ...targetSize }, n.id === target.id, lanes.get(e.id) ?? 0);
            const selected = selectedEdgeId === e.id;
            return <EdgeView key={e.id} id={e.id} kind={e.kind} path={path} title={`连线 ${n.title} → ${target.title}；双击或按 F2 编辑说明`}
              scale={view.scale} selected={selected} editing={edgeDraft.current?.id === e.id}
              value={edgeDraft.current?.id === e.id ? edgeDraft.current.value : e.label}
              layout={labelLayout.current} obstacles={labelObstacles}
              onSelect={() => selectEdge(e.id)} onEdit={() => beginEdgeEditing(e.id)} onChange={value => editEdgeText(e.id, value)}
              onComposition={(active, value) => composeEdgeText(e.id, active, value)} onReveal={revealBounds} />;
          }))}
        </svg>
        {graph?.nodes.map(node => {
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
              }} /> : <Preview source={node[field]} hideImages={field === 'title' && !isExpanded} base={state.current.base} />}
          </div>;
          const shaped = ['diamond', 'parallelogram', 'circle'].includes(node.shape) && !isExpanded;
          return <article key={node.id} data-node-id={node.id} data-shape={node.shape} data-source-x={node.x} data-source-y={node.y}
            data-connection-start={connectionStart ? '' : undefined} className={`node ${shaped ? 'shaped' : ''} ${editing ? 'focused' : ''} ${isExpanded ? 'expanded' : ''}`}
            aria-label={`节点 ${node.id}${connectionStart ? '，已选为连线起点' : ''}`} style={{ left: position.x, top: position.y,
              ...(shaped ? shapeLayoutStyle(node.shape) : {}),
              ...(reader ? { ...reader, '--reader-height': `${reader.maxHeight}px`,
                // The floating reader keeps screen-space type sizes inside the scaled world.
                '--card-title-size': `${26 / view.scale}px`, '--card-text-size': `${18 / view.scale}px` } : {}) }}
            onClick={event => {
              if (event.ctrlKey || event.button !== 0) return;
              if (connectionRef.current) { event.preventDefault(); event.stopPropagation(); pickEndpoint(node, event); }
              else select(node);
            }}>
            <div className="node-sizing" aria-hidden="true">
              {(['title', 'card', ...(isExpanded && node.notes ? ['notes'] : [])] as Field[]).map(field => <div key={field} className={`field ${field}`}>
                <Preview source={node[field]} hideImages={field === 'title' && !isExpanded} base={state.current.base} />
              </div>)}
            </div>
            {shaped && <NodeOutline shape={node.shape} />}
            <div className="node-content">
            {isExpanded && <span className="shape-caption" aria-label={`收起形状：${NODE_SHAPES.find(s => s.value === node.shape)!.label}`}>
              <ShapeIcon shape={node.shape} />{NODE_SHAPES.find(s => s.value === node.shape)!.label}
            </span>}
            <button className="expand" aria-label={isExpanded ? '收起节点' : '展开节点'} onClick={event => {
              if (!event.ctrlKey && event.button === 0 && !connectionRef.current) { event.stopPropagation(); toggleExpanded(node); }
            }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M4 20 20 4M12 4h8v8M4 12v8h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className="node-heading">{fieldView('title')}</div>
            <div className="node-body">
              {fieldView('card')}
              {isExpanded && (node.notes || editing) ? fieldView('notes') : null}
            </div>
            </div>
          </article>;
        })}
      </div>
    </section>
  </>;
}
function FileHost() {
  const [session, setSession] = useState({ epoch: 0, handle: null as SessionHandle | null, base: initialBase as string | null });
  return <App key={session.epoch} liveHandle={session.handle} sessionBase={session.base}
    reload={(handle, base) => setSession(previous => ({ epoch: previous.epoch + 1, handle, base }))} />;
}
createRoot(host).render(<FileHost />);
