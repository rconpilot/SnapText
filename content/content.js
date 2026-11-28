(() => {
  if (window.__snapTextLoaded) return;
  window.__snapTextLoaded = true;

  const UNLOCK_STYLE_ID = 'snaptext-unlock-selection-style';
  const HOST_ID = 'snaptext-shadow-host';

  let shadowHost = null;
  let shadowRoot = null;
  let activeMode = null;
  let cleanupModeFn = null;
  let toastDismissTimer = null;
  let lastSnipRect = null;

  function ensureShadowUI() {
    if (shadowHost && document.documentElement.contains(shadowHost)) {
      return shadowRoot;
    }

    shadowHost = document.createElement('div');
    shadowHost.id = HOST_ID;
    shadowHost.style.cssText =
      'position:fixed;inset:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    shadowRoot = shadowHost.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        --bg: #ffffff;
        --surface: #f4f4f5;
        --border: #e4e4e7;
        --border-strong: #d4d4d8;
        --ink: #18181b;
        --ink-muted: #71717a;
        --btn-bg: #18181b;
        --btn-ink: #fafafa;
        --btn-hover: #27272a;
        --ok: #15803d;
        --ok-bg: #f0fdf4;
        --err: #b91c1c;
        --err-bg: #fef2f2;
        --shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      }

      @media (prefers-color-scheme: dark) {
        :host {
          --bg: #141416;
          --surface: #1e1e21;
          --border: #2c2c30;
          --border-strong: #3f3f46;
          --ink: #fafafa;
          --ink-muted: #a1a1aa;
          --btn-bg: #fafafa;
          --btn-ink: #111113;
          --btn-hover: #e4e4e7;
          --ok: #4ade80;
          --ok-bg: rgba(34, 197, 94, 0.12);
          --err: #f87171;
          --err-bg: rgba(239, 68, 68, 0.12);
          --shadow: 0 16px 40px rgba(0, 0, 0, 0.50), 0 2px 8px rgba(0, 0, 0, 0.25);
        }
      }

      * {
        box-sizing: border-box;
      }

      .st-snip-backdrop {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        cursor: crosshair;
        pointer-events: auto;
        user-select: none;
        background: rgba(0, 0, 0, 0.44);
        transition: background 120ms ease;
        z-index: 2147483646;
      }

      .st-snip-backdrop.dragging {
        background: transparent;
      }

      .st-snip-box {
        position: fixed;
        display: none;
        border: 1.5px solid #ffffff;
        box-shadow:
          0 0 0 99999px rgba(0, 0, 0, 0.46),
          0 0 0 1px rgba(0, 0, 0, 0.35) inset;
        border-radius: 2px;
        pointer-events: none;
      }

      .st-snip-dims {
        position: fixed;
        display: none;
        padding: 3px 7px;
        border-radius: 5px;
        background: #18181b;
        color: #fafafa;
        font-size: 11px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        border: 1px solid rgba(255, 255, 255, 0.14);
        pointer-events: none;
        z-index: 2147483647;
      }

      .st-block-hover {
        position: fixed;
        display: none;
        border: 1.5px dashed rgba(255, 255, 255, 0.9);
        background: rgba(255, 255, 255, 0.08);
        border-radius: 5px;
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
        pointer-events: none;
        z-index: 2147483646;
        transition: left 60ms ease-out, top 60ms ease-out, width 60ms ease-out, height 60ms ease-out;
      }

      .st-hint-pill {
        position: fixed;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 7px 12px;
        border-radius: 8px;
        background: #18181b;
        color: #fafafa;
        font-size: 12px;
        font-weight: 500;
        letter-spacing: -0.01em;
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        pointer-events: none;
        z-index: 2147483647;
        animation: stFadeIn 140ms ease;
        transition: opacity 120ms ease;
      }

      .st-hint-pill.faded {
        opacity: 0;
      }

      .st-kbd {
        padding: 1px 5px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.14);
        font-size: 10.5px;
        font-weight: 600;
        color: #e4e4e7;
      }

      .st-img-highlight {
        position: fixed;
        display: none;
        border: 2px solid #18181b;
        outline: 1.5px solid #ffffff;
        background: rgba(24, 24, 27, 0.08);
        border-radius: 4px;
        pointer-events: none;
        z-index: 2147483646;
        transition: all 60ms ease-out;
      }

      .st-img-badge {
        position: absolute;
        top: 6px;
        left: 6px;
        padding: 3px 8px;
        border-radius: 5px;
        background: #18181b;
        color: #fafafa;
        font-size: 11px;
        font-weight: 500;
        white-space: nowrap;
      }

      .st-card {
        position: fixed;
        right: 18px;
        bottom: 18px;
        width: 340px;
        max-width: calc(100vw - 32px);
        background: var(--bg);
        color: var(--ink);
        border-radius: 10px;
        border: 1px solid var(--border);
        box-shadow: var(--shadow);
        padding: 12px;
        pointer-events: auto;
        z-index: 2147483647;
        animation: stSlideUp 170ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }

      .st-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }

      .st-card-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: var(--ink);
      }

      .st-tag {
        display: inline-flex;
        align-items: center;
        padding: 2px 6px;
        border-radius: 4px;
        background: var(--surface);
        border: 1px solid var(--border);
        color: var(--ink-muted);
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.01em;
      }

      .st-tag.ok {
        background: var(--ok-bg);
        border-color: transparent;
        color: var(--ok);
      }

      .st-tag.err {
        background: var(--err-bg);
        border-color: transparent;
        color: var(--err);
      }

      .st-close-btn {
        all: unset;
        cursor: pointer;
        width: 22px;
        height: 22px;
        display: grid;
        place-items: center;
        border-radius: 5px;
        color: var(--ink-muted);
        font-size: 15px;
        transition: background 100ms ease, color 100ms ease;
      }

      .st-close-btn:hover {
        background: var(--surface);
        color: var(--ink);
      }

      .st-progress-track {
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: var(--surface);
        overflow: hidden;
        margin: 6px 0 5px;
      }

      .st-progress-bar {
        height: 100%;
        width: 10%;
        background: var(--ink);
        transition: width 140ms ease;
      }

      .st-progress-meta {
        font-size: 11px;
        color: var(--ink-muted);
        text-transform: capitalize;
      }

      .st-textarea {
        width: 100%;
        min-height: 78px;
        max-height: 200px;
        resize: vertical;
        border: 1px solid var(--border);
        border-radius: 7px;
        background: var(--surface);
        color: var(--ink);
        font-family: inherit;
        font-size: 12.5px;
        line-height: 1.55;
        padding: 8px 10px;
        outline: none;
        user-select: text !important;
        -webkit-user-select: text !important;
      }

      .st-textarea:focus {
        border-color: var(--border-strong);
        background: var(--bg);
      }

      .st-card-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 8px;
        gap: 8px;
      }

      .st-meta {
        font-size: 11px;
        color: var(--ink-muted);
        font-variant-numeric: tabular-nums;
      }

      .st-btn-row {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .st-btn {
        all: unset;
        cursor: pointer;
        padding: 5px 11px;
        border-radius: 6px;
        background: var(--btn-bg);
        color: var(--btn-ink);
        font-size: 11.5px;
        font-weight: 600;
        transition: background 100ms ease, transform 80ms ease;
      }

      .st-btn:hover {
        background: var(--btn-hover);
      }

      .st-btn:active {
        transform: scale(0.97);
      }

      .st-btn.copied {
        background: var(--ok);
        color: #ffffff;
      }

      .st-btn-ghost {
        all: unset;
        cursor: pointer;
        padding: 5px 8px;
        border-radius: 6px;
        border: 1px solid var(--border);
        background: transparent;
        color: var(--ink-muted);
        font-size: 11px;
        font-weight: 500;
        transition: background 100ms ease, color 100ms ease;
      }

      .st-btn-ghost:hover {
        background: var(--surface);
        color: var(--ink);
      }

      .st-msg-body {
        font-size: 12px;
        line-height: 1.5;
        color: var(--ink-muted);
      }

      @keyframes stSlideUp {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }

      @keyframes stFadeIn {
        from { opacity: 0; transform: translate(-50%, -4px); }
        to { opacity: 1; transform: translate(-50%, 0); }
      }
    `;

    shadowRoot.appendChild(style);
    document.documentElement.appendChild(shadowHost);
    return shadowRoot;
  }

  async function copyTextToClipboard(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}

    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function removeCard() {
    if (toastDismissTimer) {
      clearTimeout(toastDismissTimer);
      toastDismissTimer = null;
    }
    if (!shadowRoot) return;
    const existing = shadowRoot.querySelector('.st-card');
    if (existing) existing.remove();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showMiniNotice(title, subtitle, duration = 2000) {
    const root = ensureShadowUI();
    removeCard();

    const card = document.createElement('div');
    card.className = 'st-card';
    card.innerHTML = `
      <div class="st-card-head" style="margin-bottom:4px;">
        <div class="st-card-title"><span>${escapeHtml(title)}</span></div>
        <button class="st-close-btn" aria-label="Close">&times;</button>
      </div>
      <div class="st-msg-body">${escapeHtml(subtitle)}</div>
    `;
    card.querySelector('.st-close-btn').addEventListener('click', removeCard);
    root.appendChild(card);

    if (duration > 0) {
      toastDismissTimer = setTimeout(removeCard, duration);
    }
  }

  function showProgressCard(status = 'Preparing OCR…', pct = 8) {
    const root = ensureShadowUI();
    let card = root.querySelector('.st-card[data-kind="progress"]');

    if (!card) {
      removeCard();
      card = document.createElement('div');
      card.className = 'st-card';
      card.dataset.kind = 'progress';
      card.innerHTML = `
        <div class="st-card-head">
          <div class="st-card-title">
            <span>SnapText</span>
            <span class="st-tag">OCR</span>
          </div>
          <button class="st-close-btn" aria-label="Close">&times;</button>
        </div>
        <div class="st-progress-track"><div class="st-progress-bar"></div></div>
        <div class="st-progress-meta"></div>
      `;
      card.querySelector('.st-close-btn').addEventListener('click', removeCard);
      root.appendChild(card);
    }

    const bar = card.querySelector('.st-progress-bar');
    const meta = card.querySelector('.st-progress-meta');
    if (bar) bar.style.width = `${Math.max(8, Math.min(100, pct))}%`;
    if (meta) meta.textContent = `${status} · ${Math.max(0, Math.min(100, pct))}%`;
  }

  async function showResultCard({ ok, text, error, confidence, autoCopy, mode, canRetryOcr }) {
    const root = ensureShadowUI();
    removeCard();

    const card = document.createElement('div');
    card.className = 'st-card';

    if (!ok) {
      card.innerHTML = `
        <div class="st-card-head">
          <div class="st-card-title">
            <span>SnapText</span>
            <span class="st-tag err">Error</span>
          </div>
          <button class="st-close-btn" aria-label="Close">&times;</button>
        </div>
        <div class="st-msg-body">${escapeHtml(error || 'Could not extract text.')}</div>
      `;
      card.querySelector('.st-close-btn').addEventListener('click', removeCard);
      root.appendChild(card);
      return;
    }

    if (!text) {
      card.innerHTML = `
        <div class="st-card-head">
          <div class="st-card-title">
            <span>SnapText</span>
            <span class="st-tag">Empty</span>
          </div>
          <button class="st-close-btn" aria-label="Close">&times;</button>
        </div>
        <div class="st-msg-body">No readable text found in the selected region.</div>
      `;
      card.querySelector('.st-close-btn').addEventListener('click', removeCard);
      root.appendChild(card);
      toastDismissTimer = setTimeout(removeCard, 3500);
      return;
    }

    let copied = false;
    if (autoCopy) {
      copied = await copyTextToClipboard(text);
    }

    const words = text.split(/\s+/).filter(Boolean).length;
    const methodLabel = mode === 'dom' ? 'Direct' : 'OCR';
    const confStr = mode !== 'dom' && typeof confidence === 'number' ? ` · ${confidence}%` : '';

    card.innerHTML = `
      <div class="st-card-head">
        <div class="st-card-title">
          <span>SnapText</span>
          <span class="st-tag">${methodLabel}</span>
          ${copied ? '<span class="st-tag ok">Copied</span>' : ''}
        </div>
        <button class="st-close-btn" aria-label="Close">&times;</button>
      </div>
      <textarea class="st-textarea" dir="auto" spellcheck="false"></textarea>
      <div class="st-card-foot">
        <span class="st-meta">${words} ${words === 1 ? 'word' : 'words'}${confStr}</span>
        <div class="st-btn-row">
          ${canRetryOcr ? '<button class="st-btn-ghost" data-act="ocr" title="Run image OCR instead">OCR</button>' : ''}
          <button class="st-btn ${copied ? 'copied' : ''}" data-act="copy">${copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
    `;

    const textarea = card.querySelector('.st-textarea');
    const copyBtn = card.querySelector('[data-act="copy"]');
    const ocrBtn = card.querySelector('[data-act="ocr"]');
    textarea.value = text;

    copyBtn.addEventListener('click', async () => {
      const success = await copyTextToClipboard(textarea.value);
      if (success) {
        copyBtn.textContent = 'Copied';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('copied');
        }, 1500);
      }
    });

    if (ocrBtn && lastSnipRect) {
      ocrBtn.addEventListener('click', () => {
        const rectToOcr = lastSnipRect;
        removeCard();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            showProgressCard('Capturing region…', 10);
            chrome.runtime.sendMessage({
              type: 'CAPTURE_REGION_OCR',
              rect: rectToOcr,
              dpr: window.devicePixelRatio || 1
            });
          });
        });
      });
    }

    card.querySelector('.st-close-btn').addEventListener('click', removeCard);
    root.appendChild(card);
  }

  function setUnlockCss(enabled) {
    const existing = document.getElementById(UNLOCK_STYLE_ID);
    if (enabled) {
      if (!existing) {
        const style = document.createElement('style');
        style.id = UNLOCK_STYLE_ID;
        style.textContent = `
          *, *::before, *::after {
            -webkit-user-select: text !important;
            -moz-user-select: text !important;
            -ms-user-select: text !important;
            user-select: text !important;
            -webkit-touch-callout: default !important;
          }
        `;
        (document.head || document.documentElement).appendChild(style);
      }
      showMiniNotice('Selection unlocked', 'Highlight and copy any text on this page.');
    } else {
      if (existing) existing.remove();
      showMiniNotice('Selection restored', 'Default page behavior is back.');
    }
  }

  function rectsIntersect(a, b) {
    return !(
      a.right < b.x ||
      a.left > b.x + b.width ||
      a.bottom < b.y ||
      a.top > b.y + b.height
    );
  }

  function isVisuallyHiddenElement(el, cs) {

    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    if (parseFloat(cs.opacity) <= 0.01) return true;
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clip === 'rect(1px, 1px, 1px, 1px)') return true;
    if (cs.clipPath && (cs.clipPath.includes('inset(50%)') || cs.clipPath.includes('inset(100%)'))) return true;
    if (cs.fontSize === '0px') return true;

    const overflowHidden =
      cs.overflow === 'hidden' ||
      cs.overflow === 'clip' ||
      cs.overflowX === 'hidden' ||
      cs.overflowY === 'hidden';
    if (overflowHidden) {
      const box = el.getBoundingClientRect();
      if (box.width <= 2 || box.height <= 2) return true;
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName;
    if (
      tag === 'SCRIPT' ||
      tag === 'STYLE' ||
      tag === 'NOSCRIPT' ||
      tag === 'TEMPLATE' ||
      tag === 'TEXTAREA' ||
      tag === 'INPUT' ||
      tag === 'SELECT'
    ) {
      return false;
    }
    if (el.id === HOST_ID || el.closest(`#${HOST_ID}`)) return false;

    let cur = el;
    while (cur && cur !== document.documentElement) {
      if (cur.hasAttribute && cur.hasAttribute('hidden')) return false;
      const cs = window.getComputedStyle(cur);
      if (isVisuallyHiddenElement(cur, cs)) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  function isPointVisibleInAncestors(el, cx, cy) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const cs = window.getComputedStyle(cur);
      const clips =
        cs.overflow === 'hidden' ||
        cs.overflow === 'clip' ||
        cs.overflow === 'scroll' ||
        cs.overflow === 'auto' ||
        cs.overflowX === 'hidden' ||
        cs.overflowY === 'hidden' ||
        cs.overflowY === 'auto' ||
        cs.overflowY === 'scroll';
      if (clips) {
        const b = cur.getBoundingClientRect();
        if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) {
          return false;
        }
      }
      cur = cur.parentElement;
    }

    const topEl = document.elementFromPoint(cx, cy);
    if (!topEl) return false;
    return topEl === el || el.contains(topEl) || topEl.contains(el);
  }

  function extractDomTextInRect(rect, rootEl = document.body) {
    const hits = [];
    const range = document.createRange();
    let order = 0;

    const walker = document.createTreeWalker(
      rootEl || document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          if (!isElementVisible(node.parentElement)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let node;
    while ((node = walker.nextNode())) {
      range.selectNodeContents(node);
      const nodeBox = range.getBoundingClientRect();
      if (nodeBox.width === 0 || nodeBox.height === 0 || !rectsIntersect(nodeBox, rect)) {
        continue;
      }

      const parentEl = node.parentElement;
      const text = node.nodeValue;
      const tokenRegex = /\S+/g;
      let m;
      while ((m = tokenRegex.exec(text)) !== null) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;

        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (
          cx >= rect.x &&
          cx <= rect.x + rect.width &&
          cy >= rect.y &&
          cy <= rect.y + rect.height &&
          isPointVisibleInAncestors(parentEl, cx, cy)
        ) {
          hits.push({
            text: m[0],
            top: r.top,
            bottom: r.bottom,
            cy,
            order: order++
          });
        }
      }
    }

    range.detach?.();
    if (hits.length === 0) return '';

    const lines = [];
    for (const h of hits) {
      let placed = false;
      for (const line of lines) {
        const tolerance = Math.max(8, (line.bottom - line.top) * 0.55);
        if (Math.abs(h.cy - line.cy) <= tolerance) {
          line.items.push(h);
          line.top = Math.min(line.top, h.top);
          line.bottom = Math.max(line.bottom, h.bottom);
          line.cy = (line.top + line.bottom) / 2;
          placed = true;
          break;
        }
      }
      if (!placed) {
        lines.push({ top: h.top, bottom: h.bottom, cy: h.cy, items: [h] });
      }
    }

    lines.sort((a, b) => a.top - b.top);
    return lines
      .map((line) =>
        line.items
          .sort((a, b) => a.order - b.order)
          .map((i) => i.text)
          .join(' ')
      )
      .join('\n')
      .trim();
  }

  function cancelActiveMode() {
    if (cleanupModeFn) {
      cleanupModeFn();
      cleanupModeFn = null;
    }
    activeMode = null;
  }

  const BLOCK_TAGS = new Set([
    'P', 'LI', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'TD', 'TH', 'FIGCAPTION', 'DD', 'DT', 'SUMMARY', 'ARTICLE'
  ]);

  function findTextBlockAtPoint(x, y) {
    const stack = document.elementsFromPoint(x, y);
    const hit = stack.find(
      (el) => el && el.id !== HOST_ID && !el.closest(`#${HOST_ID}`) && el !== document.documentElement && el !== document.body
    );
    if (!hit) return null;

    let candidate = null;
    let cur = hit;

    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (!isElementVisible(cur)) {
        cur = cur.parentElement;
        continue;
      }

      const r = cur.getBoundingClientRect();
      const tooSmall = r.width < 18 || r.height < 12;
      const tooHuge = r.width > window.innerWidth * 0.92 && r.height > window.innerHeight * 0.85;

      if (!tooSmall && !tooHuge) {
        const text = (cur.innerText || '').trim();
        if (text.length > 0) {
          if (BLOCK_TAGS.has(cur.tagName)) {
            return cur;
          }

          const cs = window.getComputedStyle(cur);
          if (!candidate && (cs.display !== 'inline' || cur.tagName === 'CODE' || cur.tagName === 'A')) {
            candidate = cur;
          }
        }
      }

      cur = cur.parentElement;
    }

    return candidate;
  }

  function activateSnipMode(autoCopyPref = false) {
    cancelActiveMode();
    activeMode = 'snip';

    const root = ensureShadowUI();
    const backdrop = document.createElement('div');
    backdrop.className = 'st-snip-backdrop';

    const blockHover = document.createElement('div');
    blockHover.className = 'st-block-hover';

    const box = document.createElement('div');
    box.className = 'st-snip-box';

    const dims = document.createElement('div');
    dims.className = 'st-snip-dims';

    const hint = document.createElement('div');
    hint.className = 'st-hint-pill';
    hint.innerHTML = `<span>Drag area or click block</span><span class="st-kbd">Esc</span>`;

    root.appendChild(backdrop);
    root.appendChild(blockHover);
    root.appendChild(box);
    root.appendChild(dims);
    root.appendChild(hint);

    let pointerDown = false;
    let hasDragged = false;
    let startX = 0;
    let startY = 0;
    let currentRect = null;

    let hoveredBlock = null;
    let hoverRafPending = false;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const updateHoveredBlock = () => {
      hoverRafPending = false;
      if (pointerDown || activeMode !== 'snip') return;

      const block = findTextBlockAtPoint(lastMouseX, lastMouseY);
      hoveredBlock = block;

      if (!block) {
        blockHover.style.display = 'none';
        return;
      }

      const r = block.getBoundingClientRect();
      blockHover.style.display = 'block';
      blockHover.style.left = `${r.left - 3}px`;
      blockHover.style.top = `${r.top - 2}px`;
      blockHover.style.width = `${r.width + 6}px`;
      blockHover.style.height = `${r.height + 4}px`;
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      pointerDown = true;
      hasDragged = false;
      startX = e.clientX;
      startY = e.clientY;
      currentRect = { x: startX, y: startY, width: 0, height: 0 };
    };

    const onMouseMove = (e) => {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;

      if (!pointerDown) {
        if (!hoverRafPending) {
          hoverRafPending = true;
          requestAnimationFrame(updateHoveredBlock);
        }
        return;
      }

      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (!hasDragged && dist > 6) {
        hasDragged = true;
        blockHover.style.display = 'none';
        backdrop.classList.add('dragging');
        hint.classList.add('faded');
        box.style.display = 'block';
      }

      if (!hasDragged) return;

      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      currentRect = { x, y, width, height };

      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;

      dims.style.display = 'block';
      dims.textContent = `${Math.round(width)} × ${Math.round(height)}`;
      const dimLeft = Math.min(window.innerWidth - 90, x + width - 70);
      const dimTop = y + height + 10 > window.innerHeight - 30 ? Math.max(8, y - 28) : y + height + 8;
      dims.style.left = `${Math.max(8, dimLeft)}px`;
      dims.style.top = `${dimTop}px`;
    };

    const onMouseUp = (e) => {
      if (!pointerDown) return;
      pointerDown = false;

      if (hasDragged) {
        const finalRect = currentRect;
        cleanup();

        if (!finalRect || finalRect.width < 10 || finalRect.height < 10) {
          return;
        }

        lastSnipRect = finalRect;
        const domText = extractDomTextInRect(finalRect);
        if (domText) {
          chrome.runtime.sendMessage({ type: 'SAVE_DOM_RESULT', text: domText }).catch(() => {});
          showResultCard({
            ok: true,
            mode: 'dom',
            text: domText,
            autoCopy: autoCopyPref,
            canRetryOcr: true
          });
          return;
        }

        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            showProgressCard('Capturing region…', 10);
            chrome.runtime.sendMessage({
              type: 'CAPTURE_REGION_OCR',
              rect: finalRect,
              dpr: window.devicePixelRatio || 1
            });
          });
        });
        return;
      }

      const targetBlock = hoveredBlock || findTextBlockAtPoint(e.clientX, e.clientY);
      if (!targetBlock) return;

      const r = targetBlock.getBoundingClientRect();
      const blockRect = {
        x: Math.max(0, r.left),
        y: Math.max(0, r.top),
        width: Math.min(window.innerWidth, r.right) - Math.max(0, r.left),
        height: Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top)
      };

      cleanup();
      lastSnipRect = blockRect;

      const blockText = extractDomTextInRect(blockRect, targetBlock);
      if (blockText) {
        chrome.runtime.sendMessage({ type: 'SAVE_DOM_RESULT', text: blockText }).catch(() => {});
        showResultCard({
          ok: true,
          mode: 'dom',
          text: blockText,
          autoCopy: autoCopyPref,
          canRetryOcr: true
        });
      }
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
      }
    };

    const cleanup = () => {
      backdrop.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      blockHover.remove();
      box.remove();
      dims.remove();
      hint.remove();
      if (activeMode === 'snip') activeMode = null;
      cleanupModeFn = null;
    };

    cleanupModeFn = cleanup;
    backdrop.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('keydown', onKeyDown, true);
  }

  function findImageTarget(el) {
    let node = el;
    while (node && node !== document.documentElement) {
      if (node.tagName === 'IMG' || node.tagName === 'CANVAS' || node.tagName === 'SVG') {
        const rect = node.getBoundingClientRect();
        if (rect.width >= 24 && rect.height >= 24) return node;
      }
      const bg = window.getComputedStyle(node).backgroundImage;
      if (bg && bg !== 'none' && bg.includes('url(')) {
        const rect = node.getBoundingClientRect();
        if (rect.width >= 32 && rect.height >= 32 && rect.width < window.innerWidth * 0.98) {
          return node;
        }
      }
      node = node.parentElement;
    }
    return null;
  }

  function tryExtractLocalDataUrl(el) {
    try {
      if (el.tagName === 'CANVAS') {
        return el.toDataURL('image/png');
      }
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0) {
        const c = document.createElement('canvas');
        c.width = el.naturalWidth;
        c.height = el.naturalHeight;
        c.getContext('2d').drawImage(el, 0, 0);
        const url = c.toDataURL('image/png');
        c.width = 0;
        c.height = 0;
        return url;
      }
    } catch {}
    return null;
  }

  function getClampedViewportRect(el) {
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left);
    const y = Math.max(0, r.top);
    const right = Math.min(window.innerWidth, r.right);
    const bottom = Math.min(window.innerHeight, r.bottom);
    return {
      x,
      y,
      width: Math.max(0, right - x),
      height: Math.max(0, bottom - y)
    };
  }

  function extractBackgroundUrl(el) {
    const bg = window.getComputedStyle(el).backgroundImage || '';
    const match = bg.match(/url\(["']?([^"')]+)["']?\)/);
    return match ? match[1] : null;
  }

  function triggerOcrForElement(el) {
    const imageDataUrl = tryExtractLocalDataUrl(el);
    const imageUrl =
      el.tagName === 'IMG'
        ? el.currentSrc || el.src || null
        : extractBackgroundUrl(el);
    const rect = getClampedViewportRect(el);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        showProgressCard('Reading image…', 10);
        chrome.runtime.sendMessage({
          type: 'CAPTURE_IMAGE_OCR',
          imageDataUrl,
          imageUrl,
          rect,
          dpr: window.devicePixelRatio || 1
        });
      });
    });
  }

  function activateImagePickerMode() {
    cancelActiveMode();
    activeMode = 'image-picker';

    const root = ensureShadowUI();
    const highlight = document.createElement('div');
    highlight.className = 'st-img-highlight';
    highlight.innerHTML = `<div class="st-img-badge">Extract text</div>`;

    const hint = document.createElement('div');
    hint.className = 'st-hint-pill';
    hint.innerHTML = `<span>Click any image to OCR</span><span class="st-kbd">Esc</span>`;

    root.appendChild(highlight);
    root.appendChild(hint);

    let hoveredEl = null;

    const onMouseMove = (e) => {
      const target = findImageTarget(e.target);
      hoveredEl = target;
      if (!target) {
        highlight.style.display = 'none';
        return;
      }
      const r = target.getBoundingClientRect();
      highlight.style.display = 'block';
      highlight.style.left = `${r.left}px`;
      highlight.style.top = `${r.top}px`;
      highlight.style.width = `${r.width}px`;
      highlight.style.height = `${r.height}px`;
    };

    const onClick = (e) => {
      const target = hoveredEl || findImageTarget(e.target);
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      cleanup();
      triggerOcrForElement(target);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKeyDown, true);
      highlight.remove();
      hint.remove();
      if (activeMode === 'image-picker') activeMode = null;
      cleanupModeFn = null;
    };

    cleanupModeFn = cleanup;
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKeyDown, true);
  }

  function handleContextImage(srcUrl) {
    if (!srcUrl) return;
    const imgs = Array.from(document.querySelectorAll('img'));
    const match = imgs.find((img) => img.currentSrc === srcUrl || img.src === srcUrl);

    if (match) {
      triggerOcrForElement(match);
    } else {
      showProgressCard('Reading image…', 10);
      chrome.runtime.sendMessage({
        type: 'CAPTURE_IMAGE_OCR',
        imageDataUrl: null,
        imageUrl: srcUrl,
        rect: null,
        dpr: window.devicePixelRatio || 1
      });
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'PING':
        sendResponse({ ok: true });
        return;

      case 'SET_UNLOCK_CSS':
        setUnlockCss(Boolean(msg.enabled));
        sendResponse({ ok: true });
        return;

      case 'ACTIVATE_SNIP':
        activateSnipMode(Boolean(msg.autoCopy));
        sendResponse({ ok: true });
        return;

      case 'ACTIVATE_IMAGE_PICKER':
        activateImagePickerMode();
        sendResponse({ ok: true });
        return;

      case 'OCR_CONTEXT_IMAGE':
        handleContextImage(msg.srcUrl);
        sendResponse({ ok: true });
        return;

      case 'OCR_PROGRESS':
        showProgressCard(msg.status, msg.progress);
        return;

      case 'OCR_RESULT':
        showResultCard({ ...msg, canRetryOcr: false });
        return;
    }
  });
})();
