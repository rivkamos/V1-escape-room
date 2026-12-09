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
    tagline: "נעלתם במערה עתיקה מתחת לבית מדרש. יש לכם 45 דקות לצאת.",
    createRoom: "פתיחת חדר חדש",
    joinWithCode: "הצטרפות עם קוד",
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
  /** Keyed by the `code` the server sends in `{ error: { code } }` and WebSocket `{ type: "error", code }`. */
  errors: {
    not_found: "הדף המבוקש לא נמצא.",
    invalid_json: "הבקשה אינה תקינה.",
    body_too_large: "הבקשה גדולה מדי.",
    invalid_message: "ההודעה אינה תקינה.",
    unknown_message_type: "סוג הודעה לא מוכר.",
    internal_error: "אירעה שגיאה. נסו שוב.",
    bad_request: "הבקשה אינה תקינה.",
  },
} as const;

export type Texts = typeof he;
