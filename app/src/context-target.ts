import type { ObjectTarget } from './object-commands.ts';

export type ContextTarget = ObjectTarget | { kind: 'canvas' };
export function contextTarget(element: Element | null): ContextTarget | null {
  if (!element?.closest('.canvas')) return null;
  // An editor belongs to its graph object even after a short click replaces the preview.
  // Resolve that owner before excluding unrelated inputs such as search controls.
  const object = element.closest('[data-node-id], [data-edge-id]');
  if (object) {
    const nodeId = object.getAttribute('data-node-id');
    return nodeId ? { kind: 'node', id: nodeId } : { kind: 'edge', id: object.getAttribute('data-edge-id')! };
  }
  if (element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return null;
  return { kind: 'canvas' };
}
