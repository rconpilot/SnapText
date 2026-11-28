const btnSnip = document.getElementById('btnSnip');
const btnImageOcr = document.getElementById('btnImageOcr');
const btnUnlock = document.getElementById('btnUnlock');
const langSelect = document.getElementById('langSelect');
const autoCopyCheck = document.getElementById('autoCopyCheck');
const engineNotice = document.getElementById('engineNotice');
const restrictedNotice = document.getElementById('restrictedNotice');
const engineStatus = document.getElementById('engineStatus');
const recentSection = document.getElementById('recentSection');
const recentText = document.getElementById('recentText');
const btnCopyRecent = document.getElementById('btnCopyRecent');
const btnClearRecent = document.getElementById('btnClearRecent');

let latestExtracted = '';

function updateUnlockUI(enabled) {
  btnUnlock.classList.toggle('active', enabled);
  btnUnlock.setAttribute('aria-pressed', String(enabled));
}

function updateRecentUI(lastResult) {
  if (lastResult && lastResult.text) {
    latestExtracted = lastResult.text;
    recentText.textContent = lastResult.text;
    recentSection.classList.remove('hidden');
  } else {
    latestExtracted = '';
    recentSection.classList.add('hidden');
  }
}

async function init() {
  try {
    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (!state || !state.ok) return;

    langSelect.value = state.ocrLang || 'eng+fas';
    autoCopyCheck.checked = Boolean(state.autoCopy);
    updateUnlockUI(Boolean(state.unlockEnabled));
    updateRecentUI(state.lastResult);

    if (state.restricted) {
      restrictedNotice.classList.remove('hidden');
      btnSnip.disabled = true;
      btnImageOcr.disabled = true;
      btnUnlock.disabled = true;
    }

    if (!state.engineReady) {
      engineNotice.classList.remove('hidden');
      engineStatus.textContent = 'Setup needed';
      engineStatus.classList.add('missing');
    } else {
      engineNotice.classList.add('hidden');
      engineStatus.textContent = 'Offline ready';
      engineStatus.classList.remove('missing');
    }
  } catch {}
}

btnSnip.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'START_SNIP' });
  if (res && res.ok) window.close();
});

btnImageOcr.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'START_IMAGE_PICKER' });
  if (res && res.ok) window.close();
});

btnUnlock.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'TOGGLE_UNLOCK' });
  if (res && res.ok) updateUnlockUI(Boolean(res.enabled));
});

langSelect.addEventListener('change', () => {
  chrome.storage.local.set({ ocrLang: langSelect.value });
});

autoCopyCheck.addEventListener('change', () => {
  chrome.storage.local.set({ autoCopy: autoCopyCheck.checked });
});

btnCopyRecent.addEventListener('click', async () => {
  if (!latestExtracted) return;
  try {
    await navigator.clipboard.writeText(latestExtracted);
    btnCopyRecent.textContent = 'Copied';
    setTimeout(() => {
      btnCopyRecent.textContent = 'Copy';
    }, 1300);
  } catch {}
});

btnClearRecent.addEventListener('click', async () => {
  await chrome.storage.local.remove('lastResult');
  updateRecentUI(null);
});

init();
