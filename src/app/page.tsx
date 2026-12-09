import { texts } from "../texts";
import { ConnectionStatus } from "./connection-status";

export default function HomePage() {
  return (
    <main>
      <h1>{texts.home.heading}</h1>
      <p>{texts.home.tagline}</p>
      <div className="actions">
        <button className="primary" type="button">
          {texts.home.createRoom}
        </button>
        <button type="button">{texts.home.joinWithCode}</button>
      </div>
      <ConnectionStatus />
    </main>
  );
}
