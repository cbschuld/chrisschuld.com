import { open, openFile, openFileMeta, formatBytes, phraseBits, fromB64url, toB64url } from './crypto.js';

const $ = (id) => document.getElementById(id);
const show = (which) => {
  for (const id of ['loading', 'sealed', 'open', 'gone']) $(id).hidden = id !== which;
};

const id = location.pathname.split('/')[2] || '';
const linkKey = location.hash.slice(1);

let meta = null;
let file = null; // { info from reveal, name, type, bits }

async function init() {
  if (!/^[A-Za-z0-9_-]{22}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(linkKey)) return show('gone');
  try {
    const res = await fetch(`/api/secrets/${id}`, { cache: 'no-store' });
    if (!res.ok) return show('gone');
    meta = await res.json();
  } catch {
    return show('gone');
  }
  if (meta.viewsLeft > 1) {
    $('sealed-title').textContent = `This can be opened ${meta.viewsLeft} more times.`;
    $('sealed-text').textContent = 'When you reveal it, it is decrypted in your browser and one view is used up. Have somewhere ready to save it.';
  }
  $('phrase-field').hidden = !meta.hasPhrase;
  $('has-file').hidden = !meta.hasFile;
  show('sealed');
  (meta.hasPhrase ? $('phrase') : $('reveal')).focus();
}

function showError(msg) {
  $('error').textContent = msg;
  $('error').hidden = !msg;
}

$('reveal').addEventListener('click', async () => {
  const btn = $('reveal');
  let bits = null;
  if (meta.hasPhrase) {
    const phrase = $('phrase').value;
    if (!phrase) return showError('Enter the passphrase the sender gave you.');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    bits = await phraseBits(phrase, fromB64url(meta.salt));
  }
  btn.disabled = true;
  btn.textContent = 'Revealing…';
  showError('');
  try {
    const res = await fetch(`/api/secrets/${id}/reveal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bits ? { check: toB64url(bits.check) } : {}),
    });
    if (res.status === 403) {
      const { attemptsLeft } = await res.json();
      showError(`That passphrase is not right. ${attemptsLeft} ${attemptsLeft === 1 ? 'try' : 'tries'} left before the secret is deleted.`);
      return;
    }
    if (!res.ok) return show('gone');
    const data = await res.json();
    const text = await open(data, linkKey, bits);
    $('secret').textContent = text;
    $('secret').hidden = !text;
    $('copy').hidden = !text;
    if (data.file) {
      const { name, type } = await openFileMeta(data.file, linkKey, bits);
      file = { info: data.file, name, type, bits };
      $('fname').textContent = name;
      $('fsize').textContent = `${formatBytes(data.file.size - 16)} · decrypted in your browser`;
      $('filecard').hidden = false;
      if (data.viewsLeft === 0) {
        $('open-tag').textContent = 'REVEALED · FILE DELETED AFTER DOWNLOAD';
        $('open-note').textContent = 'Download the file now. It can be downloaded once, within 10 minutes.';
      }
    }
    // The key is no longer needed in the address bar; drop it from history.
    history.replaceState(null, '', location.pathname);
    if (data.viewsLeft > 0) {
      $('open-tag').textContent = `REVEALED · ${data.viewsLeft} ${data.viewsLeft === 1 ? 'VIEW' : 'VIEWS'} LEFT`;
      $('open-note').textContent = 'Save it somewhere now. Each reveal uses up a view.';
    }
    show('open');
    (text ? $('copy') : $('download')).focus();
  } catch {
    // Decryption failed: the link key is wrong or incomplete.
    show('gone');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Reveal secret';
  }
});

$('download').addEventListener('click', async () => {
  const btn = $('download');
  if (!file) return;
  btn.disabled = true;
  btn.textContent = 'Downloading…';
  try {
    const res = await fetch(`/api/secrets/${id}/file?t=${file.info.token}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('gone');
    const bytes = await openFile(await res.arrayBuffer(), file.info, linkKey, file.bits);
    // Saved as a generic download so the browser never renders it inline.
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name.replace(/[\/:*?"<>|\u0000-\u001f]/g, '_') || 'file';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    btn.textContent = 'Downloaded';
    $('fsize').textContent = `${formatBytes(bytes.byteLength)} · saved, and the download link is used up`;
  } catch {
    btn.disabled = false;
    btn.textContent = 'Download file';
    $('fsize').textContent = 'The file could not be downloaded. Its link may have expired.';
  }
});

$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('secret').textContent);
    $('copy').textContent = 'Copied';
    setTimeout(() => ($('copy').textContent = 'Copy'), 1800);
  } catch {
    getSelection().selectAllChildren($('secret'));
  }
});

init();
