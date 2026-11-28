let cachedWorker = null;
let cachedLang = null;
let activeTabId = null;

function emitProgress(status, progress) {
  if (!activeTabId) return;
  chrome.runtime.sendMessage({
    type: 'OCR_PROGRESS',
    tabId: activeTabId,
    status,
    progress: Math.round((progress || 0) * 100)
  }).catch(() => {});
}

async function hasLocalLangData(lang) {
  const parts = lang.split('+').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    try {
      const res = await fetch(chrome.runtime.getURL(`lib/tesseract/lang/${part}.traineddata.gz`), {
        method: 'HEAD'
      });
      if (!res.ok) return false;
    } catch {
      return false;
    }
  }
  return parts.length > 0;
}

async function getWorker(lang) {
  if (typeof window.Tesseract === 'undefined') {
    const err = new Error(
      'Local Tesseract.js engine is not installed. Run scripts/setup-ocr.ps1 (Windows) or scripts/setup-ocr.sh (macOS/Linux).'
    );
    err.code = 'ENGINE_MISSING';
    throw err;
  }

  if (cachedWorker && cachedLang === lang) {
    return cachedWorker;
  }

  if (cachedWorker) {
    try {
      await cachedWorker.terminate();
    } catch {}
    cachedWorker = null;
    cachedLang = null;
  }

  const useLocalLang = await hasLocalLangData(lang);
  const options = {
    workerPath: chrome.runtime.getURL('lib/tesseract/worker.min.js'),
    corePath: chrome.runtime.getURL('lib/tesseract/'),
    workerBlobURL: false,
    logger: (m) => {
      if (m && typeof m.progress === 'number') {
        emitProgress(m.status || 'recognizing', m.progress);
      }
    }
  };

  if (useLocalLang) {
    options.langPath = chrome.runtime.getURL('lib/tesseract/lang/');
  }

  emitProgress('loading model', 0.12);
  cachedWorker = await window.Tesseract.createWorker(lang, 1, options);
  cachedLang = lang;
  return cachedWorker;
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode captured image.'));
    img.src = dataUrl;
  });
}

function clearCanvas(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  canvas.width = 0;
  canvas.height = 0;
}

async function prepareImageCanvas(imageDataUrl, rect, dpr) {
  const img = await loadImage(imageDataUrl);
  const canvas = document.getElementById('ocr-canvas') || document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (rect && rect.width > 0 && rect.height > 0) {
    const scale = dpr || 1;
    sx = Math.max(0, Math.round(rect.x * scale));
    sy = Math.max(0, Math.round(rect.y * scale));
    sw = Math.min(img.naturalWidth - sx, Math.round(rect.width * scale));
    sh = Math.min(img.naturalHeight - sy, Math.round(rect.height * scale));
  }

  if (sw <= 2 || sh <= 2) {
    throw new Error('Selected region is too small.');
  }

  let upscale = 1;
  if (sw < 900 || sh < 180) {
    upscale = Math.min(3, Math.floor(2600 / Math.max(sw, sh)) || 2);
    upscale = Math.max(2, upscale);
  }

  const pad = 24;
  const dw = Math.round(sw * upscale);
  const dh = Math.round(sh * upscale);

  canvas.width = dw + pad * 2;
  canvas.height = dh + pad * 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, pad, pad, dw, dh);

  const innerData = ctx.getImageData(pad, pad, dw, dh);
  const d = innerData.data;
  let lumSum = 0;
  const totalPixels = dw * dh;
  const step = Math.max(1, Math.floor(totalPixels / 8000));
  let sampled = 0;

  for (let i = 0; i < totalPixels; i += step) {
    const idx = i * 4;
    lumSum += 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
    sampled++;
  }
  const avgLum = sampled ? lumSum / sampled : 255;
  const isDarkBg = avgLum < 128;

  const contrast = 1.28;
  for (let i = 0; i < d.length; i += 4) {
    let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (isDarkBg) g = 255 - g;
    g = (g - 128) * contrast + 128;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    d[i] = d[i + 1] = d[i + 2] = g;
    d[i + 3] = 255;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.putImageData(innerData, pad, pad);

  return canvas;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen' || msg.type !== 'RUN_OCR') return;

  (async () => {
    activeTabId = msg.tabId || null;
    let canvas = null;
    try {
      emitProgress('enhancing image', 0.06);
      canvas = await prepareImageCanvas(msg.imageDataUrl, msg.rect, msg.dpr);
      const worker = await getWorker(msg.lang || 'eng+fas');

      emitProgress('recognizing text', 0.25);
      const { data } = await worker.recognize(canvas);

      sendResponse({
        ok: true,
        text: data?.text || '',
        confidence: typeof data?.confidence === 'number' ? Math.round(data.confidence) : null
      });
    } catch (err) {
      sendResponse({
        ok: false,
        code: err?.code || 'OCR_ERROR',
        error: err?.message || 'OCR recognition failed.'
      });
    } finally {

      clearCanvas(canvas);
      activeTabId = null;
    }
  })();

  return true;
});
