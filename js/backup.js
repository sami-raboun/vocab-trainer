// JSON backup format. Pure functions, so they can be tested without a browser.

const APP = 'vocab-trainer';
const VERSION = 1;

export function toBackup(words, now = new Date()) {
  return JSON.stringify(
    { app: APP, version: VERSION, exportedAt: now.toISOString(), words },
    null,
    2,
  );
}

/** Returns the words in a backup file, or throws an Error with a readable message. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  if (data?.app !== APP || !Array.isArray(data.words)) {
    throw new Error("That file isn't a backup from this app.");
  }
  if (data.version !== VERSION) {
    throw new Error('That backup comes from a different version of this app.');
  }
  return data.words.map((item, index) => {
    if (!isValidWord(item)) {
      throw new Error(`Word ${index + 1} in that backup is damaged. Nothing was imported.`);
    }
    return {
      id: item.id,
      word: item.word,
      meaning: item.meaning,
      notes: item.notes,
      createdAt: new Date(item.createdAt).toISOString(),
      updatedAt: new Date(item.updatedAt).toISOString(),
      attempts: item.attempts,
      streak: item.streak,
      struggling: item.struggling,
    };
  });
}

/** Returns the imported words that are missing here or newer than the copy here. */
export function wordsToImport(existing, imported) {
  const current = new Map(existing.map((word) => [word.id, word]));
  return imported.filter((word) => {
    const mine = current.get(word.id);
    return !mine || word.updatedAt > mine.updatedAt;
  });
}

function isValidWord(item) {
  return (
    item !== null &&
    typeof item === 'object' &&
    isFilled(item.id) &&
    isFilled(item.word) &&
    isFilled(item.meaning) &&
    typeof item.notes === 'string' &&
    isDate(item.createdAt) &&
    isDate(item.updatedAt) &&
    isCount(item.attempts) &&
    isCount(item.streak) &&
    typeof item.struggling === 'boolean'
  );
}

const isFilled = (value) => typeof value === 'string' && value.trim() !== '';
const isDate = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const isCount = (value) => Number.isInteger(value) && value >= 0;
