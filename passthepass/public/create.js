import { seal } from './crypto.js';

const $ = (id) => document.getElementById(id);
const MAX = 10000;
const EXPIRY_TEXT = { '1h': '1 hour', '1d': '1 day', '3d': '3 days', '7d': '7 days' };

const secret = $('secret');
const phrase = $('phrase');
const createBtn = $('create');
const error = $('error');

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

createBtn.addEventListener('click', async () => {
  const text = secret.value;
  if (!text.trim()) return showError('Paste something to send first.');
  if (text.length > MAX) return showError('That is over 10,000 characters.');
  showError('');
  createBtn.disabled = true;
  createBtn.textContent = 'Encrypting…';
  try {
    const expires = picked('expires');
    const views = Number(picked('views'));
    const { payload, linkKey } = await seal(text, phrase.value);
    const res = await fetch('/api/secrets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, expires, views }),
    });
    if (!res.ok) throw new Error(`server ${res.status}`);
    const { id } = await res.json();
    const link = `${location.origin}/s/${id}#${linkKey}`;

    $('link').textContent = link;
    const viewText = views === 1 ? '1 view' : `${views} views`;
    $('summary').textContent =
      `Expires in ${EXPIRY_TEXT[expires]} or after ${viewText}, whichever comes first. Everything after the # is the key and never reaches the server.` +
      (phrase.value ? ' They will also need the passphrase, so send that another way.' : '');
    secret.value = '';
    phrase.value = '';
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
