import { parseBackup, toBackup, wordsToImport } from './backup.js';
import {
  deleteWord,
  loadGrammarProgress,
  loadWords,
  saveGrammarProgress,
  saveWord,
  saveWords,
} from './db.js';
import {
  applyGrammarAnswer,
  GRAMMAR_DECKS,
  GRAMMATICAL_CASES,
  grammarCardsForDeck,
  KPT_QUALITATIVE,
  KPT_QUANTITATIVE,
  LOCAL_CASES,
  strugglingGrammarCards,
  VERB_NEGATION_ROWS,
  VERB_PERSON_ROWS,
} from './grammar.js';
import { applyAnswer, createWord, isNew, shuffle, wordsForMode } from './training.js';

const $ = (selector) => document.querySelector(selector);

const LAST_EXPORT_KEY = 'vocab-trainer:last-export';
const SCREENS = [
  'words',
  'train',
  'grammar',
  'grammar-cases',
  'grammar-verbs',
  'grammar-kpt',
  'session',
  'result',
];
const GRAMMAR_SCREENS = new Set(['grammar', 'grammar-cases', 'grammar-verbs', 'grammar-kpt']);

let words = [];
let grammarProgress = new Map();
let session = null;
let editingId = null;
let currentScreen = 'words';
let kptType = 'A';

// ---------- Navigation ----------

function show(screen) {
  currentScreen = screen;
  for (const name of SCREENS) $(`#${name}-screen`).hidden = name !== screen;
  $('#tabs').hidden = screen === 'session' || screen === 'result';

  const activeTab = GRAMMAR_SCREENS.has(screen) ? 'grammar' : screen;
  for (const tab of document.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === activeTab) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  hideToast();
  $('#word-list').classList.add('entering');
  if (screen === 'words') renderWords();
  if (screen === 'train') renderModes();
  if (screen === 'grammar') renderGrammarIndex();
  if (screen === 'grammar-kpt') renderKptTables();
  window.scrollTo(0, 0);
}

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => show(tab.dataset.tab));
}

for (const button of document.querySelectorAll('[data-grammar-page]')) {
  button.addEventListener('click', () => show(button.dataset.grammarPage));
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
  if (word.struggling) row.append(element('span', 'Schwierig', 'tag struggling'));
  else if (isNew(word)) row.append(element('span', 'Neu', 'tag'));
  row.addEventListener('click', () => openWordDialog(word));

  const item = element('li');
  item.style.setProperty('--order', Math.min(index, 10));
  item.append(row);
  return item;
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function openWordDialog(word) {
  const { elements } = $('#word-form');
  editingId = word?.id ?? null;
  $('#word-dialog-title').textContent = word ? 'Wort bearbeiten' : 'Neues Wort';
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
    alert('Das Wort konnte nicht gespeichert werden. Bitte versuche es erneut.');
    return;
  }
  replaceWord(word);
  if (!existing) $('#search').value = '';
  refreshWords();
  if ($('#words-screen').hidden) showToast(`„${word.word}“ hinzugefügt`);
  // Ask the browser not to clear the words when it runs low on space.
  navigator.storage?.persist?.();
});

$('#delete-word').addEventListener('click', async () => {
  const word = words.find(({ id }) => id === editingId);
  $('#word-dialog').close();
  try {
    await deleteWord(word.id);
  } catch {
    showToast('Das Wort konnte nicht gelöscht werden. Bitte versuche es erneut.');
    return;
  }
  words = words.filter(({ id }) => id !== word.id);
  refreshWords();
  showToast(`„${word.word}“ gelöscht`, async () => {
    await saveWord(word);
    replaceWord(word);
    refreshWords();
  });
});

function replaceWord(word) {
  words = [...words.filter(({ id }) => id !== word.id), word];
}

// ---------- Grammar Reference ----------

function speechBubbleIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  );
  svg.append(path);
  return svg;
}

function puhekieliLine(text, centered = false) {
  const node = element('p', '', centered ? 'puhekieli-hint centered' : 'puhekieli-hint');
  node.lang = 'fi';
  node.append(speechBubbleIcon(), element('span', text));
  return node;
}

function highlightedWord(stem, ending) {
  const span = element('span', '', 'fi-example');
  span.lang = 'fi';
  span.append(document.createTextNode(stem), element('span', ending, 'ending'));
  return span;
}

function appendExampleList(container, examples) {
  examples.forEach((example, index) => {
    if (index > 0) container.append(document.createTextNode(' · '));
    container.append(
      highlightedWord(example.stem, example.ending),
      document.createTextNode(' '),
      element('small', `(${example.gloss})`),
    );
  });
}

function renderGrammarContent() {
  // Local cases
  $('#local-cases-list').replaceChildren(
    ...LOCAL_CASES.map((item) => {
      const row = element('div', '', 'grammar-row');
      const top = element('div', '', 'row-top');
      top.append(element('strong', item.name), element('span', item.ending, 'row-ending'));
      const meaning = element('p', item.meaning, 'row-meaning');
      const examples = element('p', '', 'row-examples');
      appendExampleList(examples, item.examples);
      row.append(top, meaning, examples);
      return row;
    }),
  );

  // Grammatical cases
  $('#grammatical-cases-list').replaceChildren(
    ...GRAMMATICAL_CASES.map((item) => {
      const row = element('div', '', 'grammar-row');
      const top = element('div', '', 'row-top');
      top.append(element('strong', item.name), element('span', item.ending, 'row-ending'));
      const description = element('p', item.description, 'row-meaning');
      const examples = element('p', '', 'row-examples');
      appendExampleList(examples, item.examples);
      row.append(top, description, examples);
      return row;
    }),
  );

  // Verb personal conjugation
  $('#verb-person-list').replaceChildren(
    ...VERB_PERSON_ROWS.map((item) => {
      const row = element('div', '', 'grammar-row');
      const top = element('div', '', 'row-top');

      const left = element('div', '', 'row-person-group');
      const person = element('strong', item.person);
      person.lang = 'fi';
      const ending = element('span', item.ending, 'ending');
      ending.lang = 'fi';
      left.append(person, ending);

      const forms = element('div', '', 'row-forms');
      forms.lang = 'fi';
      forms.append(
        document.createTextNode(item.back.stem),
        element('span', item.back.ending, 'ending'),
        element('span', '/', 'row-sep'),
        document.createTextNode(item.front.stem),
        element('span', item.front.ending, 'ending'),
      );

      top.append(left, forms);
      row.append(top, puhekieliLine(item.puhekieli));
      return row;
    }),
  );

  // Verb negation
  $('#verb-negation-list').replaceChildren(
    ...VERB_NEGATION_ROWS.map((item) => {
      const row = element('div', '', 'grammar-row');
      const top = element('div', '', 'row-top');

      const person = element('span', item.person, 'quiet');
      person.lang = 'fi';

      const right = element('div', '', 'row-forms');
      const phrase = element('span', '', 'fi-example');
      phrase.lang = 'fi';
      phrase.append(element('span', item.neg, 'ending'), document.createTextNode(` ${item.verb}`));
      right.append(phrase, document.createTextNode(' '), element('small', `(${item.gloss})`));

      top.append(person, right);
      row.append(top, puhekieliLine(item.puhekieli));
      return row;
    }),
  );

  // Deck metadata on inline practice rows
  for (const deck of GRAMMAR_DECKS) {
    const meta = $(`#deck-meta-${deck.id}`);
    if (meta) meta.textContent = `${deck.cards.length} Karten · ${deck.subtitle}`;
  }
}

function renderKptTables() {
  const isTypeA = kptType === 'A';
  $('#kpt-tab-a').setAttribute('aria-selected', String(isTypeA));
  $('#kpt-tab-b').setAttribute('aria-selected', String(!isTypeA));
  $('#kpt-type-a').hidden = !isTypeA;
  $('#kpt-type-b').hidden = isTypeA;

  renderKptRowGroup('#kpt-quant-list', KPT_QUANTITATIVE, isTypeA);
  renderKptRowGroup('#kpt-qual-list', KPT_QUALITATIVE, isTypeA);
}

function renderKptRowGroup(selector, rows, isTypeA) {
  $(selector).replaceChildren(
    ...rows.map((item) => {
      const example = isTypeA ? item.a : item.b;
      const button = element('button', '', 'kpt-reveal-row');
      button.type = 'button';

      const pair = element('span', item.pair, 'kpt-pair');
      pair.lang = 'fi';

      const prompt = element('span', '', 'kpt-prompt');
      const base = element('span', example.base, 'fi-example');
      base.lang = 'fi';
      prompt.append(base, document.createTextNode(' '), element('small', `+ ${example.suffix}`));

      const answer = element('span', '', 'kpt-answer');
      const hint = element('span', 'zeigen', 'kpt-show-hint');
      const revealed = element('span');
      revealed.hidden = true;
      const form = element('span', example.form, 'fi-example');
      form.lang = 'fi';
      revealed.append(form, element('small', example.gloss));
      answer.append(hint, revealed);

      button.append(pair, prompt, answer);
      button.addEventListener('click', () => {
        const showAnswer = revealed.hidden;
        hint.hidden = showAnswer;
        revealed.hidden = !showAnswer;
      });
      return button;
    }),
  );
}

function renderGrammarIndex() {
  const count = strugglingGrammarCards(grammarProgress).length;
  $('#grammar-struggling-section').hidden = count === 0;
  $('#grammar-struggling-count').textContent = count;
}

for (const tab of document.querySelectorAll('[data-kpt-type]')) {
  tab.addEventListener('click', () => {
    kptType = tab.dataset.kptType;
    renderKptTables();
  });
}

for (const button of document.querySelectorAll('[data-grammar-deck]')) {
  button.addEventListener('click', () =>
    startGrammarSession(button.dataset.grammarDeck, currentScreen),
  );
}

$('#grammar-struggling-btn').addEventListener('click', () =>
  startGrammarSession('struggling', 'grammar'),
);

// ---------- Training ----------

function renderModes() {
  for (const button of document.querySelectorAll('[data-mode]')) {
    const { length } = wordsForMode(words, button.dataset.mode);
    button.querySelector('.count').textContent = length;
    button.disabled = length === 0;
  }

  const strugglingCount = strugglingGrammarCards(grammarProgress).length;
  const rows = [];
  if (strugglingCount > 0) {
    rows.push(
      grammarModeButton({
        id: 'struggling',
        title: 'Grammatik · Schwierig',
        subtitle: '2× hintereinander richtig zum Entfernen',
        count: strugglingCount,
        struggling: true,
        lang: 'de',
      }),
    );
  }
  for (const deck of GRAMMAR_DECKS) {
    rows.push(
      grammarModeButton({
        id: deck.id,
        title: deck.title,
        subtitle: deck.subtitle,
        count: deck.cards.length,
        struggling: false,
        lang: 'de',
      }),
    );
  }
  $('#train-grammar-modes').replaceChildren(...rows);
}

function grammarModeButton({ id, title, subtitle, count, struggling, lang }) {
  const button = element('button', '', struggling ? 'mode struggling' : 'mode');
  button.type = 'button';
  const text = element('span');
  text.lang = lang;
  text.append(element('strong', title), element('small', subtitle));
  button.append(text, element('span', String(count), 'count'));
  button.addEventListener('click', () => startGrammarSession(id, 'train'));
  return button;
}

for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', () => startSession(wordsForMode(words, button.dataset.mode)));
}

function startSession(selected) {
  session = {
    type: 'vocab',
    returnTo: 'train',
    queue: shuffle(selected),
    index: 0,
    missed: [],
    busy: false,
  };
  show('session');
  renderCard();
}

function startGrammarSession(deckId, returnTo) {
  const selected = grammarCardsForDeck(deckId, grammarProgress);
  if (selected.length === 0) return;
  session = {
    type: 'grammar',
    deckId,
    returnTo,
    queue: shuffle(selected),
    index: 0,
    missed: [],
    busy: false,
  };
  show('session');
  renderCard();
}

function renderCard() {
  const { queue, index, type } = session;
  const item = queue[index];
  $('#session-progress').max = queue.length;
  $('#session-progress').value = index;
  $('#session-count').textContent = `${index + 1} / ${queue.length}`;

  if (type === 'vocab') {
    $('#card-badge').hidden = true;
    $('#card-clue').hidden = true;
    $('#card-puhekieli').hidden = true;
    $('#card-meaning').classList.remove('grammar-solution');
    $('#card-meaning').lang = 'de';
    $('#reveal').textContent = 'Bedeutung zeigen';

    // A new element each time, so that every word fades in.
    $('#card-word').replaceChildren(element('span', item.word));
    const longest = Math.max(...item.word.split(/\s+/).map((part) => part.length));
    $('#card-word').style.setProperty('--longest', longest);
    $('#card-meaning').textContent = item.meaning;
    $('#card-notes').textContent = item.notes;
    $('#card-notes').hidden = !item.notes;
  } else {
    $('#card-badge').textContent = item.badge;
    $('#card-badge').hidden = false;
    $('#card-clue').textContent = item.clue;
    $('#card-clue').hidden = false;
    $('#reveal').textContent = 'Antwort zeigen';

    $('#card-word').replaceChildren(element('span', item.prompt));
    const longest = Math.max(...item.prompt.split(/\s+/).map((part) => part.length));
    $('#card-word').style.setProperty('--longest', longest);

    const meaning = $('#card-meaning');
    meaning.classList.add('grammar-solution');
    meaning.lang = 'fi';
    if (item.neg) {
      meaning.replaceChildren(
        element('span', item.neg, 'ending'),
        document.createTextNode(` ${item.verb}`),
      );
    } else {
      meaning.replaceChildren(
        document.createTextNode(item.parts[0]),
        element('span', item.parts[1], 'ending'),
      );
    }

    $('#card-notes').textContent = item.rule;
    $('#card-notes').hidden = !item.rule;

    const puhe = $('#card-puhekieli');
    if (item.puhekieli) {
      puhe.replaceChildren(speechBubbleIcon(), element('span', `Puhekieli: ${item.puhekieli}`));
      puhe.hidden = false;
    } else {
      puhe.hidden = true;
    }
  }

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
  const item = current.queue[current.index];

  if (current.type === 'vocab') {
    const word = applyAnswer(item, isRight);
    try {
      await saveWord(word);
    } catch {
      current.busy = false;
      showToast('Die Antwort konnte nicht gespeichert werden. Bitte versuche es erneut.');
      return;
    }
    replaceWord(word);
  } else {
    const updated = applyGrammarAnswer(grammarProgress, item.id, isRight);
    try {
      await saveGrammarProgress(updated);
    } catch {
      current.busy = false;
      showToast('Die Antwort konnte nicht gespeichert werden. Bitte versuche es erneut.');
      return;
    }
    grammarProgress.set(updated.id, updated);
  }

  if (session !== current) return; // Training was stopped while saving.
  current.busy = false;
  if (!isRight) current.missed.push(item.id);
  current.index += 1;
  if (current.index < current.queue.length) renderCard();
  else showResult();
}

function showResult() {
  const total = session.queue.length;
  const missed = session.missed.length;
  const isGrammar = session.type === 'grammar';

  $('#result-title').textContent = missed === 0 ? 'Hienoa!' : `${total - missed} von ${total} richtig`;
  $('#result-title').lang = missed === 0 ? 'fi' : 'de';
  if (missed === 0) {
    $('#result-text').textContent =
      total === 1 ? 'Du hast es richtig gewusst.' : `Du hast alle ${total} richtig gewusst.`;
  } else if (isGrammar) {
    $('#result-text').textContent =
      missed === 1
        ? 'Die verpasste Karte liegt unter Grammatik · Schwierig.'
        : `Die ${missed} verpassten Karten liegen unter Grammatik · Schwierig.`;
  } else {
    $('#result-text').textContent =
      missed === 1
        ? 'Das verpasste Wort liegt unter Schwierig.'
        : `Die ${missed} verpassten Wörter liegen unter Schwierig.`;
  }
  $('#train-missed').hidden = missed === 0;
  $('#train-missed').textContent =
    missed === 1
      ? isGrammar
        ? 'Verpasste Karte noch einmal üben'
        : 'Verpasstes Wort noch einmal üben'
      : `Die ${missed} verpassten noch einmal üben`;
  ignoreDoubleTap();
  show('result');
  $('#result-title').focus();
}

$('#train-missed').addEventListener('click', () => {
  const missed = new Set(session.missed);
  if (session.type === 'vocab') {
    startSession(words.filter(({ id }) => missed.has(id)));
  } else {
    const { deckId, returnTo } = session;
    const cards = session.queue.filter(({ id }) => missed.has(id));
    session = {
      type: 'grammar',
      deckId,
      returnTo,
      queue: shuffle(cards),
      index: 0,
      missed: [],
      busy: false,
    };
    show('session');
    renderCard();
  }
});

function endSession() {
  const destination = session?.returnTo ?? 'train';
  session = null;
  show(destination);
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
  const date = last && new Date(last).toLocaleDateString('de-DE', { dateStyle: 'medium' });
  $('#last-export').textContent = `Letzter Export: ${date ?? 'nie'}`;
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
      if (error.name !== 'AbortError') {
        renderBackup('Export fehlgeschlagen. Bitte versuche es erneut.');
      }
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
  renderBackup(`${countWords(words.length)} exportiert.`);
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
      incoming.length
        ? `${countWords(incoming.length)} importiert.`
        : 'Alle diese Wörter sind bereits vorhanden.',
    );
  } catch (error) {
    renderBackup(error.message);
  } finally {
    input.value = ''; // Lets the same file be picked again.
  }
});

const countWords = (count) => `${count} ${count === 1 ? 'Wort' : 'Wörter'}`;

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
      showToast('Rückgängig fehlgeschlagen.');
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

renderGrammarContent();
renderKptTables();

try {
  const [loadedWords, loadedGrammar] = await Promise.all([loadWords(), loadGrammarProgress()]);
  words = loadedWords;
  grammarProgress = new Map(loadedGrammar.map((entry) => [entry.id, entry]));
  show('words');
} catch {
  show('words');
  showToast('Speicher konnte nicht geöffnet werden. Privates Surfen blockiert ihn möglicherweise.');
}
