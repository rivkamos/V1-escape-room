import type { WsMessage } from "../module";

/** One open WebSocket. `state` is free for modules to store per-connection data (e.g. playerId). */
export interface Connection {
  readonly id: string;
  readonly state: Record<string, unknown>;
  send(message: WsMessage): void;
}

/**
 * In-memory registry of open connections grouped into named channels (e.g. `room:<id>`).
 * Single server instance only (see spec "Further Notes").
 */
export class Hub {
  private channels = new Map<string, Set<Connection>>();

  join(conn: Connection, channel: string): void {
    let members = this.channels.get(channel);
    if (!members) this.channels.set(channel, (members = new Set()));
    members.add(conn);
  }

  leave(conn: Connection, channel: string): void {
    const members = this.channels.get(channel);
    if (!members) return;
    members.delete(conn);
    if (members.size === 0) this.channels.delete(channel);
  }

  /** Removes the connection from every channel. Called by the server when a socket closes. */
  leaveAll(conn: Connection): void {
    for (const channel of [...this.channels.keys()]) this.leave(conn, channel);
  }

  members(channel: string): Connection[] {
    return [...(this.channels.get(channel) ?? [])];
  }

  publish(channel: string, message: WsMessage, options: { except?: Connection } = {}): void {
    for (const conn of this.channels.get(channel) ?? []) {
      if (conn !== options.except) conn.send(message);
    }
  }
}
