import { BAD_WORDS } from "./bad-words";

/** One-letter Hebrew prefixes (and, the, in, to, from, that, as), up to three in a row ("ושכש..." is rare). */
const HEBREW_PREFIXES = "[ובהלמשכ]{0,3}";

/** A letter or a combining mark (niqqud), so a word boundary is never drawn inside a Hebrew word. */
const WORD_CHAR = "[\\p{L}\\p{M}\\p{N}]";

/**
 * Matches a listed word on its own (not inside a longer word), after optional Hebrew prefixes.
 * Longer words come first, so "fucking" is masked whole, not as "fuck" + "ing".
 */
const BAD_WORD_PATTERN = new RegExp(
  `(?<!${WORD_CHAR})(${HEBREW_PREFIXES})(${[...BAD_WORDS]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|")})(?!${WORD_CHAR})`,
  "giu",
);

/** Replaces every listed bad word in `text` with one `*` per character; keeps everything else. */
export function maskBadWords(text: string): string {
  return text.replace(BAD_WORD_PATTERN, (_match, prefix: string, word: string) => prefix + "*".repeat([...word].length));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
