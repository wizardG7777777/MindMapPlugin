// Run against independent disk files. Optionally compare to a previously built alpha.42 runtime.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { openEditable } from '../../scripts/open-editable.ts';
import { parseGraph, serializeGraph, RELEASE, LEGACY_RELEASE } from '../../src/model.ts';
import { checkSource } from '../../src/check-source.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'mindmap-directions-'));
const compare = process.argv.includes('--compare-alpha42');
const browser = await chromium.launch({ channel: 'chrome' });
const edges = graph => graph.nodes.flatMap(n => n.edges.map(e => [n.id, e.id, e.target, e.kind, e.direction, e.label]));
const boxes = page => page.locator('article.node').evaluateAll(nodes => nodes.map(node => ({
  id: node.dataset.nodeId, x: parseFloat(node.style.left), y: parseFloat(node.style.top),
  w: node.offsetWidth, h: node.offsetHeight,
})));
function disjoint(items) {
  for (const [i, a] of items.entries()) for (const b of items.slice(i + 1)) {
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, a.id + ' overlaps ' + b.id);
  }
}
async function run(graph, name, action, legacy = false) {
  const file = join(work, name + '.html');
  const version = legacy ? LEGACY_RELEASE : RELEASE;
  const asset = ext => pathToFileURL(join(root, 'dist/html/runtime', version, 'app.' + ext)).href;
  graph.resources = { css: [asset('css')], scripts: [asset('js')] };
  await writeFile(file, serializeGraph(graph));
  const session = await openEditable(file);
  const page = await browser.newPage({ viewport: { width: 770, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(session.panel.target.url);
    const ready = async () => {
      await page.locator('article.node').first().waitFor();
      await page.locator('.edge-label-text').first().waitFor();
      assert.equal(await page.locator('.warnings').count(), 0);
    };
    const save = async shortcut => {
      const saved = page.waitForEvent('console', { predicate: msg => msg.text().includes('"reason":"saved"') });
      if (shortcut) await page.keyboard.press('Control+s');
      else await page.getByRole('button', { name: '保存', exact: true }).click();
      await saved;
      await ready();
      const disk = await readFile(file, 'utf8');
      assert.deepEqual(checkSource(disk).diagnostics, []);
      const parsed = parseGraph(disk, false);
      assert.deepEqual(parsed.diagnostics, []);
      assert.equal(serializeGraph(parsed.graph), disk);
      return parsed.graph;
    };
    await ready();
    const result = await action(page, save, ready);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
    session.close();
  }
}

async function exercise(graph, name) {
  const pure = name === 'undirected', focus = pure ? 'bridge' : 'joint';
  const count = edges(graph).length;
  await run(graph, name, async (page, save, ready) => {
    const line = id => page.locator('g.edge[data-edge-id="' + id + '"] .edge-visible');
    const label = id => page.locator('[data-edge-id="' + id + '"] .edge-label-text');
    const node = id => page.locator('article[data-node-id="' + id + '"]');
    const checkDirections = async expected => {
      assert.equal(await page.locator('g.edge').count(), expected.length);
      for (const [, id, , , direction] of expected) {
        assert.equal(!!await line(id).getAttribute('marker-end'), direction === 'directed', id);
      }
    };
    const before = await boxes(page);
    disjoint(before);
    await checkDirections(edges(graph));
    assert.equal(await page.locator('.edge-visible[marker-end]').count(), pure ? 0 : 6);
    for (const [, id] of edges(graph)) await label(id).click({ trial: true });
    for (const width of [490, 1100, 770]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForFunction(() => [...document.querySelectorAll('article.node')].every(n => {
        const b = n.getBoundingClientRect();
        return b.width > 0 && b.x >= 0 && b.y >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
      }));
      assert.deepEqual(await boxes(page), before);
    }
    const source = node(graph.nodes[2].id), target = node(graph.nodes[3].id);
    const path = await line(focus).getAttribute('d');
    const drag = async (x, y) => {
      await source.hover();
      await page.mouse.down();
      await page.locator('.canvas[data-node-dragging]').waitFor();
      await page.mouse.move(x, y, { steps: 5 });
      assert.notEqual(await line(focus).getAttribute('d'), path, 'edge must follow before mouseup');
      await page.mouse.up();
      // A drag focuses the node. Compare settled card sizes outside the text editor.
      await page.mouse.click(115, 100);
      disjoint(await boxes(page));
    };
    const b = await target.boundingBox();
    await drag(b.x + b.width / 2, b.y + b.height / 2);
    assert.notDeepEqual(await boxes(page), before);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await boxes(page), before);

    await label(focus).click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: graph.nodes[3].title + ' → ' + graph.nodes[2].title }).click();
    assert.ok(await line(focus).getAttribute('marker-end'));
    await page.keyboard.press('Control+z');
    assert.equal(await line(focus).getAttribute('marker-end'), null);
    await label(focus).click();
    assert.equal(await page.locator('.edge-endpoint').count(), 2);
    assert.equal(await line(focus).getAttribute('marker-end'), null);
    await page.locator('.edge-endpoint[data-end="end"]').dragTo(node(graph.nodes[0].id));
    assert.notEqual(await line(focus).getAttribute('d'), path);
    await page.keyboard.press('Control+z');
    assert.equal(await line(focus).getAttribute('d'), path);
    const a = await source.boundingBox();
    await drag(a.x + a.width / 2 + 12, a.y + a.height / 2 + 18);
    const moved = await boxes(page);
    assert.notDeepEqual(moved, before);
    await label(focus).dblclick();
    await page.getByRole('textbox', { name: '连线说明' }).fill('往返验证');
    const first = await save(false);
    const expected = edges(graph);
    expected.find(row => row[1] === focus)[5] = '往返验证';
    assert.deepEqual(edges(first), expected);
    first.nodes.forEach((n, i) => assert.ok(Math.hypot(n.x - moved[i].x, n.y - moved[i].y) < .01));
    await page.reload();
    await ready();
    assert.deepEqual(await boxes(page), moved);
    await checkDirections(expected);
    assert.equal(await label(focus).textContent(), '往返验证');
    await page.getByRole('button', { name: '查找', exact: true }).click();
    await page.getByRole('textbox', { name: '查找词' }).fill('往返验证');
    await page.getByRole('button', { name: '下一个' }).click();
    assert.equal(await page.locator('g.edge[data-located]').count(), 1);
    assert.equal(await line(focus).getAttribute('marker-end'), null);
    await page.reload();
    await ready();
    await page.getByRole('button', { name: '连线', exact: true }).click();
    const menu = page.locator('.node-submenu');
    await menu.getByRole('menuitemradio', { name: '无向' }).click();
    await menu.getByRole('menuitemradio', { name: '直线' }).click();
    await node(graph.nodes[0].id).click();
    await node(graph.nodes[3].id).click();
    assert.equal(await page.locator('g.edge').count(), count + 1);
    const second = await save(true);
    const created = second.nodes[0].edges.find(e => !expected.some(row => row[1] === e.id));
    assert.deepEqual([created.target, created.kind, created.direction], [graph.nodes[3].id, 'straight', 'undirected']);
    assert.equal(second.defaultDirection, 'undirected');
    await page.reload();
    await ready();
    await checkDirections(edges(second));
    await node(graph.nodes[4].id).click({ button: 'right' });
    await page.getByRole('menuitem', { name: '新建', exact: true }).click();
    const third = await save(false);
    assert.equal(third.nodes.length, 7);
    assert.equal(third.nodes[4].edges.at(-1).direction, 'undirected');
    assert.equal(edges(third).length, count + 2);
    await checkDirections(edges(third));
    // Persist an actual reversal, then convert the same edge back without losing its ID.
    await label(focus).click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: graph.nodes[3].title + ' → ' + graph.nodes[2].title }).click();
    const fourth = await save(true);
    const reversed = edges(fourth).find(e => e[1] === focus);
    assert.deepEqual(reversed, [graph.nodes[3].id, focus, graph.nodes[2].id, 'bezier', 'directed', '往返验证']);
    await label(focus).click();
    await page.getByRole('button', { name: '连线', exact: true }).click();
    await menu.getByRole('menuitemradio', { name: '无向' }).click();
    await menu.getByRole('menuitemradio', { name: '折线' }).click();
    const fifth = await save(false);
    assert.deepEqual(edges(fifth).find(e => e[1] === focus), [graph.nodes[3].id, focus, graph.nodes[2].id,
      'orthogonal', 'undirected', '往返验证']);
    await page.reload();
    await ready();
    await checkDirections(edges(fifth));
    console.log(name, 'verified drag, undo, reconnect, direction, label, search, creation, 5 disk saves and reload');
  });
}

// Reproduce the review screenshot at 65%: drag 研发组 far to the left of the other five nodes.
async function checkFanIn(graph) {
  graph.zoom = .65;
  await run(graph, 'dev-fan-in', async (page, save, ready) => {
    const node = page.locator('article[data-node-id="dev"]');
    const ids = ['drawing', 'return', 'supply', 'submit', 'joint'];
    const measure = async () => {
      const tips = await page.evaluate(ids => ids.map((id, index) => {
        const path = document.querySelector('g.edge[data-edge-id="' + id + '"] .edge-visible');
        const total = path.getTotalLength();
        const p = path.getPointAtLength(index < 3 ? total : 0);
        if (id === 'return' || id === 'submit') {
          // SVG orient="auto" uses only the final tangent. Check the visible approach too.
          const marker = document.querySelector(path.getAttribute('marker-end').slice(4, -1));
          const length = marker.markerWidth.baseVal.value;
          const tip = path.getPointAtLength(total), tail = path.getPointAtLength(total - length);
          const dy = id === 'return' ? length : -length;
          if (Math.abs(tip.x - tail.x) > .1 || Math.abs(tip.y - tail.y - dy) > .1) {
            throw new Error(id + ' bends inside its arrowhead');
          }
        }
        const box = document.querySelector('article[data-node-id="dev"]').getBoundingClientRect();
        const point = p.matrixTransform(path.getScreenCTM());
        return { x: point.x - box.left, y: point.y - box.top, arrow: path.hasAttribute('marker-end') };
      }), ids);
      assert.deepEqual(tips.map(p => p.arrow), [true, true, true, true, false]);
      for (const [i, a] of tips.entries()) for (const [j, b] of tips.entries()) {
        if (j > i) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 15, ids[i] + ' coincides with ' + ids[j]);
      }
      return tips;
    };
    await page.mouse.move(150, 80);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(400, 80, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
    const box = await node.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 36);
    await page.mouse.down();
    await page.locator('.canvas[data-node-dragging]').waitFor();
    await page.mouse.move(box.x + 40 - 470 * graph.zoom, box.y + 36 - 30 * graph.zoom, { steps: 16 });
    await measure();
    await page.mouse.up();
    const dropped = await measure();
    assert.equal(await page.locator('.edge-visible[marker-end]').count(), 6);
    const saved = await save(false);
    const dev = saved.nodes.find(n => n.id === 'dev');
    assert.ok(Math.abs(dev.x + 470) < 2 && Math.abs(dev.y - 280) < 2);
    assert.deepEqual(edges(saved), edges(graph));
    await page.reload();
    await ready();
    const reopened = await measure();
    reopened.forEach((p, i) => assert.ok(Math.hypot(p.x - dropped[i].x, p.y - dropped[i].y) < .1));
    console.log('dev fan-in: aligned arrows and 5 separate attachments during drag, after drop and after saved reload');
  });
}

try {
  for (const name of ['undirected', 'mixed']) {
    const html = await readFile(join(root, 'verification/undirected-edges', name + '.html'), 'utf8');
    const graph = parseGraph(html).graph;
    await exercise(structuredClone(graph), name);
    if (name === 'mixed') await checkFanIn(structuredClone(graph));
    // Force a collision on load. Compare actual layout and saved ports, not just the inputs.
    const [first, second] = graph.nodes;
    second.x = first.x; second.y = first.y;
    const layout = async (page, save) => {
      const positions = await boxes(page);
      disjoint(positions);
      const disk = await save(false);
      assert.deepEqual(await boxes(page), positions);
      return { positions, zoom: disk.zoom, ports: disk.nodes.flatMap(n => n.edges.map(e => [e.id, e.start, e.end])) };
    };
    const current = await run(graph, name + '-collision', layout);
    if (compare) {
      delete graph.format; delete graph.defaultDirection;
      for (const node of graph.nodes) for (const edge of node.edges) delete edge.direction;
      const original = await run(graph, name + '-original', layout, true);
      assert.deepEqual(current.positions, original.positions);
      assert.equal(current.zoom, original.zoom);
      // Alpha.48 intentionally redistributes automatic ports on crowded sides.
      for (const { ports } of [current, original]) {
        assert.equal(ports.length, edges(graph).length);
        for (const [, start, end] of ports) for (const point of [start, end]) {
          assert.equal(point.length, 2);
          assert.ok(point.every(v => v >= 0 && v <= 1));
        }
      }
      console.log(name, 'collision layout and fit match alpha.42, all ports valid');
    }
  }
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}
