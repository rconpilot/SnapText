const OFFSCREEN_URL = 'offscreen/offscreen.html';
const CONTEXT_MENU_ID = 'snaptext-ocr-image';

const unlockedTabs = new Set();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'SnapText: Extract text from image',
      contexts: ['image']
    });
  });

  chrome.storage.local.get(['ocrLang', 'autoCopy'], (res) => {
    const defaults = {};
    if (!res.ocrLang) defaults.ocrLang = 'eng+fas';
    if (typeof res.autoCopy !== 'boolean') defaults.autoCopy = false;
    if (Object.keys(defaults).length) {
      chrome.storage.local.set(defaults);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  unlockedTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    unlockedTabs.delete(tabId);
  }
});

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  );
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function ensureContentScript(tabId) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'PING' });
    if (ping && ping.ok) return true;
  } catch {

  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/content.js']
  });
  return true;
}

async function setMainWorldUnlock(tabId, enabled) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: 'MAIN',
    args: [enabled],
    func: (shouldEnable) => {
      window.__snapTextUnlockEnabled = shouldEnable;

      const blockedEvents = ['selectstart', 'copy', 'cut', 'contextmenu', 'dragstart'];

      if (!window.__snapTextUnlockInstalled) {
        window.__snapTextUnlockInstalled = true;

        const unblockHandler = (e) => {
          if (!window.__snapTextUnlockEnabled) return;
          e.stopImmediatePropagation();
          e.stopPropagation();
        };

        const keydownHandler = (e) => {
          if (!window.__snapTextUnlockEnabled) return;
          const key = (e.key || '').toLowerCase();
          if ((e.ctrlKey || e.metaKey) && (key === 'c' || key === 'a' || key === 'x')) {
            e.stopImmediatePropagation();
            e.stopPropagation();
          }
        };

        blockedEvents.forEach((evt) => {
          window.addEventListener(evt, unblockHandler, true);
          document.addEventListener(evt, unblockHandler, true);
        });
        window.addEventListener('keydown', keydownHandler, true);
        document.addEventListener('keydown', keydownHandler, true);
      }

      if (shouldEnable) {
        const props = ['onselectstart', 'oncopy', 'oncut', 'oncontextmenu', 'ondragstart', 'onmousedown'];
        props.forEach((p) => {
          try { document[p] = null; } catch {}
          try { if (document.body) document.body[p] = null; } catch {}
        });
      }
    }
  });
}

let creatingOffscreen = null;
async function ensureOffscreenDocument() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
  });
  if (existing.length > 0) return;

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  creatingOffscreen = chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['WORKERS'],
    justification: 'Run local Tesseract.js WebAssembly OCR worker off the main thread.'
  });

  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function checkEngineInstalled() {
  try {
    const res = await fetch(chrome.runtime.getURL('lib/tesseract/tesseract.min.js'));
    return res.ok;
  } catch {
    return false;
  }
}

async function getPrefs() {
  const res = await chrome.storage.local.get(['ocrLang', 'autoCopy']);
  return {
    lang: res.ocrLang || 'eng+fas',
    autoCopy: typeof res.autoCopy === 'boolean' ? res.autoCopy : false
  };
}

async function toggleUnlockOnTab(tab) {
  if (!tab || isRestrictedUrl(tab.url)) {
    return { ok: false, error: 'Cannot run on this browser page.' };
  }
  const nextState = !unlockedTabs.has(tab.id);
  await ensureContentScript(tab.id);
  await setMainWorldUnlock(tab.id, nextState);
  await chrome.tabs.sendMessage(tab.id, {
    type: 'SET_UNLOCK_CSS',
    enabled: nextState
  });

  if (nextState) {
    unlockedTabs.add(tab.id);
  } else {
    unlockedTabs.delete(tab.id);
  }

  return { ok: true, enabled: nextState };
}

async function startSnipOnTab(tab) {
  if (!tab || isRestrictedUrl(tab.url)) {
    return { ok: false, error: 'Cannot capture this browser page.' };
  }
  const prefs = await getPrefs();
  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, {
    type: 'ACTIVATE_SNIP',
    autoCopy: prefs.autoCopy
  });
  return { ok: true };
}

async function startImagePickerOnTab(tab) {
  if (!tab || isRestrictedUrl(tab.url)) {
    return { ok: false, error: 'Cannot pick images on this browser page.' };
  }
  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: 'ACTIVATE_IMAGE_PICKER' });
  return { ok: true };
}

async function runOcrPipeline({ tabId, windowId, imageDataUrl, imageUrl, rect, dpr, source }) {
  const prefs = await getPrefs();
  let dataUrl = imageDataUrl || null;
  let cropRect = rect || null;

  try {
    if (!dataUrl && !imageUrl) {
      dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } else if (!dataUrl && imageUrl) {
      try {
        const resp = await fetch(imageUrl);
        if (!resp.ok) throw new Error('Fetch failed');
        const blob = await resp.blob();
        dataUrl = await blobToDataUrl(blob);
        cropRect = null;
      } catch {
        if (rect && rect.width > 4 && rect.height > 4) {
          dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
        } else {
          throw new Error('Could not access image due to site restrictions. Try Snip Area instead.');
        }
      }
    }

    await ensureOffscreenDocument();

    const result = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'RUN_OCR',
      imageDataUrl: dataUrl,
      rect: cropRect,
      dpr: dpr || 1,
      lang: prefs.lang,
      tabId
    });

    dataUrl = null;

    if (!result || !result.ok) {
      chrome.tabs.sendMessage(tabId, {
        type: 'OCR_RESULT',
        ok: false,
        error: result?.error || 'OCR failed.',
        code: result?.code || 'OCR_ERROR'
      }).catch(() => {});
      return;
    }

    const cleanedText = (result.text || '').trim();

    if (cleanedText) {
      await chrome.storage.local.set({
        lastResult: {
          text: cleanedText,
          source: source || 'ocr',
          lang: prefs.lang,
          timestamp: Date.now()
        }
      });
    }

    chrome.tabs.sendMessage(tabId, {
      type: 'OCR_RESULT',
      ok: true,
      mode: 'ocr',
      text: cleanedText,
      confidence: result.confidence,
      autoCopy: prefs.autoCopy
    }).catch(() => {});
  } catch (err) {
    dataUrl = null;
    chrome.tabs.sendMessage(tabId, {
      type: 'OCR_RESULT',
      ok: false,
      error: err?.message || 'Unexpected error during capture.'
    }).catch(() => {});
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab || isRestrictedUrl(tab.url)) return;
  try {
    await ensureContentScript(tab.id);
    chrome.tabs.sendMessage(tab.id, {
      type: 'OCR_CONTEXT_IMAGE',
      srcUrl: info.srcUrl
    });
  } catch {}
});

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab || isRestrictedUrl(tab.url)) return;

  if (command === 'screenshot-ocr') {
    await startSnipOnTab(tab);
  } else if (command === 'image-ocr') {
    await startImagePickerOnTab(tab);
  } else if (command === 'toggle-unlock') {
    await toggleUnlockOnTab(tab);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'OCR_PROGRESS' && msg.tabId) {
    chrome.tabs.sendMessage(msg.tabId, {
      type: 'OCR_PROGRESS',
      status: msg.status,
      progress: msg.progress
    }).catch(() => {});
    return;
  }

  if (msg.type === 'GET_STATE') {
    (async () => {
      const tab = await getActiveTab();
      const restricted = !tab || isRestrictedUrl(tab.url);
      const engineReady = await checkEngineInstalled();
      const stored = await chrome.storage.local.get(['ocrLang', 'autoCopy', 'lastResult']);
      sendResponse({
        ok: true,
        restricted,
        unlockEnabled: tab ? unlockedTabs.has(tab.id) : false,
        engineReady,
        ocrLang: stored.ocrLang || 'eng+fas',
        autoCopy: typeof stored.autoCopy === 'boolean' ? stored.autoCopy : false,
        lastResult: stored.lastResult || null
      });
    })();
    return true;
  }

  if (msg.type === 'START_SNIP') {
    (async () => {
      const tab = await getActiveTab();
      sendResponse(await startSnipOnTab(tab));
    })();
    return true;
  }

  if (msg.type === 'START_IMAGE_PICKER') {
    (async () => {
      const tab = await getActiveTab();
      sendResponse(await startImagePickerOnTab(tab));
    })();
    return true;
  }

  if (msg.type === 'TOGGLE_UNLOCK') {
    (async () => {
      const tab = await getActiveTab();
      sendResponse(await toggleUnlockOnTab(tab));
    })();
    return true;
  }

  if (msg.type === 'SAVE_DOM_RESULT') {
    if (msg.text) {
      chrome.storage.local.set({
        lastResult: {
          text: msg.text,
          source: 'dom',
          lang: 'auto',
          timestamp: Date.now()
        }
      });
    }
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'CAPTURE_REGION_OCR' && sender.tab) {
    runOcrPipeline({
      tabId: sender.tab.id,
      windowId: sender.tab.windowId,
      imageDataUrl: null,
      imageUrl: null,
      rect: msg.rect,
      dpr: msg.dpr,
      source: 'snip-ocr'
    });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'CAPTURE_IMAGE_OCR' && sender.tab) {
    runOcrPipeline({
      tabId: sender.tab.id,
      windowId: sender.tab.windowId,
      imageDataUrl: msg.imageDataUrl || null,
      imageUrl: msg.imageUrl || null,
      rect: msg.rect || null,
      dpr: msg.dpr || 1,
      source: 'image-ocr'
    });
    sendResponse({ ok: true });
    return;
  }
});
