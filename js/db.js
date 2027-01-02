import { openDB } from '../vendor/idb/index.js';

const WORDS = 'words';
const GRAMMAR = 'grammarProgress';

const database = openDB('vocab-trainer', 2, {
  upgrade(db) {
    if (!db.objectStoreNames.contains(WORDS)) {
      db.createObjectStore(WORDS, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(GRAMMAR)) {
      db.createObjectStore(GRAMMAR, { keyPath: 'id' });
    }
  },
});

export const loadWords = async () => (await database).getAll(WORDS);

export const saveWord = async (word) => (await database).put(WORDS, word);

export const deleteWord = async (id) => (await database).delete(WORDS, id);

/** Saves all words or, if one fails, none of them. */
export async function saveWords(words) {
  const tx = (await database).transaction(WORDS, 'readwrite');
  await Promise.all([...words.map((word) => tx.store.put(word)), tx.done]);
}

export const loadGrammarProgress = async () => (await database).getAll(GRAMMAR);

export const saveGrammarProgress = async (entry) => (await database).put(GRAMMAR, entry);
