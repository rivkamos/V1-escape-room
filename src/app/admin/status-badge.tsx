import type { PuzzleStatus } from "../../shared/admin";
import { texts } from "../../texts";
import styles from "./admin.module.css";

/** A puzzle's status in words, with a frame style per status (never colour alone). */
export function StatusBadge({ status }: { status: PuzzleStatus }) {
  return (
    <span className={styles.badge} data-status={status}>
      {texts.admin.status[status]}
    </span>
  );
}
