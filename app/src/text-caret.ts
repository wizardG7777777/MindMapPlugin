type ValueRange = { getBoundingClientRect(): DOMRect; disconnect(): void };
type TextInput = HTMLTextAreaElement & { createValueRange?(start: number, end: number): ValueRange };

/** Both renderers measure the complete line, including the text following the caret. */
export function attachTextCaret(input: TextInput, caret: HTMLElement) {
  let mirror: HTMLDivElement | undefined;
  let composing = false;
  const hide = () => {
    caret.hidden = true;
    input.removeAttribute('data-drawn-caret');
  };
  function insertionRect() {
    const index = input.selectionEnd;
    if (input.createValueRange) {
      const range = input.createValueRange(index, index);
      try {
        const rect = range.getBoundingClientRect();
        if (rect.height) return rect;
      } finally { range.disconnect(); }
    }
    // Older browser hosts do not expose textarea value ranges.
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.className = 'caret-mirror';
      mirror.setAttribute('aria-hidden', 'true');
      input.after(mirror);
    }
    const style = getComputedStyle(input);
    for (const key of ['font', 'line-height', 'letter-spacing', 'white-space', 'overflow-wrap', 'word-break',
      'direction', 'text-align', 'tab-size', 'padding', 'border', 'text-transform']) {
      mirror.style.setProperty(key, style.getPropertyValue(key));
    }
    const text = input.value + '\u200b';
    if (mirror.textContent !== text) mirror.textContent = text;
    mirror.scrollTop = input.scrollTop;
    mirror.scrollLeft = input.scrollLeft;
    const range = document.createRange();
    range.setStart(mirror.firstChild!, index);
    range.collapse(true);
    return range.getBoundingClientRect();
  }
  function update() {
    if (document.activeElement !== input || !document.hasFocus() || composing || input.selectionStart !== input.selectionEnd) {
      hide();
      return;
    }
    const box = input.getBoundingClientRect();
    const scale = box.width / parseFloat(getComputedStyle(input).width);
    if (!(scale > 0)) return hide();
    const rect = insertionRect();
    const top = Math.max(rect.top, box.top), bottom = Math.min(rect.bottom, box.bottom);
    if (bottom <= top || rect.left < box.left - 1 || rect.left > box.right + 1) return hide();
    const x = Math.max(0, Math.min(rect.left - box.left, box.width - 2));
    caret.style.left = x / scale + 'px';
    caret.style.top = (top - box.top) / scale + 'px';
    caret.style.width = 2 / scale + 'px';
    caret.style.height = (bottom - top) / scale + 'px';
    caret.hidden = false;
    input.setAttribute('data-drawn-caret', '');
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  for (const event of ['focus', 'blur', 'input', 'selectionchange', 'scroll']) input.addEventListener(event, update, options);
  document.addEventListener('selectionchange', update, options);
  window.addEventListener('blur', hide, options);
  window.addEventListener('focus', update, options);
  input.addEventListener('compositionstart', () => { composing = true; hide(); }, options);
  input.addEventListener('compositionend', () => { composing = false; update(); }, options);
  const observer = new ResizeObserver(update);
  observer.observe(input);
  update();
  return { update, dispose() { events.abort(); observer.disconnect(); mirror?.remove(); hide(); } };
}
