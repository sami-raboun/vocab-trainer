import { parseBackup, toBackup, wordsToImport } from './backup.js';
import { deleteWord, loadWords, saveWord, saveWords } from './db.js';
import { applyAnswer, createWord, isNew, shuffle, wordsForMode } from './training.js';

const $ = (selector) => document.querySelector(selector);

const LAST_EXPORT_KEY = 'vocab-trainer:last-export';
const SCREENS = ['words', 'train', 'session', 'result'];

let words = [];
let session = null;
let editingId = null;

// ---------- Navigation ----------

function show(screen) {
  for (const name of SCREENS) $(`#${name}-screen`).hidden = name !== screen;
  $('#tabs').hidden = screen === 'session' || screen === 'result';
  for (const tab of document.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === screen) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  hideToast();
  $('#word-list').classList.add('entering');
  if (screen === 'words') renderWords();
  if (screen === 'train') renderModes();
  window.scrollTo(0, 0);
}

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => show(tab.dataset.tab));
}

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// ---------- Words ----------

function renderWords() {
  const query = $('#search').value.trim().toLowerCase();
  const matches = words
    .filter(({ word, meaning }) =>
      [word, meaning].some((text) => text.toLowerCase().includes(query)),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  $('#search-box').hidden = words.length === 0;
  $('#words-empty').hidden = words.length > 0;
  $('#no-matches').hidden = words.length === 0 || matches.length > 0;
  $('#word-list').hidden = matches.length === 0;
  $('#word-list').replaceChildren(...matches.map(wordRow));
}

/** Updates the list in place, without replaying its entrance. */
function refreshWords() {
  $('#word-list').classList.remove('entering');
  renderWords();
  renderModes();
}

function wordRow(word, index) {
  const text = element('span');
  const name = element('strong', word.word);
  name.lang = 'fi';
  const meaning = element('small', word.meaning);
  meaning.lang = 'de';
  text.append(name, meaning);

  const row = element('button', '', 'word-row');
  row.type = 'button';
  row.append(text);
  if (word.struggling) row.append(element('span', 'Struggling', 'tag struggling'));
  else if (isNew(word)) row.append(element('span', 'New', 'tag'));
  row.addEventListener('click', () => openWordDialog(word));

  const item = element('li');
  item.style.setProperty('--order', Math.min(index, 10));
  item.append(row);
  return item;
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function openWordDialog(word) {
  const { elements } = $('#word-form');
  editingId = word?.id ?? null;
  $('#word-dialog-title').textContent = word ? 'Edit word' : 'New word';
  $('#delete-word').hidden = !word;
  elements.word.value = word?.word ?? '';
  elements.meaning.value = word?.meaning ?? '';
  elements.notes.value = word?.notes ?? '';
  $('#word-dialog').showModal();
  if (!word) elements.word.focus();
}

$('#search').addEventListener('input', refreshWords);
$('#add-word').addEventListener('click', () => openWordDialog());

// "Next" on the phone keyboard should move on instead of submitting early.
$('#word-form').elements.word.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  $('#word-form').elements.meaning.focus();
});

$('#word-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { elements } = event.currentTarget;
  const fields = {
    word: elements.word.value.trim(),
    meaning: elements.meaning.value.trim(),
    notes: elements.notes.value.trim(),
  };
  const existing = words.find(({ id }) => id === editingId);
  const word = existing
    ? { ...existing, ...fields, updatedAt: new Date().toISOString() }
    : createWord(fields);

  // Close first, so a second tap on Save cannot add the word twice.
  $('#word-dialog').close();
  try {
    await saveWord(word);
  } catch {
    // Reopen with the text intact. A toast would sit behind the dialog.
    $('#word-dialog').showModal();
    alert("Couldn't save that word. Please try again.");
    return;
  }
  replaceWord(word);
  if (!existing) $('#search').value = '';
  refreshWords();
  // On the Train screen the new word isn't visible, so say that it was saved.
  if ($('#words-screen').hidden) showToast(`Added “${word.word}”`);
  // Ask the browser not to clear the words when it runs low on space.
  navigator.storage?.persist?.();
});

$('#delete-word').addEventListener('click', async () => {
  const word = words.find(({ id }) => id === editingId);
  $('#word-dialog').close();
  try {
    await deleteWord(word.id);
  } catch {
    showToast("Couldn't delete that word. Please try again.");
    return;
  }
  words = words.filter(({ id }) => id !== word.id);
  refreshWords();
  showToast(`Deleted “${word.word}”`, async () => {
    await saveWord(word);
    replaceWord(word);
    refreshWords();
  });
});

function replaceWord(word) {
  words = [...words.filter(({ id }) => id !== word.id), word];
}

// ---------- Training ----------

function renderModes() {
  for (const button of document.querySelectorAll('[data-mode]')) {
    const { length } = wordsForMode(words, button.dataset.mode);
    button.querySelector('.count').textContent = length;
    button.disabled = length === 0;
  }
}

for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', () => startSession(wordsForMode(words, button.dataset.mode)));
}

function startSession(selected) {
  session = { queue: shuffle(selected), index: 0, missed: [], busy: false };
  show('session');
  renderCard();
}

function renderCard() {
  const { queue, index } = session;
  const word = queue[index];
  $('#session-progress').max = queue.length;
  $('#session-progress').value = index;
  $('#session-count').textContent = `${index + 1} / ${queue.length}`;
  // A new element each time, so that every word fades in.
  $('#card-word').replaceChildren(element('span', word.word));
  const longest = Math.max(...word.word.split(/\s+/).map((part) => part.length));
  $('#card-word').style.setProperty('--longest', longest);
  $('#card-meaning').textContent = word.meaning;
  $('#card-notes').textContent = word.notes;
  $('#card-notes').hidden = !word.notes;
  setRevealed(false);
  $('#card-word').focus();
}

function setRevealed(revealed) {
  $('#card-answer').hidden = !revealed;
  $('#reveal').hidden = revealed;
  $('#answer-wrong').hidden = !revealed;
  $('#answer-right').hidden = !revealed;
  ignoreDoubleTap();
}

/** Buttons swap in place, so the second half of a double tap would hit the next one. */
function ignoreDoubleTap() {
  session.readyAt = performance.now() + 300;
}

const tooSoon = () => session.busy || performance.now() < session.readyAt;

$('#reveal').addEventListener('click', () => {
  if (tooSoon()) return;
  setRevealed(true);
  $('#card-answer').focus();
});

$('#answer-wrong').addEventListener('click', () => answer(false));
$('#answer-right').addEventListener('click', () => answer(true));

async function answer(isRight) {
  if (tooSoon()) return;
  const current = session;
  current.busy = true;
  const word = applyAnswer(current.queue[current.index], isRight);
  try {
    await saveWord(word);
  } catch {
    current.busy = false;
    showToast("Couldn't save that answer. Please try again.");
    return;
  }
  replaceWord(word);
  if (session !== current) return; // Training was stopped while saving.
  current.busy = false;
  if (!isRight) current.missed.push(word.id);
  current.index += 1;
  if (current.index < current.queue.length) renderCard();
  else showResult();
}

function showResult() {
  const total = session.queue.length;
  const missed = session.missed.length;
  $('#result-title').textContent = missed === 0 ? 'Hienoa!' : `${total - missed} of ${total} right`;
  $('#result-title').lang = missed === 0 ? 'fi' : 'en';
  $('#result-text').textContent =
    missed === 0
      ? `You got ${total === 1 ? 'it' : `all ${total}`} right.`
      : `${missed === 1 ? 'The word' : 'The words'} you missed ${missed === 1 ? 'is' : 'are'} in Struggling.`;
  $('#train-missed').hidden = missed === 0;
  $('#train-missed').textContent = `Train the ${missed === 1 ? 'one' : missed} you missed`;
  ignoreDoubleTap();
  show('result');
  $('#result-title').focus();
}

$('#train-missed').addEventListener('click', () => {
  const missed = new Set(session.missed);
  startSession(words.filter(({ id }) => missed.has(id)));
});

function endSession() {
  session = null;
  show('train');
}

$('#stop-session').addEventListener('click', endSession);
$('#finish').addEventListener('click', () => {
  if (!tooSoon()) endSession();
});

// ---------- Backup ----------

$('#open-backup').addEventListener('click', () => {
  $('#menu').hidePopover();
  renderBackup();
  $('#backup-dialog').showModal();
});

function renderBackup(message = '') {
  const last = localStorage.getItem(LAST_EXPORT_KEY);
  const date = last && new Date(last).toLocaleDateString(undefined, { dateStyle: 'medium' });
  $('#last-export').textContent = `Last export: ${date ?? 'never'}`;
  $('#export').disabled = words.length === 0;
  $('#backup-message').textContent = message;
}

$('#export').addEventListener('click', async () => {
  const name = `sanasto-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([toBackup(words)], name, { type: 'application/json' });
  const isPhone = matchMedia('(pointer: coarse)').matches;

  // On iPhone the share sheet offers "Save to Files". Elsewhere, download it.
  if (isPhone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') renderBackup("Couldn't export your words. Please try again.");
      return;
    }
  } else {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
  localStorage.setItem(LAST_EXPORT_KEY, new Date().toISOString());
  renderBackup(`Exported ${countWords(words.length)}.`);
});

$('#import').addEventListener('click', () => $('#import-file').click());

$('#import-file').addEventListener('change', async (event) => {
  const input = event.currentTarget;
  const [file] = input.files;
  if (!file) return;
  try {
    const incoming = wordsToImport(words, parseBackup(await file.text()));
    await saveWords(incoming);
    words = await loadWords();
    refreshWords();
    renderBackup(
      incoming.length ? `Imported ${countWords(incoming.length)}.` : 'You already have all of these words.',
    );
  } catch (error) {
    renderBackup(error.message);
  } finally {
    input.value = ''; // Lets the same file be picked again.
  }
});

const countWords = (count) => `${count} ${count === 1 ? 'word' : 'words'}`;

// ---------- Toast ----------

let toastTimer;

function showToast(message, onUndo) {
  const toast = $('#toast');
  const undo = toast.querySelector('button');
  toast.querySelector('span').textContent = message;
  undo.hidden = !onUndo;
  undo.onclick = async () => {
    hideToast();
    try {
      await onUndo();
    } catch {
      showToast("Couldn't undo that.");
    }
  };
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
}

function hideToast() {
  $('#toast').hidden = true;
}

// ---------- Start ----------

try {
  words = await loadWords();
  show('words');
} catch {
  show('words');
  showToast("Couldn't open storage. Private browsing may be blocking it.");
}
