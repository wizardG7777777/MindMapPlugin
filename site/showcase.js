'use strict';
(() => {
  const root = document.getElementById('mm-show'),
    q = (s) => root.querySelector(s),
    all = (s) => [...root.querySelectorAll(s)];
  const icons = {
    up: 'M6 18 18 6M7 6h11v11',
    right: 'M3 12h17m-6-6 6 6-6 6',
    left: 'M21 12H4m6-6-6 6 6 6',
    download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
    spark: 'M10 3Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 3ZM19 2v6M16 5h6',
    tree: 'M9 12h4m-1 0V5h4m-4 7v7h4M2 9h7v6H2zM16 2h6v6h-6zM16 16h6v6h-6z',
    bubble:
      'M10 13a5 5 0 1 1 0-10 5 5 0 1 1 0 10Zm7 7a4 4 0 1 1 0-8 4 4 0 1 1 0 8ZM6 21a2 2 0 1 1 0-4 2 2 0 1 1 0 4Z',
    gantt: 'M3 3v18h18M7 6h7m-4 5h9m-5 5h7',
    flow: 'M3 4c8 0 10 14 18 14M3 8c8 0 10 14 18 14M3 20c8 0 10-16 18-16M3 16c8 0 10-12 18-12',
    grid: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    play: 'M6 4v16l13-8z',
    stop: 'M8 5v14M16 5v14',
    copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
    info: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20ZM12 11v5m0-9v.1',
    file: 'M5 2h9l5 5v15H5ZM13 2v6h6M8 14h8m-8 4h5',
    edit: 'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M14 20h7',
    layers: 'M12 2 1 8l11 6 11-6zM2 12l10 6 10-6M2 16l10 6 10-6',
    cloud: 'M6 17a5 5 0 0 1-1-9m4-4a7 7 0 0 1 10 6c4 1 4 6 1 7M3 3l18 18',
    link: 'M10 7 7 7 2 12l5 5h3M14 7h3l5 5-5 5h-3M8 12h8',
    check: 'M3 12l6 6L21 6',
  };
  const icon = (k, n = 18) =>
    `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="${k === 'play' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${k === 'stop' ? 3.6 : 1.85}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
  all('[data-icon]').forEach(
    (e) => (e.innerHTML = icon(e.dataset.icon, e.dataset.icon === 'spark' ? 23 : 17))
  );
  const { entries, themes: packs, cliName, cliVersion, archive, installFromNpm } = window.mindmapCatalog;
  const { code, selector, change, resume, bind, t, lists, interpolate, mono } = window.showcaseLanguage;
  entries.forEach((e, i) =>
    Object.assign(e, { name: lists.names[i], title: lists.titles[i], prompt: lists.prompts[i] })
  );
  const themes = packs.map((t, i) => [lists.themes[i], ...t.colors.map((color) => color.slice(1))]);
  const agent = q('#mm-agent'),
    frame = q('#editor'),
    stage = q('.demo-area');
  const entryById = new Map(entries.map((e) => [e.id, e]));
  let page = 'home',
    chosen = entries[0],
    theme = packs.findIndex((t) => t.id === 'ocean'),
    method = 'assist';
  let playing = false,
    timer,
    observer,
    connected = false,
    localDocument = false;
  if (resume.agent) agent.value = resume.agent;
  if (resume.method) method = resume.method;
  if (resume.id) chosen = entryById.get(resume.id) || chosen;
  selector.onchange = () => change({ agent: agent.value, id: chosen?.id, method, theme, localDocument });
  const featureData = [
    ['spark', t.natural, t.naturalNote],
    ['layers', t.views, t.viewsNote],
    ['edit', t.edit, t.editNote],
    ['cloud', t.offline, t.offlineNote],
    ['file', t.share, t.shareNote],
    ['link', t.agents, t.agentsNote],
  ];
  q('.feature-grid').innerHTML = featureData
    .map(
      (d) =>
        `<div class="feature"><span data-icon="${d[0]}">${icon(d[0], 22)}</span><h3>${d[1]}</h3><p>${d[2]}</p></div>`
    )
    .join('');
  // The site owns the shell only. All content, selection and history live in the native editor.
  function scenery() {
    const pack = packs[theme],
      night = pack.id === 'miami-night';
    const accent = pack.colors[0];
    pack.colors.slice(0, 3).forEach((color, index) => root.style.setProperty('--series-' + index, color));
    root.style.setProperty(
      '--key',
      night ? '#ff9bdc' : 'light-dark(' + accent + ',color-mix(in srgb,' + accent + ' 48%,#defbf4))'
    );
    root.style.setProperty('--green', 'var(--key)');
    root.style.setProperty(
      '--base',
      night ? '#332358' : 'color-mix(in srgb,' + accent + ' 10%,var(--paper))'
    );
    root.dataset.dark = String(night);
    document.querySelector('meta[name="theme-color"]').content = accent;
  }
  function requestEditor(detail) {
    if (!connected) return true;
    const workspace = frame.contentDocument?.querySelector('[data-embed-view]');
    if (!workspace) return false;
    return !workspace.dispatchEvent(new CustomEvent('mindmap:navigate', { detail, cancelable: true }));
  }
  function updateTabs() {
    stage.dataset.kind = chosen?.kind ?? '';
    q('.prompt').textContent = localDocument ? t.localNote : chosen?.prompt || t.custom;
    q('.demo-info span').textContent = localDocument ? t.localNote : t.exportNote;
    const quick = entries.slice(0, 4);
    if (chosen && !quick.includes(chosen)) quick[3] = chosen;
    q('.example-tabs').innerHTML =
      quick
        .map(
          (e) =>
            '<button data-example="' +
            e.id +
            '" aria-pressed="' +
            (e === chosen && !localDocument) +
            '">' +
            e.name +
            '</button>'
        )
        .join('') +
      '<button data-jump="gallery">' +
      icon('grid', 15) +
      t.gallery +
      '</button>';
    all('.gallery [data-example]').forEach((button) =>
      button.setAttribute('aria-pressed', String(chosen?.id === button.dataset.example && !localDocument))
    );
    q('.play').disabled = !connected || localDocument;
  }
  q('.gallery').innerHTML = entries
    .map(
      (e) =>
        '<button data-example="' +
        e.id +
        '"><strong>' +
        e.name +
        '</strong><small>' +
        e.title +
        '</small></button>'
    )
    .join('');
  function address(push = false) {
    const slug = page === 'home' ? chosen?.id || 'home' : page;
    if (location.hash.slice(1) !== slug) history[push ? 'pushState' : 'replaceState'](null, '', '#' + slug);
  }
  function playLabel() {
    q('.play').innerHTML =
      icon(playing ? 'stop' : 'play', 15) + '<span>' + (playing ? t.pause : t.play) + '</span>';
    q('.play').setAttribute('aria-label', playing ? t.pause : t.play);
    q('.play').setAttribute('aria-pressed', String(playing));
  }
  function pause() {
    playing = false;
    clearInterval(timer);
    playLabel();
  }
  function display() {
    root.dataset.section = page;
    all('[data-page]').forEach((el) => (el.hidden = el.dataset.page !== page));
    all('header [data-jump]').forEach((b) => {
      if (b.dataset.jump === page) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    stage.hidden = page !== 'home' && page !== 'gallery';
    if (page === 'install') instructions();
    updateTabs();
  }
  function selectExample(entry, push = false) {
    if (!entry || !requestEditor({ view: entry.id })) {
      pause();
      q('.prompt').textContent = t.editFirst;
      return false;
    }
    chosen = entry;
    display();
    address(push);
    return true;
  }
  function syncEditor() {
    const workspace = frame.contentDocument?.querySelector('.mm-workspace');
    if (!workspace) return;
    if (!connected) {
      connected = true;
      q('.boot').hidden = true;
      if (!requestEditor({ view: chosen?.id, theme: packs[theme].id, initialize: true })) {
        q('.boot').hidden = false;
        q('.boot').textContent = t.loadError;
      }
      updateTabs();
      return;
    }
    const id = workspace.dataset.embedView;
    const previous = localDocument;
    localDocument = !id;
    const next = entryById.get(id);
    if (previous !== localDocument || next !== chosen) {
      chosen = next;
      updateTabs();
      if (!localDocument && page === 'home') address();
    }
    const index = packs.findIndex((t) => t.id === workspace.dataset.palette);
    if (!localDocument && index >= 0 && index !== theme) applyTheme(index, false);
  }
  function expand(on) {
    stage.classList.toggle('expanded', on);
    document.body.classList.toggle('editing', on);
    const b = q('.expand-editor');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? t.exit : t.full;
  }
  function loadEditor() {
    pause();
    connected = false;
    localDocument = false;
    observer?.disconnect();
    q('.boot').hidden = false;
    updateTabs();
    q('.boot').textContent = t.loading;
    frame.src = code === 'zh-CN' ? './demo.html' : './demo-' + code + '.html';
  }
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc || !doc.querySelector('#mindmap-data')) {
      q('.boot').textContent = t.loadError;
      return;
    }
    bind(doc);
    // The host receives navigation metadata only. It never copies the edited data.
    observer?.disconnect();
    observer = new MutationObserver(syncEditor);
    observer.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-embed-view', 'data-palette'],
    });
    doc.addEventListener(
      'pointerdown',
      () => {
        if (playing) pause();
        setListOpen(false);
      },
      true
    );
    doc.addEventListener('keydown', (e) => {
      if (playing) pause();
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !doc.querySelector('.mm-inline,.mm-context-root,.mm-theme-panel,.mm-file[open]')
      )
        expand(false);
    });
    syncEditor();
  });
  const switcher = q('.theme-switch');
  const more = q('.theme-more');
  const list = q('#theme-list');
  const hint = q('#theme-hint');
  const preference = 'mindmap-showcase-theme';
  let hintTimer;

  q('.theme-options').innerHTML = themes
    .map(
      ([name, a, b, c], i) =>
        `<button type="button" data-tint="${i}">
       <span class="theme-colors" aria-hidden="true" style="--series-0:#${a};--series-1:#${b};--series-2:#${c}"><i></i><i></i><i></i></span>
       ${name}${icon('check', 16)}
     </button>`
    )
    .join('');

  function setListOpen(open) {
    list.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    hint.classList.remove('show');
  }

  function showHint(message, duration) {
    hint.textContent = message;
    hint.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hint.classList.remove('show');
      hint.textContent = nextThemeHint();
    }, duration);
  }

  function nextThemeHint() {
    return t.theme + ' → ' + themes[(theme + 1) % themes.length][0];
  }

  function applyTheme(index, remember = true) {
    if (remember) {
      pause();
      if (!requestEditor({ theme: packs[index].id })) {
        setListOpen(false);
        showHint(t.themeError, 3000);
        return;
      }
    }
    theme = index;
    scenery();
    const name = themes[theme][0];
    hint.textContent = nextThemeHint();
    q('.theme-next').setAttribute('aria-label', t.theme + ' · ' + name);
    all('[data-tint]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset.tint) === theme))
    );
    if (!remember) return;
    setListOpen(false);
    showHint(name, 1800);
    try {
      localStorage.setItem(preference, packs[theme].id);
    } catch {
      // The switch still works when storage is disabled.
    }
  }

  q('.theme-next').addEventListener('click', () => applyTheme((theme + 1) % themes.length));
  more.addEventListener('click', () => setListOpen(list.hidden));
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[data-tint]');
    if (!option) return;
    applyTheme(Number(option.dataset.tint));
    more.focus({ preventScroll: true });
  });
  switcher.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!list.hidden) more.focus({ preventScroll: true });
      setListOpen(false);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const options = all('[data-tint]');
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const current = options.indexOf(event.target);
    setListOpen(true);
    options[current < 0 ? theme : (current + step + options.length) % options.length].focus();
  });
  function dismissThemes(event) {
    if (!switcher.contains(event.target)) setListOpen(false);
  }
  document.addEventListener('pointerdown', dismissThemes);
  document.addEventListener('focusin', dismissThemes);
  function instructions() {
    const which = agent.selectedOptions[0].textContent;
    const assisted = method === 'assist';
    all('[data-how]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.how === method)));
    const preview = cliVersion.includes('-');
    const channel = preview ? t.beta : t.stable;
    q('.install-version').textContent = `${channel} ${cliVersion}`;
    q('.package-link').href = './' + archive;
    const npm = q('.registry-link');
    npm.hidden = !installFromNpm;
    if (installFromNpm) npm.href = `https://www.npmjs.com/package/${cliName}/v/${cliVersion}`;
    const npmSpec = `${cliName}@${preview ? cliVersion : 'latest'}`;
    const spec = installFromNpm ? npmSpec : `https://mindmap-plugin.vercel.app/${archive}`;
    const command = `npx --yes --fetch-retries=0 --fetch-timeout=10000 ${spec} init --agent ${agent.value}`;
    const offline = `npx --offline --yes ./${archive} init --agent ${agent.value}`;
    const checks = { version: 'mindmap-cli --version', doctor: 'mindmap-cli doctor', v: cliVersion };
    const prompt = [
      interpolate(t.ask, { agent: which, channel }),
      command,
      t.withoutNet,
      offline,
      interpolate(t.verify, checks),
    ].join('\n');
    const node =
      '<a href="https://nodejs.org/' +
      (code === 'zh-CN' ? 'zh-cn' : 'en') +
      '/download" target="_blank" rel="noopener noreferrer">Node.js</a>';
    const verification = interpolate(t.verify, {
      ...checks,
      version: mono(checks.version),
      doctor: mono(checks.doctor),
    });
    q('.steps').innerHTML = `<ol>
      <li>${interpolate(t.needs, { node, source: installFromNpm ? 'npm' : 'mindmap-plugin.vercel.app' })}</li>
      <li>${assisted ? t.send : t.paste}
        ${assisted ? '<div class="text-block" dir="auto"></div>' : '<code class="text-block" dir="ltr"></code>'}
        <button class="copy-act">${icon('copy', 15)}${assisted ? t.copyPrompt : t.copyCommand}</button>
      </li>
      <li>${assisted ? '' : verification} ${t.restart} ${t.tryIt}</li>
    </ol>${assisted ? '' : '<p class="shell-tip">' + interpolate(t.powershell, { cmd: mono('npx.cmd'), cli: mono('mindmap-cli.cmd') }) + '</p>'}`;
    q('.text-block').textContent = assisted ? prompt : command;
  }
  function loadRoute() {
    pause();
    setListOpen(false);
    expand(false);
    const slug = location.hash.slice(1);
    if (slug === 'theme') history.replaceState(null, '', location.pathname + location.search);
    const target = entryById.get(slug);
    if (target && connected) {
      page = 'home';
      selectExample(target);
      return;
    }
    if (target) chosen = target;
    page = ['gallery', 'features', 'install'].includes(slug) ? slug : 'home';
    display();
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.jump) {
      pause();
      expand(false);
      page = d.jump;
      display();
      address(true);
      window.scrollTo(0, 0);
      return;
    }
    if (d.example) {
      pause();
      const library = page === 'gallery';
      if (selectExample(entryById.get(d.example), true) && library && innerWidth < 900)
        stage.scrollIntoView({ block: 'start' });
      return;
    }
    if (d.how) {
      method = d.how;
      instructions();
      return;
    }
    if (b.classList.contains('play')) {
      if (playing) {
        pause();
        return;
      }
      playing = true;
      playLabel();
      const next = () => selectExample(entries[(entries.indexOf(chosen) + 1) % 4]);
      if (next()) timer = setInterval(next, 6500);
      return;
    }
    if (b.classList.contains('expand-editor')) {
      pause();
      expand(!stage.classList.contains('expanded'));
      return;
    }
    if (b.classList.contains('restore')) {
      pause();
      if (confirm(t.confirmReset)) {
        chosen = chosen || entries[0];
        loadEditor();
        address();
      }
      return;
    }
    if (b.classList.contains('copy-act')) {
      const field = q('.text-block'),
        selection = window.getSelection(),
        rng = document.createRange();
      rng.selectNodeContents(field);
      selection.removeAllRanges();
      selection.addRange(rng);
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {}
      b.innerHTML = ok ? icon('check', 15) + t.copied : icon('copy', 15) + t.copyHint;
    }
  });
  agent.onchange = () => {
    instructions();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  window.addEventListener('hashchange', loadRoute);
  try {
    const saved = localStorage.getItem(preference);
    const index = packs.findIndex((p) => p.id === saved || p.name === saved);
    if (index >= 0) theme = index;
  } catch {
    // Default to 碧湖 when storage is unavailable.
  }
  if (packs[resume.theme]) theme = resume.theme;
  applyTheme(theme, false);
  loadRoute();
  if (page === 'home') showHint(t.tryTheme, 5200);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') expand(false);
  });
  loadEditor();
})();
