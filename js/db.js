import { openDB } from '../vendor/idb/index.js';

const STORE = 'words';

const database = openDB('vocab-trainer', 1, {
  upgrade(db) {
    db.createObjectStore(STORE, { keyPath: 'id' });
  },
});

export const loadWords = async () => (await database).getAll(STORE);

export const saveWord = async (word) => (await database).put(STORE, word);

export const deleteWord = async (id) => (await database).delete(STORE, id);

/** Saves all words or, if one fails, none of them. */
export async function saveWords(words) {
  const tx = (await database).transaction(STORE, 'readwrite');
  await Promise.all([...words.map((word) => tx.store.put(word)), tx.done]);
}
