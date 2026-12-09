/**
 * Answer normalisation: decides whether a typed Hebrew answer means the same as an accepted one.
 *
 *   answerMatches("יְרוּשָׁלַיִם", ["ירושלים"])  // true
 *
 * Pure (no I/O). Puzzle types call it when they compare typed text.
 *
 * Two answers match when either of their keys is equal:
 * - the spelling key: the letters as typed, without spaces (so "ביתהמקדש" matches "בית המקדש");
 * - the ktiv key: word by word, without the vowel letters of ktiv male (so "שלומה" matches "שלמה").
 */

/** Whether `typed` matches any of `accepted`, after normalising both sides. */
export function answerMatches(typed: string, accepted: readonly string[]): boolean {
  const words = toWords(typed);
  if (words.length === 0) return false;
  const spelling = spellingKey(words);
  const ktiv = ktivKey(words);
  return accepted.some((a) => {
    const other = toWords(a);
    return spellingKey(other) === spelling || ktivKey(other) === ktiv;
  });
}

/** Final letters (sofiyot) and their regular forms: ך→כ, ם→מ, ן→נ, ף→פ, ץ→צ. */
const FINAL_TO_REGULAR: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

/**
 * A word keeps its vowel letters unless at least this many letters remain without them. In short
 * words ו and י are what tell words apart (בית/בת, יום/ים, עיר/ער); list both spellings of
 * such a word as accepted answers when both should count (דוד, דויד).
 */
const MIN_KTIV_SKELETON = 3;

/**
 * The answer's words, normalised:
 * 1. Unicode compatibility decomposition (NFKD): Hebrew presentation forms (e.g. שּׁ as one
 *    character) split into letter + marks; Latin letters lose their accents.
 * 2. Drop every mark: niqqud and cantillation.
 * 3. Final letters become regular letters; Latin letters are lower-cased.
 * 4. Spaces, maqaf and hyphens separate words. Geresh ׳, gershayim ״, ASCII and curly quotes and
 *    other punctuation are dropped. Only letters and digits remain.
 */
function toWords(answer: string): string[] {
  return answer
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[ךםןףץ]/g, (c) => FINAL_TO_REGULAR[c]!)
    .toLowerCase()
    .split(/[\s\-־]+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word !== "");
}

function spellingKey(words: string[]): string {
  return words.join("");
}

/**
 * Ktiv male/haser: in each word, ו and י are dropped except as its first letter (a first ו or י is
 * a consonant or the conjunction), when enough letters remain (MIN_KTIV_SKELETON). So "ירושלים",
 * "ירושלם" and "ירשלים" match, and so do "תקוה" and "תקווה".
 */
function ktivKey(words: string[]): string {
  return words
    .map((word) => {
      const skeleton = word.charAt(0) + word.slice(1).replace(/[וי]/g, "");
      return skeleton.length >= MIN_KTIV_SKELETON ? skeleton : word;
    })
    .join(" ");
}
