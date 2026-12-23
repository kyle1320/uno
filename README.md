# Kyle's Uno

A multiplayer web-based Uno clone.

Uses [Redux MC](https://github.com/kyle1320/redux-mc) for sharing game state across clients.

## Deployment

The [production workflow](.github/workflows/deploy_prod.yml) builds with Node.js 24 LTS, as specified in [`package.json`](package.json).

Set the runtime for the `kc-uno` Azure App Service to Node.js 24 LTS separately; the workflow only sets the build version. On Linux, select Node.js 24 LTS in the app's stack settings. On Windows, set the platform to 64-bit and set `WEBSITE_NODE_DEFAULT_VERSION` to `~24`. Saving the runtime setting restarts the app. See [Azure's Node.js runtime configuration guide](https://learn.microsoft.com/en-us/azure/app-service/configure-language-nodejs#set-the-nodejs-version) for CLI instructions.
