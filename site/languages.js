'use strict';
window.showcaseLanguage = (() => {
  const { languages } = window.mindmapCatalog;
  const codes = Object.keys(languages);
  const find = (tag) => {
    if (!tag) return;
    try {
      const locale = new Intl.Locale(tag.replaceAll('_', '-'));
      // An explicit script takes priority over the regional default.
      if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN';
      return codes.find((c) => c === locale.baseName) || codes.find((c) => c.split('-')[0] === locale.language);
    } catch {
      return undefined;
    }
  };
  const url = new URL(location.href);
  let preferred;
  try {
    preferred = localStorage.getItem('mindmap-language');
  } catch {}
  const browserCode =
    navigator.languages?.map(find).find(Boolean) ||
    find(navigator.language) ||
    find(Intl.DateTimeFormat().resolvedOptions().locale) ||
    'en';
  let selection = find(url.searchParams.get('lang')) || find(preferred) || 'auto';
  const code = selection === 'auto' ? browserCode : selection;
  const { ui: t, chrome, ...lists } = languages[code];
  const rtl = code === 'ar';
  const short = code === 'zh-CN' ? '简体' : code === 'zh-TW' ? '繁體' : code.split('-')[0].toUpperCase();
  const $ = (s) => document.querySelector(s);
  document.documentElement.lang = code;
  document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  const selector = $('#language');
  for (const c of codes) {
    const name =
      c === 'zh-CN'
        ? '简体中文'
        : c === 'zh-TW'
          ? '繁體中文'
          : new Intl.DisplayNames([c], { type: 'language' }).of(c);
    const option = new Option(name, c);
    option.lang = c;
    option.dir = 'auto';
    selector.add(option);
  }
  const browserName = [...selector.options].find((o) => o.value === browserCode).text;
  selector.add(new Option(t.followBrowser + ' · ' + browserName, 'auto'), 0);
  selector.value = selection;
  selector.setAttribute('aria-label', t.language);
  $('.language span').textContent = short;
  const title = 'MindMap · ' + t.hero.replaceAll('*', '');
  document.title = title;
  $('meta[property="og:title"]').content = title;
  $('meta[name=description]').content = $('meta[property="og:description"]').content =
    t.subtitle + ' ' + t.galleryNote;
  const label = (s, value) =>
    document.querySelectorAll(s).forEach((el) => el.setAttribute('aria-label', value));
  label('#mm-show', title);
  label('.logo,nav,[data-page=home]', t.demo);
  label('#theme-list,.theme-more', t.chooseTheme);
  label('.demo-area', t.editor);
  label('.gallery,.example-tabs', t.gallery);
  $('#editor').title = t.editor;
  const write = (s, value) =>
    document.querySelectorAll(s).forEach((el) => {
      const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
      if (!text) throw Error(s);
      text.nodeValue = value;
    });
  const [before, highlight, after] = t.hero.split('*');
  const underline = $('h1 span');
  const stroke = underline.querySelector('svg');
  stroke.replaceChildren(stroke.querySelector('path'));
  underline.replaceChildren(highlight, stroke);
  if (code !== 'zh-CN') $('h1').replaceChildren(before, underline, after);
  for (const [s, key] of Object.entries({
    'nav [data-jump=home]': 'demo',
    'nav [data-jump=gallery]': 'gallery',
    '.theme-next': 'theme',
    'nav [data-jump=features],footer [data-jump=features]': 'features',
    '.install-link,footer [data-jump=install]': 'install',
    '#theme-list p': 'tryTheme',
    '.pitch p': 'subtitle',
    '.cta .primary': 'installAction',
    '.cta .secondary': 'explore',
    '[data-page=gallery] h2': 'galleryTitle',
    '[data-page=gallery] p': 'galleryNote',
    '.local-note': 'note',
    '.restore': 'reset',
    '.boot': 'loading',
    'footer span': 'footer',
    '[data-page=features] h2': 'featuresTitle',
    '[data-page=features] .heading p': 'featuresNote',
    '[data-page=install] h2': 'installTitle',
    '[data-page=install] .heading p': 'installNote',
    '[for=mm-agent]': 'agent',
    '#mm-agent option[value=auto]': 'auto',
    '[data-how=assist]': 'assist',
    '[data-how=manual]': 'manual',
    '.package-link': 'download',
    '.registry-link': 'npm',
    '.expand-editor': 'full',
  }))
    write(s, t[key]);
  $('.demo-controls').dataset.note = t.note;
  $('.pitch p').textContent = t.subtitle;
  const interpolate = (s, values) => s.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  const mono = (s) => '<code dir="ltr">' + s + '</code>';
  let dirty = false;
  function change(state) {
    const auto = selector.value === 'auto';
    const reload = (auto ? browserCode : selector.value) !== code;
    if (reload && (dirty || state.localDocument) && !confirm(t.confirmReset)) {
      selector.value = selection;
      return;
    }
    selection = selector.value;
    const next = new URL(location.href);
    if (auto) next.searchParams.delete('lang');
    else next.searchParams.set('lang', selection);
    try {
      if (auto) localStorage.removeItem('mindmap-language');
      else localStorage.setItem('mindmap-language', selection);
    } catch {}
    if (!reload) {
      history.replaceState(history.state, '', next);
      return;
    }
    try {
      sessionStorage.setItem('mindmap-switch', JSON.stringify({ ...state, url: next.href }));
    } catch {}
    location.assign(next);
  }
  let resume = {};
  try {
    const saved = JSON.parse(sessionStorage.getItem('mindmap-switch'));
    if (saved?.url === location.href) resume = saved;
    sessionStorage.removeItem('mindmap-switch');
  } catch {}

  function bind(doc) {
    dirty = false;
    // Zoom, search, theme changes and view navigation are not content edits.
    // Guard actual edits, including direct manipulation and keyboard shortcuts.
    let drag;
    doc.addEventListener(
      'pointerdown',
      (e) => {
        drag = e.target.closest('.node,.st-plot,.plan-scroll,.toolbar,[data-plan-row],[data-edge-id]')
          ? e
          : null;
      },
      true
    );
    doc.addEventListener(
      'pointerup',
      (e) => {
        if (drag && Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) > 3) dirty = true;
        drag = null;
      },
      true
    );
    doc.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('.mm-context-root button,.plan-toggle button,.toolbar [role=menuitem]'))
          dirty = true;
      },
      true
    );
    doc.addEventListener(
      'input',
      (e) => {
        if (!e.target.closest('select,.viewport-tools,.graph-search')) dirty = true;
      },
      true
    );
    doc.addEventListener(
      'change',
      (e) => {
        if (e.target.matches('.mm-command select,.mm-inline select,input[type=file]')) dirty = true;
      },
      true
    );
    doc.addEventListener(
      'keydown',
      (e) => {
        if (
          ['Delete', 'Backspace', 'Insert'].includes(e.key) ||
          ((e.ctrlKey || e.metaKey) && /^[dvx]$/i.test(e.key)) ||
          (e.target.closest('[data-mark],[data-plan-row]') && e.key.startsWith('Arrow'))
        )
          dirty = true;
      },
      true
    );
    if (code === 'zh-CN') return;
    const style = doc.createElement('style');
    style.textContent = `
      .mm-workspace .mm-head{flex-wrap:nowrap;height:auto;min-height:44px}
      .mm-head button,.mm-head label,.mm-head summary{white-space:nowrap}
      .mm-head .mm-command,.mm-head button{padding-inline:6px;font-size:12px}
      .mm-workspace .plan-line,.mm-workspace .plan-toggle{flex-wrap:wrap}
      .mm-workspace .plan-rail strong{font-size:12px}
      .mm-workspace .mm-theme-scope{flex-wrap:wrap}
      .mm-workspace .mm-head .mm-theme-panel .mm-theme-reset{grid-template-columns:1fr;overflow-wrap:anywhere}
      .mm-context-menu button span{white-space:normal;overflow-wrap:anywhere}
      .mm-workspace .mm-all{white-space:nowrap}
      .mm-workspace .node-heading,.mm-workspace .node-body{overflow-wrap:anywhere}
      @media(max-width:760px){.mm-workspace .mm-head{gap:4px}.mm-head button,.mm-head label{font-size:11px}}
      .mm-head>select{flex:1;min-width:0;text-overflow:ellipsis}
      .mm-workspace .mm-file-panel button{white-space:normal;text-align:start}
      @media(max-width:840px){
        .mm-head .mm-spacer{flex:none}
        .mm-head .mm-command span,.mm-head .mm-mode span{display:none}
        .mm-head .mm-command,.mm-head>button{flex:none}
      }
      @media(max-width:600px){
        .mm-head>button.mm-icon:first-of-type{display:none}
        .mm-workspace .mm-head .mm-theme,.mm-workspace .mm-head .mm-cta{font-size:0;gap:0;padding-inline:5px}
        .mm-workspace .mm-head :is(.mm-theme,.mm-cta)>svg{display:block}
        .mm-workspace .mm-head{padding-inline:5px;gap:3px}
        .mm-workspace .mm-head>select{max-width:none}
      }
      ${rtl ? '.mm-head,.mm-tabs,.mm-file,.node-heading,.node-body,.mm-inline{direction:rtl}.mm-file-panel{left:auto;right:0}' : ''}`;
    doc.head.append(style);
    const dict = {
      任务: lists.fields[8],
      移动任务: lists.fields[8] + ' ↔',
      调整开始日: lists.fields[9],
      调整工期: lists.fields[10],
      拖到后续任务: chrome['连接后续任务'],
      拖到直属下级: chrome['连接直属下级'],
      连线说明: chrome['连线'],
      流量: lists.survey[3],
      流出: lists.survey[1],
      流入: lists.survey[2],
      流向与金额: lists.names[3],
      个对象: chrome['节点'],
      条关系: chrome['连线'],
      线宽表示权重: '↔ ∝ ' + lists.fields[13],
      '实线有向 / 虚线无向': '━━ ' + chrome['有向连线'] + ' / ┈┈ ' + chrome['无向连线'],
      扇区: lists.names[4],
      总计: chrome['合计'],
      轮廓: lists.names[5],
      柱子: lists.names[6],
      分段: lists.names[8],
      收支项: lists.names[9],
      差额: chrome['结余'],
      散点: chrome['数据点'],
      '保留手动日期。': chrome['手动'],
      '检查依赖和资源冲突，保留手动日期。': chrome['检查冲突'],
      '自动顺延前置依赖与同一资源的冲突任务。': chrome['自动排程'],
      '点按文字或数值直接修改，拖动任务条调整排期。':
        chrome['点击图形或标签即可编辑'] + ' · ↔ ' + lists.fields[8],
      '拖到目标点添加有向连线，按住 Shift 添加无向连线':
        chrome['有向连线'] + ' / Shift · ' + chrome['无向连线'],
      '拖白点连线 · 选中后拖右下角方块缩放 · 拖动圆心移位':
        chrome['选中后拖白点连线 · 拖动圆心移位'] + ' · ◩ ' + chrome['缩放'],
      调整分箱宽度: chrome['拖动白点改变分箱宽度 · 单击柱形修改样本'],
      调整分界线: chrome['拖动分界时'],
      左右拖动调整柱宽: '↔ ' + lists.names[6],
      上下拖动调整数值: '↕ ' + lists.fields[13],
      打开: chrome['打开…'],
      选择数据集主题: t.chooseTheme,
      边: chrome['连线'],
      关系: chrome['连线'],
      图内查找: chrome['查找'],
      查找词: chrome['查找'],
      画布: t.editor,
      新建后续任务: chrome['新建'] + ' · ' + lists.fields[8],
      新建下级: chrome['新建'] + ' · ' + chrome['子项'],
      跨图删除: chrome['在各图删除所选对象'],
      下一项: chrome['下一个'],
      上一项: chrome['上一个'],
      只读: chrome['阅读模式'],
      拖动方块缩放气泡: chrome['缩放'] + ' ◩',
      关闭消息: chrome['关闭'],
      改接: chrome['调整'],
      后续: chrome['连接后续任务'],
      '删除会同步到其他视图。': chrome['删除会同步到其他视图'],
      来源: chrome['查看来源'],
      上一条来源: chrome['上一个'],
      下一条来源: chrome['下一个'],
      编辑笔记: chrome['编辑'] + ' · ' + lists.fields[3],
      清除笔记: chrome['删除'] + ' · ' + lists.fields[3],
      编辑连线说明: chrome['编辑'] + ' · ' + chrome['连线'],
      ...chrome,
      主题: t.theme,
      节点关系图: lists.names[0],
      差额柱状图: lists.names[9],
      至: '–',
      分列: '',
      天: lists.fields[11],
      应用于: '',
      的全部视图: '',
      切换页面: t.gallery,
      打开其他图: chrome['打开…'],
      文件与导出: chrome['文件'],
      可切换视图: chrome['全部视图'],
      画布缩放: chrome['缩放'],
      图画布: t.editor,
      图工具栏: t.editor,
      图连线: chrome['连线'],
      展开节点: chrome['展开详情'],
      收起节点: chrome['收起详情'],
      选择主题: t.chooseTheme,
      对照视图: chrome['对照'],
      排程方式: lists.names[2],
      分箱数: chrome['组'],
      阅读时锁定图形: chrome['阅读模式'],
      首次保存时选择文件位置: chrome['保存'],
      修改轴标题: chrome['编辑'],
      点击修改图表标题: chrome['编辑'],
      下载保存: chrome['下载副本'],
      点选图形查看: chrome['阅读'],
      当前为阅读模式: chrome['阅读模式'],
    };
    const expression = new RegExp(
      Object.keys(dict)
        .sort((a, b) => b.length - a.length)
        .map((k) => k.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&'))
        .join('|'),
      'gu'
    );
    const translate = (s) => {
      const reset = s.match(/^仅清除当前视图 (\d+) 个节点的固定色(，保存前可撤销)?$/);
      if (reset) return interpolate(t.resetNodeCount, { count: reset[1] }) +
        (reset[2] ? ' · ' + chrome['保存前可撤销'] : '');
      return /^(单击扇区或拖动|单击或沿指标轴|拖左右边调整|拖动点调整数值)/u.test(s)
        ? chrome['点击图形或标签即可编辑']
        : s
            .replace(/^按$/, '')
            .replace(/^(\d+) 项$/, '$1')
            .replace(
              /删除会同步到其他视图，同时删除 (\d+) 条关联线。/,
              (_, n) => chrome['删除会同步到其他视图'] + ' · ' + n + ' ' + chrome['连线']
            )
            .replace(/第(\d+)周/g, (_, n) =>
              /^(ja|zh-TW)$/.test(code) ? n + dict['周'] : dict['周'] + ' ' + n
            )
            .replace(
              expression,
              (k, i, text) =>
                dict[k] + (/^(新建|复制|删除|添加)$/.test(k) && i + k.length < text.length ? ' ' : '')
            );
    };
    // The serialized examples already carry translated data. Only adapt the
    // controls rendered by the stock embedded editor, never its input values.
    const attrs = ['title', 'aria-label', 'aria-description', 'placeholder', 'label'];
    function apply(node) {
      if (node.nodeType === 3) {
        const s = node.nodeValue;
        if (
          !/\p{Script=Han}/u.test(s) ||
          node.parentElement?.closest(
            'textarea,script,style,[contenteditable],.node,.mm-title,[data-plan-field=label],.mm-head>select,.mm-tabs button'
          )
        )
          return;
        const next = translate(s);
        if (next !== s) node.nodeValue = next;
      } else if (node.nodeType === 1) {
        for (const key of attrs) {
          const s = node.getAttribute(key);
          if (s && /\p{Script=Han}/u.test(s)) {
            const next = translate(s);
            if (next !== s) node.setAttribute(key, next);
          }
        }
      }
    }
    function adapt(node) {
      apply(node);
      const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      while (walker.nextNode()) apply(walker.currentNode);
    }
    const observer = new MutationObserver((records) => {
      observer.disconnect();
      for (const record of records) {
        if (record.type === 'childList') record.addedNodes.forEach(adapt);
        else apply(record.target);
      }
      observe();
    });
    function observe() {
      observer.observe(doc.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeFilter: attrs,
      });
    }
    adapt(doc.body);
    observe();
  }
  return { code, selector, change, resume, bind, t, lists, interpolate, mono };
})();
