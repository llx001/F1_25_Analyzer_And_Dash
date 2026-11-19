# F1 25 Telemetry

A LAN dashboard for F1 25 UDP telemetry. No auth and no accounts.

```
F1 25 ──UDP :22025──▶ Node server (parse + aggregate) ──WebSocket /ws @60Hz──▶ React dashboard
```

## Run

```bash
npm install
npm run dev        # server (tsx watch) + Vite (HMR) → open http://localhost:5025
```

From a tablet or second screen: `http://<this-machine-ip>:5025`. The server prints the LAN IPs on startup.

**In game:** Settings → Telemetry: UDP Telemetry **On**, Broadcast **Off**, IP = this machine, Port **22025**, Send Rate **60Hz**, UDP Format **2025**.

| Script | What it does |
|---|---|
| `npm run dev` | Server and web app, both hot-reloading |
| `npm run record` | Server only, and writes raw packets to `recordings/*.f1rec` |
| `npm run replay -- recordings/x.f1rec [--speed 2]` | Sends a recording back over UDP, looping. Run it next to `npm run dev`. |
| `npm start` | Builds the web app, and the server hosts it on `:3025` |
| `npm run typecheck` | Type-checks web and server |

Env vars: `UDP_PORT` (22025), `HTTP_PORT` (3025), `WEB_PORT` (5025, fixed: Vite exits if it is taken instead of picking another port), `BROADCAST_HZ` (60).

Record one session and replay it while you work on the UI, so you don't need to be in a car.

## Screens

- **Live** (`/`): the dashboard. The traces compare your current lap with a reference lap, picked in the dropdown next to "Lap traces": your previous lap, your best lap, the session's fastest lap, or any stored lap of any car.
- **Compare** (`/#compare`): pick drivers A and B (the same driver twice compares two of your own laps). It shows lap and sector times side by side, a lap-time trend, overlaid traces, a track map colored by who was faster in each mini-sector, and playback (Space = play/pause, ←/→ = seek, click a chart to jump).

## Lap history

The server stores lap times for every car (from the game's session history packet) and a full trace for every completed lap that has at least 80% of its samples. A lap that was already in progress when the server started or restarted won't have enough samples, so it gets no trace. Everything goes under `data/sessions/<uid>/`, so it survives server restarts.

API: `GET /api/sessions`, `GET /api/sessions/:uid`, `GET /api/sessions/:uid/trace/:car/:lap`.

## Latency

The server pushes a snapshot as soon as each CarTelemetry packet arrives, capped at `BROADCAST_HZ`. The browser connects straight to the server, not through the Vite proxy, and renders at most once per animation frame using the newest snapshot. If rendering falls behind, frames are dropped instead of queueing. The top bar shows the server-to-screen delay in ms. It's only accurate when the browser runs on the same machine as the server.

## Layout

- `server/parser.ts`: binary decoders, one function per packet id. Add new fields here.
- `server/state.ts`: merges packets into one state and builds the `Snapshot` sent to clients.
- `shared/types.ts`: the wire types shared by server and web. Change a type and both sides fail to typecheck until they match.
- `shared/constants.ts`: track, team, tyre and session lookup tables.
- `server/history.ts`: lap history and trace storage, and the read side of the API.
- `web/src/laps.ts`: live current-lap trace and reference lap, binned every 5 m of lap distance, plus the live delta and the track outline (saved per track in localStorage).
- `web/src/trace.ts`, `web/src/playback.ts`: time and distance lookups on stored traces, and the playback clock.
- `web/src/views/`: `Live` and `Compare` screens. `web/src/components/Plot.tsx` is the shared uPlot wrapper.
- `web/src/components/*`: one file per dashboard panel.

Adding a metric: decode it in `parser.ts`, add it to the type in `shared/types.ts`, then read it in a component with `useStore(s => s.snap?.player...)`.

Notes: wheel arrays are ordered `[RL, RR, FL, FR]`. If a track map draws mirrored, flip `FLIP_X` or `FLIP_Z` in `TrackMap.tsx`.
