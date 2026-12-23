# Kyle's Uno

A multiplayer web-based Uno clone.

Uses [Redux MC](https://github.com/kyle1320/redux-mc) for sharing game state across clients.

## Deployment

The Azure and Cloudflare hosts use the same client, game rules, and server logic.
Rooms are independent between hosts.

### Azure App Service

Run `npm run build && npm start` for the Node server locally. Pushes to `main`
continue to deploy to Azure.

The [production workflow](.github/workflows/deploy_prod.yml) builds with Node.js 24 LTS, as specified in [`package.json`](package.json).

Set the runtime for the `kc-uno` Azure App Service to Node.js 24 LTS separately; the workflow only sets the build version. On Linux, select Node.js 24 LTS in the app's stack settings. On Windows, set the platform to 64-bit and set `WEBSITE_NODE_DEFAULT_VERSION` to `~24`. Saving the runtime setting restarts the app. See [Azure's Node.js runtime configuration guide](https://learn.microsoft.com/en-us/azure/app-service/configure-language-nodejs#set-the-nodejs-version) for CLI instructions.

### Cloudflare Workers

Each room has a SQLite-backed Durable Object. Its WebSockets hibernate between
moves, and the room snapshot survives restarts and deployments. Empty rooms
expire 24 hours after the last player leaves. A build change may reconnect
clients, but it does not invalidate room snapshots. If a change to the server
state would break saved rooms, raise `FORMAT` in `src/worker/UnoRoom.ts` to start
them over.

Use Node.js 24 LTS and `npm ci`. Run `npm run dev:cloudflare` for a local Worker
with persistent room storage. For local cleanup tests, pass
`npm run dev:cloudflare -- --var ROOM_RETENTION_MS:5000`. Do not set that override
in production. Use `npm run build:cloudflare` to build the client and Worker, and
`npm run deploy:cloudflare -- --dry-run` to check the bundle without deploying.
For a manual deployment, run `npm run deploy:cloudflare` after the build.

Create or connect the Worker named `uno` to `kyle1320/uno` in Workers Builds.
Under **Settings > Build**, use:

| Setting                      | Value                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------- |
| Production branch            | `main` (or `cloudflare-hosting` to deploy that branch without triggering Azure) |
| Root directory               | `/` (repository root)                                                           |
| Build command                | `npm run build:cloudflare`                                                      |
| Deploy command               | `npm run deploy:cloudflare`                                                     |
| Non-production branch builds | Disabled                                                                        |
| Build variable               | `NODE_VERSION` = `24`                                                           |

Workers Builds supplies `WORKERS_CI_COMMIT_SHA`; the build embeds its first seven
characters in both bundles. Keep the default `uno.<account-subdomain>.workers.dev`
URL. No custom domain or DNS change is needed.

Workers Logs records errors, not invocation logs. The Analytics Engine dataset
`uno_games` is created on the first write. For `index1 = 'game_finished'`,
`double1` through `double4` hold the human count, AI count, duration in
milliseconds, and turn count; `blob1` is the comma-separated enabled boolean
rules. No player or room identifiers are sent.
