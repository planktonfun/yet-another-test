<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/d7bee7eb-4c61-4a48-bde3-1f13a46da7fd

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Internet Multiplayer

The **GO ONLINE** button connects to the WebSocket realm on the same host as the app. In development, `npm run dev` starts that relay alongside Vite. For a production deployment, build and run the Node server:

```sh
npm run build
npm start
```

Deployments must run the Node process and allow WebSocket upgrades at `/realtime` (use HTTPS so browsers connect over WSS). Static-only hosting cannot provide this multiplayer endpoint. All connected players currently join one shared realm.

This is a multiplayer prototype: the WebSocket server relays messages, while the connected browser elected as realm leader still validates commands and publishes game events. It does not provide accounts, anti-cheat protection, or server-authoritative gameplay.
