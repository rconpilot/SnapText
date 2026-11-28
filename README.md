# SnapText — Chrome Extension (Manifest V3)

![SnapText Demo](assets/snaptext-demo.gif)

A lightweight, minimalist Chrome extension for extracting text from anywhere on the web — completely locally with zero backend dependencies.

## Features
1. **Snip Area (Screenshot OCR)** (`Alt+Shift+S`): Dims the webpage with a Windows Snipping Tool-style overlay. Drag any rectangular area to extract text using local Tesseract.js OCR.
2. **Image OCR** (`Alt+Shift+I` or Right-Click → *SnapText: Extract text from image*): Hover and click any image, `<canvas>`, `<svg>`, or CSS background image on a webpage to extract its text instantly (with automatic CORS-proof viewport crop fallback).
3. **Universal Text Selection** (`Alt+Shift+U`): Unlocks blocked text selection, right-click, and copy (`user-select: none`, `oncopy`, `onselectstart`, and capture-phase event blockers) with a single toggle.

## Quick Setup (1 Minute)

Chrome Manifest V3 requires WebAssembly/JS OCR binaries to be stored locally inside the extension folder (`lib/tesseract/`).

### Step 1: Download the local Tesseract.js engine
- **Windows (PowerShell)**:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-ocr.ps1
  ```
- **macOS / Linux**:
  ```bash
  bash ./scripts/setup-ocr.sh
  ```

This downloads `tesseract.js` v5, its WebAssembly LSTM cores, and offline `eng` + `fas` (Persian) trained models into `lib/tesseract/`.

### Step 2: Load in Chrome
1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `SnapText` folder.
4. Pin **SnapText** to your toolbar for 1-click access.

## Architecture
- `manifest.json` — Manifest V3 with minimal permissions (`activeTab`, `scripting`, `offscreen`, `storage`, `contextMenus`) and `'wasm-unsafe-eval'` CSP.
- `background/service-worker.js` — On-demand content script injection, main-world selection unblocker, `captureVisibleTab`, context menu, and offscreen worker coordination.
- `content/content.js` — Shadow DOM-isolated snipping overlay, image hover-picker, unlock CSS layer, and floating result card with auto-copy.
- `offscreen/offscreen.html` & `offscreen/offscreen.js` — Canvas cropping, 2x upscaling + quiet-border preprocessing for small text, and cached local Tesseract.js v5 worker.
- `popup/` — Compact, adaptive light/dark minimalist UI.
