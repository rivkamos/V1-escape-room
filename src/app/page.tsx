import { texts } from "../texts";
import { ConnectionStatus } from "./connection-status";
import { HomeScreen } from "./home-screen";

export default function HomePage() {
  return (
    <main>
      <h1>{texts.home.heading}</h1>
      <p>{texts.home.tagline}</p>
      <HomeScreen />
      <ConnectionStatus />
    </main>
  );
}
