// Training rules. Pure functions, so they can be tested without a browser.

/** Correct answers in a row that take a word out of the struggling bucket. */
export const STREAK_TO_LEAVE = 2;

export function createWord({ word, meaning, notes = '' }, now = new Date()) {
  const timestamp = now.toISOString();
  return {
    id: crypto.randomUUID(),
    word,
    meaning,
    notes,
    createdAt: timestamp,
    updatedAt: timestamp,
    attempts: 0,
    streak: 0,
    struggling: false,
  };
}

export function applyAnswer(word, isRight, now = new Date()) {
  const streak = isRight ? word.streak + 1 : 0;
  return {
    ...word,
    attempts: word.attempts + 1,
    streak,
    struggling: isRight ? word.struggling && streak < STREAK_TO_LEAVE : true,
    updatedAt: now.toISOString(),
  };
}

export const isNew = (word) => word.attempts === 0;

export function wordsForMode(words, mode) {
  if (mode === 'new') return words.filter(isNew);
  if (mode === 'struggling') return words.filter((word) => word.struggling);
  return [...words];
}

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
