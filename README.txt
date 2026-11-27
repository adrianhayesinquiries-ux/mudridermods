MUDRIDER V45 — MULTIPLAYER BETA
===============================
This project contains the full V40 game plus a Multiplayer home-menu tab and a
Cloudflare Worker with a SQLite Durable Object WebSocket room relay.

DEPLOY (Windows / macOS / Linux)
1. Extract this ZIP into a folder. Install a current Node.js LTS if needed:
   https://nodejs.org/
2. Open a terminal in the extracted folder (where wrangler.jsonc is).
3. Run: npx wrangler@latest login
4. Run: npx wrangler@latest deploy
5. Open the workers.dev URL printed by Wrangler. The first deploy can ask you
   to register a workers.dev subdomain in your Cloudflare account.
   Cloudflare setup guide: https://developers.cloudflare.com/workers/get-started/guide/
   Review account limits and any costs before enabling a paid plan.

This is a Workers project, not a Pages direct-upload ZIP. Do not drag the whole
project into Pages: Pages alone does not run the Durable Object room server.
Keep the same Worker name to update the same website in future.

PLAY
- Home menu > MULTIPLAYER > choose a map > Join public room.
- Or Create Private > choose a map using arrows > Create Private Room > Copy Code > Enter Room.
- Friends open the SAME deployed site and enter the eight-digit room code (spaces optional); the map is selected automatically.
- Each player presses the existing START button to begin riding.
- The bottom-left room status shows the connected rider count, Leave button and typed chat. Press T to open chat, Enter to send (releasing typing focus), and Escape to close chat. Click a rider name to mute that rider.
- Click Wide Camera in the multiplayer HUD or Wide multiplayer camera in Settings. Press X to cycle as before. The room HUD shows V45. Cyan outlines show remote riders through terrain; toggle Outlines off/on in the room panel.
- Movement is sent up to 20 times per second and rendered with a 100–220 ms interpolation buffer. This smooths jitter but adds a small display delay.
- Public rooms are separated by map. Private rooms are separated by map and
  random code; the code is the access key, not an account or invitation list.
- Up to eight connections per room. Typed room chat (140 characters, basic server filter, rate limit, mute controls; not comprehensive moderation). No voice, personal profiles, player
  collisions or shared competitive scores. Players are anonymous; only bike
  type, basic frame colour and rendered transforms are relayed. Local physics,
  single-player scoring, controls and prior V39 edits remain in place.
- This is a client-driven free-ride prototype, not cheat-proof racing.

TESTING
- node test.mjs checks room code parsing, routing, pose validation and the relay
  with mocked sockets. ES-module parse/link and asset checksum checks passed.
- Live Cloudflare deployment, two-browser visual sync, latency and performance
  have NOT been tested. The free tier has usage limits; busy rooms may hit them.
- Check /api/multiplayer/health on the deployed site; it should return JSON with
  ok:true and version:4. /check.html checks the game asset checksums.

GITHUB UPDATE: upload extracted files from the V45 update ZIP to the same repository, keeping paths. Existing V41 media files remain valid. This update includes all V42 changes. Deploy to the same Worker name and retain migration v1.
