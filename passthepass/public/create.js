import { seal, formatBytes } from './crypto.js';

const $ = (id) => document.getElementById(id);
const MAX = 10000;
const MAX_FILE = 25 * 1024 * 1024;
const EXPIRY_TEXT = { '1h': '1 hour', '1d': '1 day', '3d': '3 days', '7d': '7 days' };

const secret = $('secret');
const phrase = $('phrase');
const fileInput = $('file');
const drop = $('drop');
const createBtn = $('create');
const error = $('error');
let file = null;

function picked(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function showError(msg) {
  error.textContent = msg;
  error.hidden = !msg;
}

secret.addEventListener('input', () => {
  const n = secret.value.length;
  $('count').textContent = `${n.toLocaleString()} / ${MAX.toLocaleString()}`;
  $('count').classList.toggle('over', n > MAX);
});

function setFile(f) {
  if (f && f.size > MAX_FILE) {
    fileInput.value = '';
    return showError(`That file is ${formatBytes(f.size)}. The limit is 25 MB.`);
  }
  showError('');
  file = f || null;
  if (!file) fileInput.value = '';
  $('fname').textContent = file ? file.name : '';
  $('fsize').textContent = file ? `${formatBytes(file.size)} · encrypted before upload` : '';
  $('filecard').hidden = !file;
  drop.hidden = !!file;
}

fileInput.addEventListener('change', () => setFile(fileInput.files[0]));
$('unfile').addEventListener('click', () => {
  setFile(null);
  fileInput.focus();
});
for (const ev of ['dragenter', 'dragover']) {
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
}
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) setFile(e.dataTransfer.files[0]);
});
// Dropping a file anywhere else on the page should not navigate away from it.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

createBtn.addEventListener('click', async () => {
  const text = secret.value;
  if (!text.trim() && !file) return showError('Paste something or add a file first.');
  if (text.length > MAX) return showError('That is over 10,000 characters.');
  showError('');
  createBtn.disabled = true;
  createBtn.textContent = 'Encrypting…';
  try {
    const expires = picked('expires');
    const views = Number(picked('views'));
    const { payload, linkKey, fileCt } = await seal(text, phrase.value, file);
    const res = await fetch('/api/secrets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, expires, views }),
    });
    if (!res.ok) throw new Error(`server ${res.status}`);
    const { id, uploadToken } = await res.json();
    if (fileCt) {
      createBtn.textContent = 'Uploading…';
      const up = await fetch(`/api/secrets/${id}/file`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Token': uploadToken },
        body: fileCt,
      });
      if (!up.ok) throw new Error(`upload ${up.status}`);
    }
    const link = `${location.origin}/s/${id}#${linkKey}`;

    $('link').textContent = link;
    const viewText = views === 1 ? '1 view' : `${views} views`;
    $('summary').textContent =
      `Expires in ${EXPIRY_TEXT[expires]} or after ${viewText}, whichever comes first. Everything after the # is the key and never reaches the server.` +
      (phrase.value ? ' They will also need the passphrase, so send that another way.' : '');
    secret.value = '';
    phrase.value = '';
    setFile(null);
    $('count').textContent = `0 / ${MAX.toLocaleString()}`;
    $('compose').hidden = true;
    $('done').hidden = false;
    $('copy').focus();
  } catch (e) {
    showError('Something went wrong creating the link. Please try again.');
  } finally {
    createBtn.disabled = false;
    createBtn.textContent = 'Create one-time link';
  }
});

$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('link').textContent);
    $('copy').textContent = 'Copied';
    setTimeout(() => ($('copy').textContent = 'Copy link'), 1800);
  } catch {
    getSelection().selectAllChildren($('link'));
  }
});

$('again').addEventListener('click', () => {
  $('link').textContent = '';
  $('done').hidden = true;
  $('compose').hidden = false;
  secret.focus();
});
