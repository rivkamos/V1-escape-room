import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/**
 * Answer normalisation (src/server/answers), through the API: a typing puzzle accepts an answer
 * whatever its niqqud, final letters, spaces, quotes and ktiv male/haser.
 */

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

/** A typing puzzle that accepts `accepted`; `verdicts` answers it with each typed text. */
async function puzzleAccepting(...accepted: string[]) {
  const puzzleId = await seedPuzzle(server, { acceptedAnswers: accepted });
  return { verdicts: (...typed: string[]) => verdicts(puzzleId, typed) };
}

let players = 0;

/**
 * Sends each answer from a player in a fresh room (a correct answer moves a room on to the next
 * puzzle, so each room starts on this one); returns whether each one was accepted.
 */
async function verdicts(puzzleId: string, typed: string[]): Promise<boolean[]> {
  const results: boolean[] = [];
  for (const answer of typed) {
    const browserId = `browser-${++players}`;
    const { code } = await openRoom(server, "שרה", browserId);
    const { ws } = await enterRoom(server, code, browserId);
    ws.send({ type: "puzzle_answer", puzzleId, answer });
    results.push((await ws.next<{ correct: boolean }>("puzzle_answer_result")).correct);
    await ws.close();
  }
  return results;
}

describe("answer normalisation", () => {
  it("ignores niqqud and cantillation marks", async () => {
    const { verdicts } = await puzzleAccepting("ירושלים");

    expect(await verdicts("יְרוּשָׁלַיִם", "יְרוּשָׁלַ֫יִם", "יְ֯רוּשָׁלָ֑ם")).toEqual([true, true, true]);
  });

  it("matches niqqud in the accepted answer against plain typing", async () => {
    const { verdicts } = await puzzleAccepting("שִׁבְעַת הַמִּינִים");

    expect(await verdicts("שבעת המינים")).toEqual([true]);
  });

  it("treats final and regular letter forms as the same letter", async () => {
    const { verdicts } = await puzzleAccepting("ארץ כנען");

    // A final letter typed mid-word, and a regular letter typed at the end of a word.
    expect(await verdicts("ארצ כנענ", "ארץכנען", "ארץ כנעם")).toEqual([true, true, false]);
  });

  it("ignores spaces, maqaf and hyphens", async () => {
    const { verdicts } = await puzzleAccepting("בית המקדש");

    expect(await verdicts("ביתהמקדש", "  בית   המקדש  ", "בית־המקדש", "בית-המקדש", "בית\tהמקדש")).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it("ignores geresh, gershayim and every kind of quote mark", async () => {
    const { verdicts } = await puzzleAccepting('רמב"ם');

    expect(await verdicts("רמבם", "רמב״ם", "רמב'ם", "רמב“ם", "רמב”ם", "רמב׳׳ם")).toEqual([true, true, true, true, true, true]);
  });

  it("ignores a geresh on an abbreviation or a foreign sound", async () => {
    const { verdicts } = await puzzleAccepting("ג'רבה");

    expect(await verdicts("גרבה", "ג׳רבה", "ג`רבה", "ג’רבה")).toEqual([true, true, true, true]);
  });

  it("accepts ktiv male and ktiv haser of the same word", async () => {
    const { verdicts } = await puzzleAccepting("שלמה המלך");

    expect(await verdicts("שלומה המלך", "שְׁלֹמֹה הַמֶּלֶךְ")).toEqual([true, true]);
  });

  it("accepts ktiv haser when the accepted answer is written male", async () => {
    const { verdicts } = await puzzleAccepting("ירושלים");

    expect(await verdicts("ירושלם", "ירשלים")).toEqual([true, true]);
  });

  it("does not drop vav and yod from short words, where they tell words apart", async () => {
    const { verdicts } = await puzzleAccepting("בית", "יום", "שור", "עיר", "מי");

    expect(await verdicts("בת", "ים", "שר", "ער", "מ")).toEqual([false, false, false, false, false]);
  });

  it("accepts a short word's other spelling when the puzzle lists it", async () => {
    const { verdicts } = await puzzleAccepting("דוד", "דויד");

    expect(await verdicts("דוד", "דויד", "דד")).toEqual([true, true, false]);
  });

  it("applies ktiv male/haser word by word, so a second word keeps its first letter", async () => {
    const { verdicts } = await puzzleAccepting("בית יעקב");

    expect(await verdicts("בת עקב", "בית יעקוב", "ביתיעקב")).toEqual([false, true, true]);
  });

  it("accepts doubled vav and yod of ktiv male", async () => {
    const { verdicts } = await puzzleAccepting("תקוה");

    expect(await verdicts("תקווה", "תיקווה")).toEqual([true, true]);
  });

  it("keeps a first vav or yod, so a different word does not match", async () => {
    const { verdicts } = await puzzleAccepting("יהודה");

    expect(await verdicts("הודה", "יהדה")).toEqual([false, true]);
  });

  it("still tells different answers apart", async () => {
    const { verdicts } = await puzzleAccepting("חברון");

    expect(await verdicts("חיפה", "חבר", "חברונים", "'''")).toEqual([false, false, false, false]);
  });

  it("ignores letter case and accents in Latin answers, and keeps digits", async () => {
    const { verdicts } = await puzzleAccepting("Rashi 1040");

    expect(await verdicts("rashi1040", "RÁSHI 1040", "rashi 1041")).toEqual([true, true, false]);
  });

  it("matches Hebrew presentation forms to plain letters", async () => {
    const { verdicts } = await puzzleAccepting("שבת");

    // U+FB2A (shin with shin dot) and U+FB31 (bet with dagesh), as some keyboards and PDFs produce.
    expect(await verdicts("שׁבּת")).toEqual([true]);
  });
});
