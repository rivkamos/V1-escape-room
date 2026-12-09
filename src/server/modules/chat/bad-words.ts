/**
 * Words the chat masks (data only; the matching lives in ./word-filter.ts).
 *
 * Whole words only: "shit" is masked, "Shittim" is not. A Hebrew word is also masked after
 * prefix letters (ו, ה, ב, ל, מ, ש, כ), e.g. "והמטומטם". Letter case does not matter.
 * Keep words out that are innocent in common use (כוס = cup, זין = weapon, ass = donkey in
 * biblical English), since the players are often kids reading Tanakh-themed puzzles.
 */
export const BAD_WORDS: readonly string[] = [
  // Hebrew
  "מטומטם",
  "מטומטמת",
  "מטומטמים",
  "טמבל",
  "טמבלית",
  "דביל",
  "דבילית",
  "דבילים",
  "אידיוט",
  "אידיוטית",
  "אידיוטים",
  "מפגר",
  "מפגרת",
  "מפגרים",
  "מניאק",
  "מניאקית",
  "שמוק",
  "זונה",
  "שרמוטה",
  "חרא",
  "מזדיין",
  "תזדיין",
  "פאק",
  "פאקינג",
  // English
  "fuck",
  "fucking",
  "fucker",
  "motherfucker",
  "shit",
  "shitty",
  "bullshit",
  "bitch",
  "asshole",
  "bastard",
  "dick",
  "cunt",
  "whore",
  "slut",
  "crap",
  "idiot",
  "moron",
  "stupid",
];
