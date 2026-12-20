// Headless Chromium normally hides native scrollbars, masking width lost to the gutter.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium, firefox} from 'playwright-core';
import {charts} from '../../scripts/chart-api.ts';

const channel=process.argv.includes('--edge')?'msedge':'chrome';
const browser=process.argv.includes('--firefox') ? await firefox.launch()
  : await chromium.launch({channel,ignoreDefaultArgs:['--hide-scrollbars']});
const dir=await mkdtemp(join(tmpdir(),'mindmap-scroll-'));
try {
  const file=join(dir,'preview.html');
  const initial=charts.create(file,'正文滚动测试');
  const text='把标题改成「已保存」\n按 Ctrl+S 保存原文件';
  initial.chart.datasets[0].rows[0].values.card=text;
  charts.save(file,initial);
  const page=await browser.newPage({viewport:{width:1050,height:800}});
  page.setDefaultTimeout(5000);
  await page.goto(pathToFileURL(file).href);
  const node=page.locator('article.node').first();
  const body=node.locator('.node-body');
  const editor=body.locator('textarea');
  const preview=body.locator('.card p').first();
  const measure=()=>body.evaluate(el=>({
    height:el.clientHeight, width:el.clientWidth, scroll:el.scrollHeight,
    gutter:el.offsetWidth-el.clientWidth,
  }));
  async function editAndExit(value) {
    await body.click();
    await editor.waitFor();
    if(value!==undefined){
      await editor.fill(value);
      assert.equal(await editor.inputValue(),value);
    }
    await page.mouse.click(110,650);
    await preview.waitFor();
  }

  await preview.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const before=await measure();
  assert.equal(before.scroll,before.height);
  // Markdown folds this soft line break into a space, but the textarea has two lines.
  await editAndExit();
  assert.deepEqual(await measure(),before,'the preview must recover its full width on blur');
  await editAndExit('Test info 1');
  const short=await measure();
  assert.equal(short.scroll,short.height);
  await editAndExit('多行正文可正常滚动。'.repeat(80));
  const long=await measure();
  assert.ok(long.scroll>long.height);
  assert.ok(await body.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0;}));
  await editAndExit(text);
  assert.deepEqual(await measure(),before,'shortening a long card must release the scrollbar');
  console.log('Preview restored after blur and shortening. Long content scrolls.',{before,long});
} finally {
  await browser.close();
  await rm(dir,{recursive:true,force:true});
}
