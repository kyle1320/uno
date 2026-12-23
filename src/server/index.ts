import * as http from "http";
import * as path from "path";
import * as url from "url";
import * as crypto from "crypto";

import Express from "express";
import WebSocket from "ws";
import * as cookie from "cookie";
import compression from "compression";
import * as appInsights from "applicationinsights";

import { UnoServer } from "./UnoServer";
import nouns from "./nounlist.json";
import { UnoWebSocketClient } from "./UnoWebSocketClient";
import { track } from "./util";
import * as Uno from "../spec";

const CLIENT_ID_COOKIE = "clientid";

function getRoomName(roomUrl: string) {
  const path = url.parse(roomUrl).pathname || "";
  if (path.startsWith("/")) return path.substring(1);
  return path;
}

function getClientIdCookie(req: http.IncomingMessage) {
  const parsed = cookie.parse(req.headers.cookie || "");
  return parsed[CLIENT_ID_COOKIE];
}

export class RoomServer {
  private server: http.Server;
  private rooms: { [name: string]: UnoServer };

  public constructor() {
    this.rooms = {};

    const app = Express();
    this.server = http.createServer(app);
    const wss = new WebSocket.Server({ server: this.server });

    wss.on("headers", (headers, req) => {
      const id = getClientIdCookie(req) || crypto.randomUUID();
      headers.push("Set-Cookie: " + cookie.serialize(CLIENT_ID_COOKIE, id, { maxAge: 2592000 }));
      (req as any)._clientid = id;
    });

    wss.on("connection", (ws, req) => {
      const room = getRoomName(req.url || "").toLowerCase();
      const privateId = (req as any)._clientid as string;

      if (!(room in this.rooms)) {
        const store = new UnoServer(room, {
          onError: (error) => {
            console.error(error);
            track((ai) => ai.trackException({ exception: error as Error }));
          },
          onExpired: () => {
            this.rooms[room].dispose();
            delete this.rooms[room];
          },
          onRequest: (action, client) => {
            // Meta actions may contain a queued display name.
            const mayHaveName = action.kind === "Meta" || action.type === Uno.L3.actions.setName.type;
            track((ai) =>
              ai.trackEvent({
                name: "WS Request",
                properties: {
                  kind: action.kind,
                  type: action.type,
                  payload: "payload" in action && !mayHaveName ? action.payload : "",
                  clientId: client.id,
                  room
                }
              })
            );
          }
        });
        this.rooms[room] = store;
      }

      // don't leak the private client id as it could be used by anyone
      const publicId = crypto.createHash("md5").update(privateId).digest("hex");
      new UnoWebSocketClient(ws as any, this.rooms[room], publicId);
    });

    app.use(compression());

    app.use((req, res, next) => {
      const id = getClientIdCookie(req) || crypto.randomUUID();
      res.setHeader("Set-Cookie", cookie.serialize(CLIENT_ID_COOKIE, id, { maxAge: 2592000 }));
      next();
    });

    app.use(Express.static(path.resolve(__dirname, "./public")));
    app.post("/newroom", (_, res) => res.end(this.getRandomRoom()));
    app.use("*", (req, res) => {
      res.sendFile(path.resolve(__dirname, "./public/index.html"));
    });
  }

  public start() {
    this.server.listen(process.env.PORT || 3000, () => {
      console.log("Server started");
    });
  }

  private getRandomRoom() {
    let room: string;
    do {
      room = nouns[Math.floor(Math.random() * nouns.length)];
    } while (room in this.rooms);
    return room;
  }
}

// Application Insights 3 leaves an unusable default client when unconfigured, so only set it up when configured.
const appInsightsConfigured =
  !!process.env.APPLICATIONINSIGHTS_CONNECTION_STRING || !!process.env.APPINSIGHTS_INSTRUMENTATIONKEY;

if (process.env.NODE_ENV === "production" && appInsightsConfigured) {
  try {
    // Requests carry visitors' IP addresses, which Azure would look up a location from.
    appInsights.setup().setAutoCollectRequests(false).setSendLiveMetrics(true).start();
  } catch (e) {
    console.warn(e);
  }
}

new RoomServer().start();
