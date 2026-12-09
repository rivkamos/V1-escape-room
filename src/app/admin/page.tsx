import type { Metadata } from "next";
import { texts } from "../../texts";
import { AdminScreen } from "./admin-screen";
import styles from "./admin.module.css";

export const metadata: Metadata = {
  title: `${texts.admin.title} | ${texts.app.title}`,
  robots: { index: false, follow: false },
};

/**
 * Admin screen: password login, then the puzzle list and editor. The page itself holds no
 * content: everything comes from /api/admin/*, which refuses requests without a valid login.
 */
export default function AdminPage() {
  return (
    <main className={styles.admin}>
      <h1>{texts.admin.title}</h1>
      <AdminScreen />
    </main>
  );
}
