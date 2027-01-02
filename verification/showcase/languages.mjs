// Exercise the public UI and the exported documents for every shipped locale.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchBrowser } from '../../app/test/browser/launch.mjs';
import { parseDocument } from '../../app/src/document-codec.ts';
import { locales } from '../../app/scripts/showcase-i18n.ts';
import { serve } from './server.mjs';
const server = process.argv[2] ? null : await serve();
const url = server?.url || process.argv[2];
const browser = await launchBrowser();
const failures = [];
function check(ok, name) {
  if (!ok) failures.push(name);
}
async function checkNodeControls(page, editor, { chrome, ui }, code) {
  await page.locator('#editor').scrollIntoViewIfNeeded();
  const node = editor.locator('article[data-node-id="mind-map-1"]');
  const menu = editor.locator('.mm-context-menu:not(.mm-context-submenu)');
  const sub = editor.locator('.mm-context-submenu');
  const open = () => node.click({ button: 'right' });
  const branch = (name) => menu.locator('[data-branch="' + name + '"]');
  const command = (name) => menu.getByRole('menuitem', { name: chrome[name], exact: true });
  const theme = editor.locator('.mm-head .mm-theme');
  const reset = editor.locator('.mm-theme-reset');
  const directions = ['左上', '上', '右上', '右', '右下', '下', '左下', '左'];
  assert.deepEqual(
    await node.locator('[data-resize-handle]').evaluateAll((buttons) => buttons.map((b) => b.title)),
    directions.map((dir) => chrome['拖动' + dir + '调整大小']), code + ' resize tooltips'
  );
  await open();
  await command('锁定大小').click();
  await open();
  assert.equal(await branch('ratio').getAttribute('title'), chrome['请先解锁大小']);
  await command('解锁大小').click();
  await open();
  await branch('ratio').click();
  assert.equal(await sub.getAttribute('aria-label'), chrome['锁定比例']);
  assert.deepEqual(
    await sub.locator('button').allTextContents(),
    [chrome['自由拖拽'], '4:3', '16:9', '1:1', '3:4', '9:16', chrome['自动适应内容']]
  );
  await sub.getByRole('menuitem', { name: chrome['自动适应内容'], exact: true }).click();
  await theme.click();
  assert.equal(await reset.getAttribute('aria-label'), chrome['恢复主题配色']);
  assert.equal(await reset.getAttribute('aria-description'), chrome['当前视图没有固定颜色的节点']);
  await page.keyboard.press('Escape');
  await open();
  await branch('color').click();
  await sub.getByRole('menuitemradio', { name: chrome['紫色'], exact: true }).click();
  await theme.click();
  const hint = ui.resetNodeCount.replace('{count}', '1');
  assert.equal(await reset.locator('.mm-theme-hint').textContent(), hint);
  const description = await reset.getAttribute('aria-description');
  assert.ok(description.includes(hint) && description.includes(chrome['保存前可撤销']));
  await reset.click();
  assert.equal(await node.getAttribute('data-theme-slot'), '0');
}
try {
  const page = await browser.newPage({
    locale: 'en-US',
    permissions: ['clipboard-read', 'clipboard-write'],
    viewport: { width: 1140, height: 940 },
  });
  page.setDefaultTimeout(11000);
  page.on('pageerror', (e) => failures.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') failures.push(m.text().slice(0, 150));
  });
  await page.goto(url + '#install');
  assert.equal(await page.locator('#language').inputValue(), 'auto');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  const catalog = await page.evaluate(() => window.mindmapCatalog);
  assert.deepEqual(Object.keys(catalog.languages).sort(), [...locales].sort());
  // Fresh browser contexts have no stored language or explicit lang parameter.
  for (const [locale, expected] of [
    ['zh-CN', 'zh-CN'], ['zh-HK', 'zh-TW'], ['zh-Hans-HK', 'zh-CN'],
    ['ja-JP', 'ja'], ['pt-PT', 'pt-BR'], ['ar-EG', 'ar'], ['pl-PL', 'en']
  ]) {
    const fresh = await browser.newPage({ locale });
    try {
      await fresh.goto(url + '#install');
      assert.equal(await fresh.locator('#language').inputValue(), 'auto');
      assert.ok((await fresh.locator('#language option:checked').textContent()).startsWith(catalog.languages[expected].ui.followBrowser));
      assert.equal(await fresh.locator('#mm-agent option[value=auto]').textContent(), catalog.languages[expected].ui.auto);
      assert.equal(await fresh.locator('html').getAttribute('lang'), expected, locale);
      assert.equal(await fresh.frameLocator('#editor').locator('html').getAttribute('lang'), expected);
      assert.ok((await fresh.locator('.text-block').textContent()).includes(catalog.languages[expected].ui.withoutNet));
    } finally {
      await fresh.close();
    }
  }
  const multi = await browser.newPage({ locale: 'pl-PL' });
  await multi.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['pl-PL', 'fr-CA', 'ja-JP'] });
  });
  await multi.goto(url + '?ref=test#models');
  assert.equal(await multi.locator('html').getAttribute('lang'), 'fr');
  await multi.selectOption('#language', 'de');
  await multi.waitForURL(/lang=de#models/);
  await multi.goto(url + '?ref=test#models');
  assert.equal(await multi.locator('html').getAttribute('lang'), 'de');
  await multi.goto(url + '?ref=test&lang=ja#models');
  assert.equal(await multi.locator('html').getAttribute('lang'), 'ja');
  await multi.selectOption('#language', 'auto');
  await multi.waitForURL(url + '?ref=test#models');
  assert.equal(await multi.locator('html').getAttribute('lang'), 'fr');
  assert.equal(await multi.evaluate(() => localStorage.getItem('mindmap-language')), null);
  await multi.frameLocator('#editor').locator('[data-embed-view=models]').waitFor();
  await multi.close();
  console.log('PASS: first visits, browser preference order, region and script matching, reset to automatic');
  const base = parseDocument(await readFile(new URL('../../site/demo.html', import.meta.url), 'utf8'));
  for (const code of locales) {
    const c = catalog.languages[code],
      han = !/^(zh|ja)/.test(code);
    const ids = catalog.entries.map((e) => e.id);
    const label = (msg) => code + ' ' + msg;
    await page.goto(url + '?lang=' + code + '#mind-map');
    const editor = page.frameLocator('#editor');
    const workspace = editor.locator('.mm-workspace');
    await workspace.waitFor();
    await page.locator('.boot').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('html').getAttribute('lang'), code);
    assert.equal(await page.locator('html').getAttribute('dir'), code === 'ar' ? 'rtl' : 'ltr');
    const github = page.getByRole('link', { name: /GitHub.*MindMapPlugin/ });
    assert.ok(await github.locator('svg').isVisible(), label('GitHub icon'));
    assert.equal(await github.getAttribute('href'), 'https://github.com/wizardG7777777/MindMapPlugin');
    assert.equal(await github.getAttribute('target'), '_blank');
    assert.match(await github.getAttribute('rel'), /\bnoopener\b/);
    assert.equal(await page.locator('#language').inputValue(), code);
    assert.ok((await page.locator('#language option[value=auto]').textContent()).startsWith(c.ui.followBrowser));
    assert.equal(await editor.locator('html').getAttribute('lang'), code);
    assert.equal(
      await page
        .locator('h1')
        .textContent()
        .then((s) => s.trim().replace(/\s+/g, ' ')),
      c.ui.hero.replaceAll('*', '')
    );
    const html = await readFile(
      new URL('../../site/' + (code === 'zh-CN' ? 'demo' : 'demo-' + code) + '.html', import.meta.url),
      'utf8'
    );
    const doc = parseDocument(html);
    assert.equal(doc.lang, code);
    assert.deepEqual(doc.relations, base.relations);
    assert.deepEqual(
      doc.views.map((v) => v.name),
      c.names
    );
    const numeric = (d) =>
      d.datasets.flatMap((ds) =>
        ds.rows.flatMap((r) => Object.values(r.values).filter((v) => typeof v === 'number'))
      );
    assert.deepEqual(numeric(doc), numeric(base));
    if (han) assert.doesNotMatch(JSON.stringify([doc.datasets, doc.views]), /\p{Script=Han}/u);
    const chapter = async (id) => page.locator('header [data-jump=' + id + ']').click();
    const sizes = async (id) => {
      for (const width of [320, 375, 540, 768, 906, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        const bad = await page.evaluate(() => {
          const root = document.querySelector('#mm-show');
          const hit = [
            ...document.querySelectorAll(
              'header,header button,.github-link,.language,h1,.cta button,.methods button,.text-block,.release-links,.gallery button,.demo-heading,.feature,.demo-info,.theme-switch,footer'
            ),
          ].filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width &&
              (r.left < -1 ||
                r.right > innerWidth + 1 ||
                (!el.matches('.theme-switch,header') && el.scrollWidth > el.clientWidth + 2))
            );
          });
          if (root.scrollWidth > root.clientWidth + 1) hit.push(root);
          const github = document.querySelector('header .github-link');
          const icon = github.getBoundingClientRect();
          const logo = document.querySelector('header .logo').getBoundingClientRect();
          if (icon.top >= logo.bottom || icon.bottom <= logo.top) hit.push(github);
          const head = document.querySelector('#editor').contentDocument.querySelector('.mm-head');
          if (head.scrollWidth > head.clientWidth + 1) hit.push(head);
          return hit.map((e) => e.className || e.tagName);
        });
        check(!bad.length, label(id + ' ' + width + ' overflow ' + bad));
      }
    };
    await sizes('home');
    await page.locator('.theme-more').click();
    assert.deepEqual(
      await page
        .locator('[data-tint]')
        .allInnerTexts()
        .then((a) => a.map((v) => v.trim())),
      c.themes
    );
    await page.locator('[data-tint="2"]').click();
    await editor.locator('[data-palette=forest]').first().waitFor();
    await checkNodeControls(page, editor, c, code);
    await chapter('gallery');
    assert.deepEqual(await page.locator('.gallery strong').allTextContents(), c.names);
    assert.deepEqual(await page.locator('.gallery small').allTextContents(), c.titles);
    await sizes('gallery');
    for (const [i, id] of ids.entries()) {
      await page.locator('.gallery [data-example="' + id + '"]').click();
      await editor.locator('[data-embed-view="' + id + '"]').waitFor();
      assert.equal(await page.locator('.prompt').textContent(), c.prompts[i]);
      assert.equal(
        await editor.locator('.mm-message.is-error,.st-empty,.plan-placeholder').count(),
        0,
        label(id)
      );
      if (han) {
        const residual = await page.frames()[1].evaluate(() =>
          document.body.innerText
            .split('\n')
            .filter((s) => /\p{Script=Han}/u.test(s))
            .slice(0, 3)
        );
        check(!residual.length, label(id + ' untranslated ' + residual));
      }
      if (id === 'mind-map')
        assert.equal(await editor.locator('.node-heading').first().innerText(), c.titles[0]);
      if (id === 'models') assert.equal(await editor.locator('.st-dot').count(), 8);
      if (id === 'renovation') assert.equal(await editor.locator('.plan-tick').count(), 12);
      if (id === 'languages') assert.equal(await editor.locator('[data-flow]').count(), 13);
    }
    // Export via the actual editor. The localized chart data must survive a
    // standalone save, not just be painted on top of Chinese content.
    await editor.locator('.mm-file summary').click();
    const pending = page.waitForEvent('download');
    await editor.locator('.mm-file-panel button').filter({ hasText: c.chrome['导出独立 HTML'] }).click();
    const exported = await pending;
    const saved = parseDocument(await readFile(await exported.path(), 'utf8'));
    assert.equal(saved.lang, code);
    assert.deepEqual(saved.datasets, doc.datasets);
    assert.deepEqual(
      saved.views.map((v) => v.name),
      c.names
    );
    assert.equal(saved.active, 'network');
    await chapter('features');
    await sizes('features');
    assert.equal(await page.locator('.feature').count(), 6);
    await chapter('install');
    const installer = page.locator('.installer');
    assert.match(await page.locator('[data-page=install] .heading p').innerText(),/--skip-service/,label('login service opt-out'));
    assert.equal(await installer.locator('.legacy-install, details').count(), 0, label('old package help'));
    assert.ok(!('conflict' in c.ui) && !('fix' in c.ui), label('obsolete translations'));
    await sizes('install');
    if (han)
      assert.doesNotMatch(
        (await page.locator('body').innerText()).replace(/^(简体中文|繁體中文|日本語)$/gm, ''),
        /\p{Script=Han}/u
      );
    for (const agent of ['codex', 'claude-code', 'cursor', 'deepseek-harness', 'auto']) {
      await page.selectOption('#mm-agent', agent);
      const { cliVersion: v, cliName, archive, installFromNpm } = catalog;
      const spec = installFromNpm
        ? cliName + '@' + (v.includes('-') ? v : 'latest')
        : 'https://mindmap-plugin.vercel.app/' + archive;
      const command =
        'npx --yes --fetch-retries=0 --fetch-timeout=10000 ' + spec + ' init --agent ' + agent;
      for (const mode of ['assist', 'manual']) {
        await page.locator('[data-how=' + mode + ']').click();
        assert.doesNotMatch(await installer.textContent(), /npm uninstall|@mindmap-plugin\/cli|@magic-inspiration\/mindmap/);
        const tip = installer.locator('.shell-tip');
        assert.equal(await tip.isVisible(), mode === 'manual', label(mode + ' PowerShell hint'));
        if (mode === 'manual') {
          assert.equal(await tip.textContent(), c.ui.powershell.replace('{cmd}', 'npx.cmd').replace('{cli}', 'mindmap-cli.cmd'));
          assert.deepEqual(await tip.locator('code').allTextContents(), ['npx.cmd', 'mindmap-cli.cmd']);
        }
        const field = await page.locator('.text-block').textContent();
        if (mode === 'assist') {
          for (const expected of [
            command,
            'npx --offline --yes ./' + archive + ' init --agent ' + agent,
            'Node.js',
            '22.18.0',
            'mindmap-cli doctor',
            'mindmap-cli --version',
            'mindmap-open',
            v,
          ])
            assert.ok(field.includes(expected), label(expected));
          assert.ok(field.split('\n').includes(command));
          assert.doesNotMatch(field, /undefined|\{\w+\}/);
        } else assert.equal(field, command);
        await page.locator('.copy-act').click();
        assert.equal(
          (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'),
          field,
          label(mode + ' copy')
        );
      }
    }
    if (failures.length) console.log(failures.slice(-2));
    console.log(code, '19 examples · export · 10 clipboard checks · 4 pages × 6 widths', failures.length);
  }
  // The node controls test edited the sample. Confirm discarding those edits.
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#language').selectOption('fr');
  await page.waitForURL(/lang=fr#install/);
  await page.locator('code.text-block').waitFor();
  assert.equal(await page.locator('#mm-agent').inputValue(), 'auto');
  await page.goto(url + '#languages');
  assert.equal(await page.locator('#language').inputValue(), 'fr');
  await page.frameLocator('#editor').locator('[data-embed-view=languages]').waitFor();
  if (failures.length) throw Error(JSON.stringify(failures.slice(0, 40)));
  // Theme and view choices survive a language change. Unsaved edits require consent.
  await page.locator('.theme-next').click();
  const palette = await page.frameLocator('#editor').locator('.mm-workspace').getAttribute('data-palette');
  await page.selectOption('#language', 'es');
  await page.waitForURL(/lang=es#languages/);
  const frame = page.frameLocator('#editor');
  await frame.locator('[data-embed-view=languages][data-palette="' + palette + '"]').waitFor();
  await page.locator('.example-tabs [data-example=mind-map]').click();
  await frame.locator('.node-heading').first().click();
  await frame.locator('textarea[aria-label="mind-map-1 title"]').fill('Mi página');
  let warning;
  page.once('dialog', async (dialog) => {
    warning = dialog.message();
    await dialog.dismiss();
  });
  await page.selectOption('#language', 'en');
  assert.equal(warning, catalog.languages.es.ui.confirmReset);
  assert.equal(await page.locator('#language').inputValue(), 'es');
  assert.equal(
    await frame.locator('.node-heading').first().evaluate(el => el.querySelector('textarea')?.value ?? el.innerText),
    'Mi página'
  );
  console.log('PASS: all languages, deep links, persistence and installer choices');
} finally {
  await browser.close();
  server?.close();
}
