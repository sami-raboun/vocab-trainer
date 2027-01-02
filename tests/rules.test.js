import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseBackup, toBackup, wordsToImport } from '../js/backup.js';
import {
  ALL_GRAMMAR_CARDS,
  applyGrammarAnswer,
  deckById,
  GRAMMAR_DECKS,
  GRAMMATICAL_CASES,
  grammarCardsForDeck,
  KPT_QUALITATIVE,
  KPT_QUANTITATIVE,
  LOCAL_CASES,
  strugglingGrammarCards,
  VERB_NEGATION_ROWS,
  VERB_PERSON_ROWS,
} from '../js/grammar.js';
import { applyAnswer, createWord, shuffle, wordsForMode } from '../js/training.js';

const make = (word = 'järvi') => createWord({ word, meaning: 'lake' });

test('a wrong answer puts a word in the struggling bucket', () => {
  const word = applyAnswer(make(), false);
  assert.equal(word.struggling, true);
  assert.equal(word.attempts, 1);
});

test('two right answers in a row take it out again', () => {
  let word = applyAnswer(make(), false);
  word = applyAnswer(word, true);
  assert.equal(word.struggling, true);
  word = applyAnswer(word, true);
  assert.equal(word.struggling, false);
});

test('a wrong answer in between restarts the count', () => {
  let word = make();
  for (const isRight of [false, true, false, true]) word = applyAnswer(word, isRight);
  assert.equal(word.struggling, true);
});

test('a word that is right the first time never enters the bucket', () => {
  assert.equal(applyAnswer(make(), true).struggling, false);
});

test('modes select the right words', () => {
  const fresh = make('uusi');
  const known = applyAnswer(make('talo'), true);
  const hard = applyAnswer(make('yö'), false);
  const words = [fresh, known, hard];
  assert.deepEqual(wordsForMode(words, 'all'), words);
  assert.deepEqual(wordsForMode(words, 'new'), [fresh]);
  assert.deepEqual(wordsForMode(words, 'struggling'), [hard]);
});

test('shuffle keeps every item and leaves the input alone', () => {
  const items = [1, 2, 3, 4, 5];
  assert.deepEqual(shuffle(items).sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(items, [1, 2, 3, 4, 5]);
});

test('a backup survives export and import', () => {
  const words = [make('äiti'), applyAnswer(make('yö'), false)];
  assert.deepEqual(parseBackup(toBackup(words)), words);
});

test('bad backups are rejected', () => {
  assert.throws(() => parseBackup('nope'), /gültiges JSON/);
  assert.throws(() => parseBackup('null'), /Sicherung aus dieser App/);
  assert.throws(() => parseBackup('{"words":[]}'), /Sicherung aus dieser App/);
  assert.throws(() => parseBackup(toBackup([make(), { ...make(), meaning: ' ' }])), /Wort 2/);
  assert.throws(() => parseBackup(toBackup([{ ...make(), attempts: -1 }])), /Wort 1/);
});

test('import adds missing words and never overwrites newer progress', () => {
  const old = createWord({ word: 'kala', meaning: 'fish' }, new Date('2026-01-01'));
  const newer = applyAnswer(old, true, new Date('2026-02-01'));
  const other = make('susi');
  assert.deepEqual(wordsToImport([newer], [old, other]), [other]);
  assert.deepEqual(wordsToImport([old], [newer]), [newer]);
});

test('grammar decks have unique card IDs and valid answers', () => {
  assert.equal(GRAMMAR_DECKS.length, 7);
  const ids = new Set(ALL_GRAMMAR_CARDS.map((card) => card.id));
  assert.equal(ids.size, ALL_GRAMMAR_CARDS.length);
  for (const card of ALL_GRAMMAR_CARDS) {
    assert.ok(card.prompt.trim().length > 0);
    assert.ok(card.clue.trim().length > 0);
    assert.ok(card.rule.trim().length > 0);
    const hasParts = Array.isArray(card.parts) && card.parts.length === 2;
    const hasNeg = Boolean(card.neg && card.verb);
    assert.ok(hasParts || hasNeg, `Card ${card.id} must define parts or neg+verb`);
  }
});

test('grammar explanation examples use fresh words distinct from textbook snippets', () => {
  const bookWords = [
    'talossa',
    'talosta',
    'taloon',
    'talot',
    'Helsingissä',
    'Suomesta',
    'Suomeen',
    'kadulla',
    'leivällä',
    'pöydältä',
    'pöydälle',
    'Matilta',
    'Matille',
    'konsertin',
    'Hollannin',
    'koiran',
    'kahvia',
    'autoa',
    'kirjat',
    'puhun',
    'kysyn',
    'asun',
  ];
  const serialized = JSON.stringify([
    LOCAL_CASES,
    GRAMMATICAL_CASES,
    VERB_PERSON_ROWS,
    VERB_NEGATION_ROWS,
    KPT_QUANTITATIVE,
    KPT_QUALITATIVE,
  ]);
  for (const word of bookWords) {
    assert.equal(serialized.includes(word), false, `Explanation should not repeat "${word}"`);
  }
});

test('verb practice decks use fresh verbs and include puhekieli hints', () => {
  const excluded = new Set(['istua', 'pysyä', 'asua', 'puhua', 'kysyä']);
  for (const id of ['present', 'negation', 'past']) {
    const deck = deckById(id);
    assert.ok(deck && deck.cards.length > 0);
    for (const card of deck.cards) {
      assert.equal(excluded.has(card.prompt), false, `Verb ${card.prompt} should not repeat examples`);
    }
  }
  for (const id of ['present', 'negation']) {
    for (const card of deckById(id).cards) {
      assert.ok(card.puhekieli, `Card ${card.id} should carry a puhekieli hint`);
    }
  }
});

test('grammar progress uses the same two-right-in-a-row struggling rule', () => {
  const progress = new Map();
  const card = ALL_GRAMMAR_CARDS[0];

  const missed = applyGrammarAnswer(progress, card.id, false);
  progress.set(card.id, missed);
  assert.equal(missed.struggling, true);
  assert.deepEqual(
    strugglingGrammarCards(progress).map((c) => c.id),
    [card.id],
  );
  assert.deepEqual(
    grammarCardsForDeck('struggling', progress).map((c) => c.id),
    [card.id],
  );

  const firstRight = applyGrammarAnswer(progress, card.id, true);
  progress.set(card.id, firstRight);
  assert.equal(firstRight.struggling, true);

  const cleared = applyGrammarAnswer(progress, card.id, true);
  progress.set(card.id, cleared);
  assert.equal(cleared.struggling, false);
  assert.deepEqual(strugglingGrammarCards(progress), []);
});
