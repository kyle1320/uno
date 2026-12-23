import { parse, serialize } from "cookie";

import nouns from "../server/nounlist.json";
import { UnoRoom } from "./UnoRoom";

export { UnoRoom };

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<UnoRoom>;
  GAMES: AnalyticsEngineDataset;
  ROOM_RETENTION_MS?: string;
}

function clientIdentity(request: Request) {
  const url = new URL(request.url);
  const id = parse(request.headers.get("Cookie") ?? "").clientid || crypto.randomUUID();
  return {
    id,
    cookie: serialize("clientid", id, {
      maxAge: 2592000,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: url.protocol === "https:"
    })
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { id, cookie } = clientIdentity(request);
      // Match the existing Node host's public identifier.
      const hash = await crypto.subtle.digest("MD5", new TextEncoder().encode(id));
      const publicId = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const room = env.ROOMS.getByName(url.pathname.slice(1).toLowerCase());
      const response = await room.fetch("https://room/connect", {
        headers: { Upgrade: "websocket", "X-Player-ID": publicId }
      });
      if (response.status !== 101 || !response.webSocket) {
        console.error("Room upgrade failed");
        return new Response("Room upgrade failed", { status: 502 });
      }
      return new Response(null, {
        status: 101,
        webSocket: response.webSocket,
        headers: { "Set-Cookie": cookie }
      });
    }

    if (request.method === "POST" && url.pathname === "/newroom") {
      const start = Math.floor(Math.random() * nouns.length);
      for (let i = 0; i < nouns.length; i++) {
        const name = nouns[(start + i) % nouns.length];
        if (!(await env.ROOMS.getByName(name).inUse())) return new Response(name);
      }
      console.error("No available room names");
      return new Response("No available room names", { status: 503 });
    }

    const response = await env.ASSETS.fetch(request);
    if (!response.headers.get("Content-Type")?.startsWith("text/html")) return response;
    const page = new Response(response.body, response);
    page.headers.set("Set-Cookie", clientIdentity(request).cookie);
    page.headers.set("Cache-Control", "no-store");
    return page;
  }
} satisfies ExportedHandler<Env>;
