import { texts } from "../texts";
import { ConnectionStatus } from "./connection-status";
import { HomeScreen } from "./home-screen";
import styles from "./rooms.module.css";

/** S01 opening over the cave illustration (the body background), then S02 in the same place. */
export default function HomePage() {
  return (
    <main className={styles.opening}>
      <h1 className={styles.title}>{texts.home.heading}</h1>
      <p className={styles.subtitle}>{texts.home.subtitle}</p>
      <HomeScreen />
      <ConnectionStatus />
    </main>
  );
}
