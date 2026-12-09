/**
 * Answer normalisation: decides whether a typed Hebrew answer means the same as an accepted one.
 *
 *   answerMatches("יְרוּשָׁלַיִם", ["ירושלים"])  // true
 *
 * Pure (no I/O). Puzzle types call it when they compare typed text.
 */

/** Whether `typed` matches any of `accepted`, after normalising both sides. */
export function answerMatches(typed: string, accepted: readonly string[]): boolean {
  const key = answerKey(typed);
  if (key === "") return false;
  return accepted.some((a) => answerKey(a) === key);
}

/** Final letters (sofiyot) and their regular forms: ך→כ, ם→מ, ן→נ, ף→פ, ץ→צ. */
const FINAL_TO_REGULAR: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

/**
 * The comparison key of an answer. Two answers match when their keys are equal.
 *
 * 1. Unicode compatibility decomposition (NFKD): Hebrew presentation forms (e.g. שּׁ as one
 *    character) split into letter + marks; Latin letters lose their accents.
 * 2. Drop every mark: niqqud and cantillation (U+0591–U+05C7 non-letters, plus any combining mark).
 * 3. Final letters become regular letters.
 * 4. Keep only letters and digits: spaces, maqaf, hyphens, geresh ׳, gershayim ״, ASCII and curly
 *    quotes and other punctuation are ignored.
 * 5. Ktiv male/haser: the vowel letters ו and י are dropped everywhere except as the first letter,
 *    so "שלמה" and "שלומה", "ירושלים" and "ירושלם", "דויד" and "דוד" match. (A first ו is usually
 *    a real consonant or the conjunction, and a first י a real consonant.)
 * 6. Latin letters are lower-cased.
 */
function answerKey(answer: string): string {
  const letters = answer
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[ךםןףץ]/g, (c) => FINAL_TO_REGULAR[c]!)
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
  return letters.charAt(0) + letters.slice(1).replace(/[וי]/g, "");
}
