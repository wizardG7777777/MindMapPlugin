import { readFileSync, readdirSync } from 'node:fs';
import type { DocumentModel } from '../src/document.ts';
import { serializeDocument, parseDocument } from '../src/document-codec.ts';
import { descriptions } from './showcase-data.ts';

// Each row is a related group, with the Chinese edition as the source of truth.
// Check lengths and interpolation tokens before shipping any locale.
const groups = `language|demo|gallery|theme|features|install|followBrowser
hero|subtitle|installAction|explore
galleryTitle|galleryNote|play|pause|full|exit|reset
note|exportNote|loading|loadError|editor|footer
tryTheme|chooseTheme|themeError|localNote|editFirst|confirmReset|custom
featuresTitle|featuresNote
natural|naturalNote|views|viewsNote|edit|editNote
offline|offlineNote|share|shareNote|agents|agentsNote
installTitle|installNote|agent|auto|assist|manual|stable|beta
needs|send|paste|copyPrompt|copyCommand|copied|copyHint
ask|withoutNet|verify
restart|tryIt|powershell|download|npm
themes
names
titles
prompts
web
fields
tasks
survey
camp
sports
stats
studio
board
disk
tools
tools2
planning
charts
menus
hints
context
nodeControls
nodeStyles
resizeGrip|resetNodeCount
grips`.split('\n');
const folder = new URL('./locales/', import.meta.url);
const read = (code: string) =>
  readFileSync(new URL(code + '.txt', folder), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split('|'));
const source = read('zh-CN');
const tokens = (s: string) => JSON.stringify(s.match(/\{[a-z]+\}|\*/gi)?.sort() ?? []);
export const locales = readdirSync(folder)
  .filter((f) => f.endsWith('.txt'))
  .map((f) => f.slice(0, -4));

export function edition(code: string, original: DocumentModel) {
  const rows = read(code);
  if (rows.length !== groups.length) throw Error(code + ' incomplete translation');
  const ui: Record<string, string> = {},
    labels: Record<string, string[]> = {},
    terms = new Map<string, string>();
  for (const [i, group] of groups.entries()) {
    const row = rows[i],
      keys = group.split('|');
    if (row.length !== source[i].length || (keys.length > 1 && row.length !== keys.length))
      throw Error(code + ' invalid row ' + group);
    row.forEach((s, j) => {
      const key = source[i][j];
      if (!s.trim() || tokens(s) !== tokens(key) || /[<>]/.test(s))
        throw Error(code + ' ' + group + ' ' + s);
      if (keys.length > 1) ui[keys[j]] = s;
      else if (i <= groups.indexOf('disk')) terms.set(key, s);
    });
    if (keys.length === 1) labels[group] = row;
  }
  const ids = Object.keys(descriptions);
  ids.forEach((id, i) => {
    if (
      code === 'zh-CN' &&
      descriptions[id].some((s, j) => s !== labels[['names', 'titles', 'prompts'][j]][i])
    )
      throw Error('Update locales/zh-CN.txt for ' + id);
  });
  const base = source[groups.indexOf('themes')];
  const chrome: Record<string, string> = {};
  for (const key of [
    'themes',
    'names',
    'tools',
    'tools2',
    'planning',
    'charts',
    'menus',
    'hints',
    'context',
    'nodeControls',
    'nodeStyles',
  ]) {
    source[groups.indexOf(key)].forEach((s, i) => (chrome[s] = labels[key][i]));
  }
  // Expand only the eight complete tooltips. Direction words such as 上
  // should never match unrelated text in the editor.
  const gripTemplate = source[groups.indexOf('resizeGrip|resetNodeCount')][0];
  source[groups.indexOf('grips')].forEach((side, i) => {
    chrome[gripTemplate.replace('{side}', side)] = ui.resizeGrip.replace('{side}', labels.grips[i]);
  });
  if (
    base.length !== 7 ||
    ids.length !== labels.names.length ||
    ids.length !== labels.prompts.length ||
    ids.length !== labels.titles.length
  )
    throw Error('Expected seven palettes');
  const catalog = {
    ui,
    chrome,
    fields: labels.fields,
    survey: labels.survey,
    themes: labels.themes,
    names: labels.names,
    titles: labels.titles,
    prompts: labels.prompts,
  };
  if (code === 'zh-CN') return { catalog, doc: original };
  const dateLabel = (format: Intl.DateTimeFormatOptions, index: number) =>
    new Intl.DateTimeFormat(code, { ...format, timeZone: 'UTC' }).format(Date.UTC(2024, index, 1));
  ['一月', '二月', '三月', '四月', '五月'].forEach((s, i) =>
    terms.set(s, dateLabel({ month: 'short' }, i))
  );
  ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].forEach((s, i) =>
    terms.set(
      s,
      new Intl.DateTimeFormat(code, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + i))
    )
  );
  ['一季度', '二季度', '三季度', '四季度'].forEach((s, i) =>
    terms.set(s, ('fr es pt-BR it'.split(' ').includes(code) ? 'T' : 'Q') + (i + 1))
  );
  terms.set('元', 'CNY');
  terms.set(original.title, 'MindMap · ' + terms.get('可编辑示例'));
  terms.set('第二语言意向 · 模拟问卷', terms.get('第二语言意向') + ' · ' + terms.get('模拟问卷'));
  function translate(value: unknown) {
    if (typeof value !== 'string' || !/\p{Script=Han}/u.test(value)) return value;
    if (/^学员\d+$/.test(value)) return terms.get('学员') + ' ' + value.slice(2);
    if (/^\d+时$/.test(value)) return value.slice(0, -1).padStart(2, '0') + ':00';
    if (!terms.has(value)) throw Error(code + ' missing ' + value);
    return terms.get(value);
  }
  // Translate the document before it enters the editor. Repeated category values,
  // kanban options and balance keys must always be translated together.
  const doc: DocumentModel = JSON.parse(
    JSON.stringify({ ...original, resources: null, themes: undefined }, (_, value) => translate(value))
  );
  doc.resources = original.resources;
  doc.themes = original.themes;
  doc.lang = code;
  // Leave room for wider labels on Latin and Indic cards.
  const layout = doc.views[0].layout!;
  layout.zoom = 1;
  const cards = layout.cards;
  for (const card of Object.values(cards))
    if (card.x) card.x = Math.sign(card.x) * (/^(ja|ko|zh-TW)$/.test(code) ? 335 : 390);
  return { catalog, doc };
}

export function localDocument(doc: DocumentModel) {
  const html = serializeDocument(doc);
  const roundtrip = parseDocument(html);
  if (roundtrip.lang !== doc.lang || roundtrip.views.length !== 19) throw Error('Invalid demo ' + doc.lang);
  return html;
}
