// Run npm run test:site, or node verification/showcase/smoke.mjs <production root URL>.
import { strict as assert } from 'node:assert';
import { launchBrowser } from '../../app/test/browser/launch.mjs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseDocument } from '../../app/src/document-codec.ts';
import { viewKinds } from '../../app/src/document.ts';
import { RELEASE } from '../../app/src/model.ts';
import { serve, files } from './server.mjs';
const target = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const site = new URL('../../site/', import.meta.url);
const server = target ? null : await serve();
const url = server?.url ?? new URL(target).href;
const demo = new URL('demo.html', url).href;
const browser = await launchBrowser();
const errors = [];
try {
  const page = await browser.newPage({ locale:'zh-CN',viewport: { width: 1100, height: 950 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6700);
  const requests = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push([r.method(), r.url()]);
  });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 160));
  });
  const get = async (name) => {
    const r = await page.request.get(new URL(name === 'index.html' ? '' : name, url).href);
    assert.equal(r.status(), 200, name);
    const body = await r.body();
    assert.ok(body.equals(await readFile(new URL(name, site))), name + ' is not the verified local file');
    if (name === 'demo.html') assert.match(r.headers()['content-security-policy'], /connect-src 'none'/);
    if (name === 'index.html') assert.doesNotMatch(r.headers()['x-robots-tag'] || '', /noindex/i);
    return body.toString('utf8');
  };
  const html = await get('demo.html');
  for (const name of Object.keys(files).filter((f) => f !== 'demo.html')) await get(name);
  const doc = parseDocument(html);
  assert(!doc.assetBase);
  assert.equal(doc.views.length, 19);
  assert.deepEqual(new Set(doc.views.map((v) => v.kind)), new Set(viewKinds));
  assert(doc.views.every((v) => v.editable && v.editPolicy !== 'readonly'));
  const runtime = new URL('../../dist/html/runtime/' + RELEASE + '/', import.meta.url);
  const runtimeJS = await readFile(new URL('app.js', runtime), 'utf8');
  const unpack = (src) => Buffer.from(src.split(';base64,')[1].split('#')[0], 'base64');
  assert.ok(unpack(doc.resources.css[0]).equals(await readFile(new URL('app.css', runtime))));
  assert.ok(
    unpack(doc.resources.scripts[0]).toString('utf8') ===
      runtimeJS.slice(0, runtimeJS.lastIndexOf('/*mindmap-css*/')) + '();\n'
  );
  console.log(
    'Verified the standalone document contains the exact MindMap runtime and stylesheet',
    RELEASE
  );
  const f = page.frameLocator('#editor'),
    l = (selector) => f.locator(selector);
  const ws = l('.mm-workspace'),
    tab = (id) => l('[data-embed-view="' + id + '"]');
  const inline = l('.mm-inline input,.mm-inline select,.mm-inline textarea').first();
  const undo = l('button[aria-label="撤销"]');
  const click = (selector) => page.locator(selector).first().click();
  const select = async (id, via = 'quick') => {
    if (via === 'native') await l('.mm-all select').selectOption(id);
    else await click((via === 'gallery' ? '.gallery' : '.example-tabs') + ' [data-example="' + id + '"]');
    await tab(id).waitFor();
  };
  const testErrors = async (id) => {
    assert.equal(
      await l('.mm-message.is-error,.plan-placeholder,.st-empty,.binding-problem').count(),
      0,
      id
    );
    assert.deepEqual(errors, []);
  };
  const inputValue = async (text) => {
    await inline.fill(String(text));
    await inline.press('Enter');
    await inline.waitFor({ state: 'hidden' });
  };
  const part = (i, kind) => l('[data-point="models-' + i + '"][data-point-part="' + kind + '"]').first();
  const frameReady = async (id) => {
    await tab(id).waitFor();
    await page.locator('.boot').waitFor({ state: 'hidden' });
  };
  await page.goto(url + '#mind-map');
  await frameReady('mind-map');
  assert.equal(await page.locator('iframe').count(), 1);
  assert.equal(await page.locator('main .dot, main .art, main canvas, main svg [data-read]').count(), 0);
  assert.equal(await l('#mindmap-editor .node').count(), 5);
  assert.notEqual(await l('.mm-head button[aria-label=保存]').getAttribute('data-save-mode'), 'bound');
  const baseline = requests.length;
  await l('[data-node-id="mind-map-1"] .node-heading').click();
  const heading = l('textarea[aria-label="mind-map-1 title"]');
  await heading.fill('我的本地网页');
  await heading.press('Tab');
  await select('models');
  const models = doc.datasets.find((d) => d.id === 'models').rows;
  const expected = [
    ['Qwen3.5-35B-A3B', 35, 3.2, 84.2],
    ['DeepSeek-V4-Flash-Preview', 284, 2, 88.1],
    ['Qwen3.5-27B', 27, 4.8, 85.5],
    ['Qwen3.5-122B-A10B', 122, 6.4, 86.6],
    ['Qwen3.5-397B-A17B', 397, 7.2, 88.4],
    ['DeepSeek-V4-Pro-Preview', 1600, 6, 90.1],
    ['GLM-5', 744, 18, 86],
    ['Kimi-K3', 2800, 100, 93.5],
  ];
  assert.deepEqual(
    models.map(({ values: v }) => [v.label, v.params, v.cost, v.score]),
    expected
  );
  assert.doesNotMatch(await page.locator('body').innerText(), /查看数据与来源|输入占/);
  const verifyPoints = async () => {
    assert.equal(await l('.st-dot').count(), 8);
    assert.equal(await l('[data-point-part=size]').count(), 8);
    const chart = await l('.st-plot').evaluate((svg) =>
      [...svg.querySelectorAll('.st-dot')].map((c) => {
        const id = c.dataset.chartNode;
        const value = (key) =>
          svg.querySelector('[data-point="' + id + '"][data-point-part="' + key + '"] text')?.textContent;
        return {
          id,
          x: +c.getAttribute('cx'),
          y: +c.getAttribute('cy'),
          r: +c.getAttribute('r'),
          size: value('size'),
          cost: value('x'),
        };
      })
    );
    const dot = (id) => chart.find((c) => c.id === 'models-' + id),
      a = dot(2),
      b = dot(8);
    for (const [i, [name, n, price]] of expected.entries()) {
      const c = dot(i + 1);
      assert.equal(c.size, n < 1000 ? n + 'B' : n / 1000 + 'T', name);
      assert.equal(c.cost, '¥' + price, name);
      assert.ok(Math.abs(c.r ** 2 / n - b.r ** 2 / 2800) < 1e-6);
      assert.ok(Math.abs((c.x - a.x) / (b.x - a.x) - Math.log(price / 2) / Math.log(50)) < 1e-6);
    }
  };
  await verifyPoints();
  assert.ok((await part(8, 'size').getAttribute('class')).includes('pt-inside'));
  assert.ok((await part(3, 'size').getAttribute('class')).includes('pt-size'));
  await part(3, 'size').click();
  await inputValue(88);
  assert.match(await part(3, 'size').textContent(), /88B/);
  await undo.click();
  assert.match(await part(3, 'size').textContent(), /27B/);
  await l('.st-dot[data-chart-node="models-8"]').click();
  assert.equal(await inline.inputValue(), '2800');
  await inputValue(20);
  assert.match(await part(8, 'size').getAttribute('class'), /pt-size/);
  await undo.click();
  await part(8, 'x').click();
  await inputValue(87);
  assert.match(await part(8, 'x').textContent(), /¥87/);
  await select('renovation');
  assert.deepEqual(
    await l('.plan-tick').allTextContents(),
    Array.from({ length: 12 }, (_, i) => '第' + (i + 1) + '周')
  );
  assert.equal(await l('.plan-rail strong').last().textContent(), '客户验收');
  const duration = l('.plan-rail [data-plan-field=duration]').first();
  await duration.click();
  await inputValue(10);
  assert.equal(await duration.textContent(), '10天');
  await select('languages');
  const format = l('.mm-command select[aria-label="格式"]');
  assert.deepEqual(await format.locator('option').allTextContents(), ['重命名页面', '移除当前视图']);
  for (let i = 0; i < 2; i++) {
    assert.equal(await format.evaluate((el) => el.selectedIndex), -1);
    await format.selectOption({ index: 0 });
    await inline.waitFor();
    await inline.press('Escape');
    await inline.waitFor({ state: 'hidden' });
  }
  assert.equal(await l('[data-flow]').count(), 13);
  assert.match(await l('.plan-line').innerText(), /受访者母语.*想学的第二语言.*120人/s);
  const band = l('[data-flow="languages-1"]');
  await band.locator('.plan-ribbon').click();
  await inputValue(30);
  assert.match(await l('.plan-line').innerText(), /124人/);
  await select('network', 'native');
  assert.match(await band.getAttribute('aria-label'), /30人/);
  await select('languages', 'native');
  await l('[aria-label=对照视图]').selectOption('network');
  assert.equal(await l('.mm-stage').count(), 2);
  await l('[aria-label=对照视图]').selectOption('');
  await select('models');
  assert.match(await part(8, 'x').textContent(), /¥87/);
  for (let i = 0; i < 7; i++) {
    await click('.theme-more');
    await click('[data-tint="' + i + '"]');
    const theme = await page.evaluate((i) => window.mindmapCatalog.themes[i].id, i);
    await l('.mm-workspace[data-palette="' + theme + '"]').waitFor();
    assert.match(await part(8, 'x').textContent(), /¥87/);
  }
  await l('button[aria-label=主题]').click();
  await l('.mm-theme-panel button').filter({ hasText: '林间' }).click();
  await page.locator('.theme-next[aria-label*="林间"]').waitFor();
  await click('.expand-editor');
  assert.ok((await page.locator('#editor').boundingBox()).height > 800);
  await click('.expand-editor');
  await l('button[aria-label=阅读模式]').click();
  assert.equal(await l('.mm-head button[aria-label=保存]').isDisabled(), true);
  await l('button[aria-label=返回编辑]').click();
  const download = async (title) => {
    await l('summary[aria-label=文件]').click();
    const result = page.waitForEvent('download');
    await l('.mm-file-panel button').filter({ hasText: title }).click();
    const downloaded = await result;
    assert.equal(await downloaded.failure(), null);
    return downloaded;
  };
  const exported = await download('导出独立 HTML');
  const saved = parseDocument(await readFile(await exported.path(), 'utf8'));
  assert.equal(saved.datasets.find((d) => d.id === 'models').rows[7].values.cost, 87);
  assert.equal(saved.datasets.find((d) => d.id === 'mind-map').rows[0].values.title, '我的本地网页');
  assert.equal(saved.datasets.find((d) => d.id === 'renovation').rows[0].values.duration, 10);
  assert.equal(saved.datasets.find((d) => d.id === 'languages').rows[0].values.count, 30);
  const copy = await download('下载副本');
  assert.equal(
    parseDocument(await readFile(await copy.path(), 'utf8')).datasets.find((d) => d.id === 'models')
      .rows[7].values.cost,
    87
  );
  if ((await l('.mm-cta').getAttribute('data-save-mode')) === 'download') {
    const result = page.waitForEvent('download');
    await l('.mm-cta').click();
    const localSave = await result;
    const localDoc = parseDocument(await readFile(await localSave.path(), 'utf8'));
    assert.equal(localDoc.datasets.find((d) => d.id === 'models').rows[7].values.cost, 87);
  }
  assert.deepEqual(
    requests.slice(baseline),
    [],
    'Editing, changing themes and exporting must not make HTTP requests'
  );
  await mkdir('test-results', { recursive: true });
  const dir = await mkdtemp('test-results/showcase-offline-');
  const output = join(dir, 'export.html');
  await exported.saveAs(output);
  const offline = await browser.newPage();
  await offline.context().setOffline(true);
  await offline.goto(pathToFileURL(output).href);
  await offline.locator('.mm-workspace').waitFor();
  assert.match(
    await offline.locator('[data-point="models-8"][data-point-part="x"]').first().textContent(),
    /¥87/
  );
  await offline.locator('.mm-all select').selectOption('mind-map');
  await offline
    .locator('[data-node-id="mind-map-1"] .node-heading')
    .filter({ hasText: '我的本地网页' })
    .waitFor();
  await offline.close();
  console.log(
    'Graph, amount, price, weekly schedule, shared flow edits, undo, comparisons, themes and offline reopening passed.'
  );

  const fresh = await browser.newPage({locale:'zh-CN'});
  await fresh.goto(url + '#models');
  const pristine = fresh
    .frameLocator('#editor')
    .locator('[data-point="models-8"][data-point-part=x]')
    .first();
  await pristine.waitFor();
  assert.match(await pristine.textContent(), /¥100/);
  assert.match(await part(8, 'x').textContent(), /¥87/);
  await fresh.close();
  await page.reload();
  await frameReady('models');
  await verifyPoints();
  await click('nav [data-jump=gallery]');
  assert.equal(await page.locator('.gallery [data-example]').count(), 19);
  for (const v of doc.views) {
    const id = v.id;
    await select(id, 'gallery');
    await testErrors(id);
    if (id === 'mind-map') {
      assert.match(await l('.node-heading').first().innerText(), /现代网页/);
      await l('.node-heading').first().click();
      await heading.waitFor();
      await heading.press('Escape');
      continue;
    }
    assert.ok(await l('[data-chart="' + v.kind + '"]').count(), id);
    const activate = async () => {
      if (id === 'renovation') await l('.plan-rail [data-plan-field=label]').first().click();
      else if (id === 'training') await l('.pt-name').first().click();
      else if (id === 'models') await part(3, 'size').click();
      else
        await l('[data-mark="' + v.kind + '"]')
          .first()
          .press('Enter');
      await inline.waitFor();
    };
    await activate();
    const original = await inline.inputValue();
    const type = await inline.getAttribute('type');
    const next = type === 'number' ? String(+original + 1) : original + '试';
    await inputValue(next);
    await testErrors(id);
    assert.ok(await undo.isEnabled(), id + ' should add a real undo step');
    await undo.click();
    await testErrors(id);
  }
  console.log('Native input and undo available across every example in the catalog.');
  await click('.logo');
  for (const width of [320, 375, 540, 768, 906, 1366]) {
    await page.setViewportSize({ width, height: 901 });
    for (const id of ['mind-map', 'models', 'renovation', 'languages']) {
      await select(id);
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'site overflow ' + width
      );
      assert.ok(
        await l('.mm-head').evaluate((h) => h.scrollWidth <= h.clientWidth + 1),
        'toolbar overflow ' + width
      );
      if (id === 'models') await verifyPoints();
      await testErrors(id);
    }
    console.log('Verified native demos at', width);
  }
  await click('.play');
  assert.equal(await page.locator('.play').getAttribute('aria-pressed'), 'true');
  await l('.mm-head select').first().focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.play').getAttribute('aria-pressed'), 'false');
  await select('models');
  await part(8, 'x').click();
  await inputValue(45);
  page.once('dialog', (d) => d.accept());
  await click('.restore');
  await page.waitForFunction(() =>
    document
      .querySelector('#editor')
      .contentDocument?.querySelector('[data-point="models-8"][data-point-part=x]')
      ?.textContent.includes('¥100')
  );
  await click('[data-jump=install]');
  const pkg = JSON.parse(await readFile(new URL('../package.json', site), 'utf8'));
  const guide = page.locator('[data-page=install]');
  const archive = pkg.name.replace(/^@/, '').replace('/', '-') + '-' + pkg.version + '.tgz';
  assert.equal(await guide.locator('.package-link').getAttribute('href'), './' + archive);
  const fromNpm = await guide.locator('.registry-link').isVisible();
  if (fromNpm) assert.equal(await guide.locator('.registry-link').getAttribute('href'),
    `https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`);
  const preview = pkg.version.includes('-');
  const channel = preview ? '公开测试版' : '正式版';
  assert.equal(await guide.locator('.install-version').innerText(), channel + ' ' + pkg.version);
  const npmSpec = preview ? pkg.name + '@' + pkg.version : pkg.name + '@latest';
  const spec = fromNpm ? npmSpec : 'https://mindmap-plugin.vercel.app/' + archive;
  for (const agent of ['codex', 'claude-code', 'cursor', 'deepseek-harness', 'auto']) {
    await page.locator('#mm-agent').selectOption(agent);
    const command = `npx --yes --fetch-retries=0 --fetch-timeout=10000 ${spec} init --agent ${agent}`;
    await click('[data-how=assist]');
    const instructions = await guide.locator('.text-block').textContent();
    assert.ok(instructions.includes('MindMap ' + channel));
    assert.ok(instructions.split('\n').includes(command));
    assert.ok(instructions.includes(`npx --offline --yes ./${archive} init --agent ${agent}`));
    await click('[data-how=manual]');
    assert.equal(await guide.locator('code.text-block').textContent(), command);
    assert.doesNotMatch(await guide.innerText(), /本地安装包|指南预览|--offline/);
  }
  await click('.logo');
  await frameReady('models');
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const response = await page.request.fetch(demo, {
      method,
      headers: { 'If-Match': '"never-match-showcase-test"' },
      data: 'no-write-test',
      failOnStatusCode: false,
    });
    assert.equal(response.status(), 405, method + ' must be rejected');
  }
  assert.ok((await get('demo.html')) === html);
  assert.ok(requests.every(([method]) => method === 'GET'));
  assert.deepEqual(errors, []);
  console.log(
    'Separate visitor, reload, restore, autoplay interruption, static response bytes and HTTP write rejection passed.'
  );
} finally {
  await browser.close();
  server?.close();
}
