/**
 * All user-facing Hebrew strings. UI code must import from `src/texts`, never hard-code text.
 * To add a language later, add a sibling file with the same shape (`typeof he`).
 * Group keys by screen/module so parallel branches touch different sections.
 */
export const he = {
  app: {
    title: "חדר בריחה: מערת הגניזה",
    description: "חדר בריחה אונליין בעברית על היסטוריה וגיאוגרפיה יהודית",
    desktopOnly: "המשחק מותאם למחשב בלבד.",
  },
  home: {
    heading: "מערת הגניזה",
    subtitle: "חמישה אזורים. סוד אחד. 45 דקות.",
    createRoom: "פתיחת חדר חדש",
    joinWithCode: "הצטרפות עם קוד",
    createHeading: "פתיחת חדר חדש",
    joinHeading: "הצטרפות לחדר",
    create: "פתיחת החדר",
    nicknameLabel: "הכינוי שלי",
    nicknameHint: "בלי הרשמה ובלי סיסמה. הכינוי יישמר בדפדפן הזה.",
    codeLabel: "קוד החדר",
    codeHint: "4 או 5 אותיות באנגלית, כמו שקיבלתם ממי שפתח את החדר.",
    codeInvalid: "קוד החדר הוא 4 או 5 אותיות באנגלית. בדקו את הקוד ונסו שוב.",
    join: "הצטרפות",
    back: "חזרה",
    working: "רק רגע...",
  },
  room: {
    heading: "החדר שלכם",
    codeLabel: "קוד החדר",
    copyCode: "העתקת הקוד",
    copied: "✓ הקוד הועתק",
    copyFailed: "לא הצלחנו להעתיק. סמנו את הקוד והעתיקו אותו ידנית.",
    shareHint: "שלחו את הקוד למי שתרצו שיצטרף. אפשר לשחק לבד, ואפשר שיצטרפו עוד עד 8 שחקנים בכל שלב.",
    playersHeading: "שחקנים בחדר",
    playerCount: (count: number, max: number) => `${count} מתוך ${max}`,
    offline: "(לא מחובר/ת כרגע)",
    you: "(אני)",
    loading: "טוען את החדר...",
    backHome: "חזרה למסך הפתיחה",
    reconnecting: "החיבור לשרת נותק. מתחברים מחדש...",
    leave: "יציאה מהחדר",
  },
  puzzle: {
    heading: "החידה",
    noPuzzle: "עוד אין חידות מאושרות במערה. חזרו בקרוב.",
    unsupported: "את החידה הזאת עוד אי אפשר להציג.",
    answerLabel: "התשובה שלכם",
    answerHint: "אפשר לכתוב עם ניקוד או בלי, בכתיב מלא או חסר.",
    submit: "בדיקה",
    checking: "בודקים...",
    correct: "נכון! פתרתם את החידה.",
    wrong: "עדיין לא, נסו כיוון אחר",
    /** Choice puzzle (07b). */
    choice: {
      legend: "בחרו תשובה אחת",
      hint: "אפשר לעבור בין התשובות בחיצים. הבחירה נבדקת רק אחרי אישור.",
      confirm: "אישור הבחירה",
    },
    /** Order puzzle (07c). */
    order: {
      hint: "גררו כל פריט למקומו בסדר. אפשר גם בלי גרירה: לחצו על פריט כדי לבחור אותו, והזיזו אותו בכפתורים.",
      poolLabel: "פריטים שעוד לא סודרו",
      poolEmpty: "כל הפריטים בסדר שלכם.",
      sequenceLabel: "הסדר שלכם",
      sequenceEmpty: "גררו לכאן פריטים, או בחרו פריט ולחצו \"הוספה לסדר\".",
      dragHandle: "ידית גרירה",
      place: "הוספה לסדר",
      moveUp: "הזזה למעלה",
      moveDown: "הזזה למטה",
      putBack: "החזרה לפריטים",
      toolbar: "הזזת הפריט שנבחר",
      noneSelected: "בחרו פריט כדי להזיז אותו.",
      selected: (item: string) => `נבחר: ${item}`,
      placed: (item: string, position: number, count: number) => `${item}: מקום ${position} מתוך ${count}`,
      putBackDone: (item: string) => `${item} חזר לפריטים שעוד לא סודרו`,
      remaining: (count: number) => (count === 1 ? "נותר פריט אחד לסדר לפני הבדיקה" : `נותרו ${count} פריטים לסדר לפני הבדיקה`),
    },
  },
  /** The safe puzzle (07e, interaction type `interactive`). */
  safe: {
    region: "כספת עם לוח מספרים",
    instructions: "לחצו על הספרות או הקלידו אותן במקלדת. Backspace מוחק ספרה, Escape מאפס, Enter פותח.",
    display: (entered: string, length: number) =>
      entered === ""
        ? `הקוד ריק, ${length} ספרות`
        : `הקוד: ${entered.split("").join(" ")} (${entered.length} מתוך ${length} ספרות)`,
    keypad: "לוח המספרים",
    delete: "מחיקה",
    deleteLabel: "מחיקת הספרה האחרונה",
    reset: "איפוס",
    resetLabel: "איפוס הקוד",
    open: "פתיחת הכספת",
  },
  connection: {
    connecting: "מתחבר לשרת...",
    connected: "מחובר",
    disconnected: "החיבור לשרת נותק",
  },
  sound: {
    mute: "השתקת הצלילים",
    unmute: "הפעלת הצלילים",
    onState: "צלילים פועלים",
    mutedState: "צלילים מושתקים",
  },
  chat: {
    heading: "צ'אט החדר",
    turnOff: "כיבוי הצ'אט",
    turnOn: "הפעלת הצ'אט",
    offNote: "הצ'אט כבוי בדפדפן הזה. ההודעות נשמרות, ואפשר להפעיל אותו שוב בכל רגע.",
    empty: "עדיין אין הודעות. אפשר לשאול את החברים מה הם מצאו.",
    inputLabel: "הודעה לכל מי שבחדר",
    placeholder: "כתבו הודעה קצרה...",
    send: "שליחה",
    you: "אני",
    unknownPlayer: "שחקן",
    offline: "אפשר לשלוח הודעות כשהחיבור יחזור.",
  },
  /** Puzzle type `image_click`: clicking objects in a picture. */
  imageClick: {
    sceneLabel: "התמונה של החידה",
    instruction: (count: number) =>
      count === 1
        ? "לחצו על החפץ הנכון בתמונה, או בחרו אותו ברשימה, ואז לחצו על בדיקה."
        : `בחרו ${count} חפצים בתמונה או ברשימה, ואז לחצו על בדיקה.`,
    listLabel: "החפצים בתמונה",
    picked: (count: number, of: number) => `נבחרו ${count} מתוך ${of}`,
    pickedMark: "✓",
    discoveredHeading: "מה גיליתם",
  },
  /** Keyed by the `code` the server sends in `{ error: { code } }` and WebSocket `{ type: "error", code }`. */
  errors: {
    not_found: "הדף המבוקש לא נמצא.",
    invalid_json: "הבקשה אינה תקינה.",
    body_too_large: "הבקשה גדולה מדי.",
    invalid_message: "ההודעה אינה תקינה.",
    unknown_message_type: "סוג הודעה לא מוכר.",
    internal_error: "אירעה שגיאה. נסו שוב.",
    bad_request: "הבקשה אינה תקינה.",
    // rooms
    room_not_found: "לא מצאנו חדר עם הקוד הזה. בדקו את הקוד ונסו שוב.",
    room_closed: "החדר הזה נסגר כי לא הייתה בו פעילות 24 שעות. אפשר לפתוח חדר חדש.",
    room_full: "החדר מלא: יש בו כבר 8 שחקנים.",
    not_in_room: "עדיין לא הצטרפתם לחדר הזה. בחרו כינוי והצטרפו עם הקוד.",
    nickname_taken: "הכינוי הזה כבר תפוס בחדר. בחרו כינוי אחר.",
    invalid_nickname: "יש לבחור כינוי באורך 1 עד 20 תווים.",
    invalid_browser_id: "לא הצלחנו לזהות את הדפדפן. רעננו את הדף ונסו שוב.",
    // chat
    invalid_chat_message: "אפשר לשלוח הודעה באורך 1 עד 200 תווים.",
    // puzzles
    puzzle_not_current: "החידה הזאת כבר לא פתוחה. עברו לחידה הנוכחית.",
  },
} as const;

export type Texts = typeof he;
