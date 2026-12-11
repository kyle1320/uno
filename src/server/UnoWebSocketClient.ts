import { WebSocketClient } from "redux-mc/server";

import * as Uno from "../spec";
import { UnoServer } from "./UnoServer";
import { track } from "./util";

export class UnoWebSocketClient extends WebSocketClient<Uno.Spec> {
  private roomName: string;

  public constructor(socket: WebSocket, store: UnoServer, id: string) {
    super(socket, store, id);
    this.roomName = store.roomName;
  }

  protected override sendError(error: unknown): void {
    track((ai) =>
      ai.trackException({
        exception: error as Error
      })
    );

    super.sendError(error);
  }

  protected override connect() {
    track((ai) =>
      ai.trackEvent({
        name: "WS Open",
        properties: {
          clientId: this.id
        }
      })
    );

    super.connect();
  }

  protected override disconnect() {
    track((ai) =>
      ai.trackEvent({
        name: "WS Close",
        properties: {
          clientId: this.id
        }
      })
    );

    super.disconnect();
  }
}
