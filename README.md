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
- **Race** (`/#race`): a dash to read in a glance during a race, for a second screen or tablet. It shows rev lights, a flag/safety car/pit limiter banner, your position and lap, the gap to the cars ahead and behind with a per-lap trend (compared with the gap at the same point of the previous lap, so ▼ ahead = closing in) and a DRS-range hint, the delta, gear and speed, tyre wear and temperatures, fuel margin, ERS, DRS, and the cars three places either side of you. It has no charts and renders straight from each snapshot.
- **Trial** (`/#trial`): for time trial and hotlapping. Everything is measured against one reference lap, your personal best by default (the dropdown has the other options, and the choice is remembered separately from the Live screen). It shows the live delta with a bar and a "gaining/losing over the last 100 m" trend, the predicted lap time, a sector table (this lap, the reference, your best sector times and the **ideal lap**, and your last laps, purple = your best sector), the **next corner** with a countdown to the reference braking point and its target minimum speed, a **corner strip** that fills in green/red as you drive through each corner, and after every lap the corners where you gained or lost the most time with the reason (braked earlier/later, apex speed, throttle pickup). Charts of delta, speed and pedals have the corner apexes marked. Corners come from `shared/corners.ts` (see below), so they are detected on the reference lap and need a stored trace. A corner is only scored if the lap has samples for it, so opening the page mid-lap won't show made-up numbers.
- **Sessions** (`/#sessions`): the session manager. It shows the session being recorded (with an **End session** button) and every stored session, with Compare, Laps CSV, End and Delete per row. Delete asks for a second click. Tick rows (or the header box for all ended ones) to delete several at once.
- **Compare** (`/#compare`): pick drivers A and B (the same driver twice compares two of your own laps). It shows lap and sector times side by side, a lap-time trend, overlaid traces, a track map colored by who was faster in each mini-sector, and playback (Space = play/pause, ←/→ = seek, click a chart to jump).

### Corner analysis (Compare → Corners / Consistency)

Corners are detected automatically on the faster of the two loaded laps (speed dips of at least 10 km/h, plus flat-out bends found from track curvature), and both laps are measured against the same zones:

- **Brake m**: how far before the apex braking starts (brake ≥ 10%).
- **Min km/h**: minimum speed in the corner.
- **Pickup m**: metres from the minimum-speed point to full throttle (≥ 90% held for 15 m).
- **Exit km/h** and **Time s**: speed at the end of the zone and time spent in it. **Δ B–A** is time lost (red) or gained (green) per corner. The footer splits the lap delta into corners vs. the rest of the lap.

**Consistency** runs the same metrics over all stored laps of driver A or B and shows the lap-to-lap spread (σ) of braking point, minimum speed and pickup, plus the average time lost against the driver's own best pass through each corner. Braking points that vary by more than 10 m are shown in amber. Detection and metrics live in `shared/corners.ts`; thresholds are constants at the top of that file.

## Sessions

A session is recorded from the game's first Session packet until it is closed. It closes when:

- the game sends **Session Ended**. The server waits 3 s first, so the final lap times from the last SessionHistory packets still make it in;
- the game starts a **different session** (new session UID), e.g. you quit to the menu without a clean end;
- you press **End session** in the top bar or on the Sessions screen.

A closed session keeps all its laps and traces but records nothing more, even if the game keeps sending packets for it. A session that ends with no laps is discarded. A session left open by a crash or a killed server shows as ended, with its last update as the end time; if the server restarts mid-session it simply resumes.


The server stores lap times for every car (from the game's session history packet) and a full trace for every completed lap that has at least 80% of its samples. A lap that was already in progress when the server started or restarted won't have enough samples, so it gets no trace. Everything goes under `data/sessions/<uid>/`, so it survives server restarts.

Each trace stores, per 5 m bin: speed, throttle, brake, gear, rpm, steer, lap time, x/z position, lateral and longitudinal g, DRS, ERS store % and the lap-invalid flag. Traces recorded before the last four channels were added (format v1) just have them empty.

API:

| Endpoint | Returns |
|---|---|
| `GET /api/sessions` | session list (with `live` and `endedAt`) |
| `POST /api/sessions/:uid/close` | end the session being recorded (409 if it already ended) |
| `DELETE /api/sessions/:uid` | delete a session and its traces. Deleting the live one stops recording it |
| `GET /api/sessions/:uid` | lap times of every car |
| `GET /api/sessions/:uid/trace/:car/:lap` | lap trace JSON (`?download=1` to save as a file) |
| `GET /api/sessions/:uid/trace/:car/:lap.csv` | lap trace, one row per distance bin |
| `GET /api/sessions/:uid/laps.csv` | lap and sector times of every car |
| `GET /api/sessions/:uid/corners.csv[?ref=car-lap]` | per-corner metrics for every stored lap; corners come from `ref`, or by default the session's fastest valid lap |

The same downloads are in the **Export** menu on the Compare screen.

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
- `shared/corners.ts`: corner detection and per-corner metrics (used by the Compare view and `corners.csv`). `server/export.ts`: CSV exports.
- Styling: `styles.css` holds the existing panels. New UI uses Tailwind v4 (`web/src/tw.css`, without preflight so it doesn't restyle the old CSS). Theme colours map to the CSS variables: `bg-panel`, `text-muted`, `text-pos`, `border-border`, and so on.

Adding a metric: decode it in `parser.ts`, add it to the type in `shared/types.ts`, then read it in a component with `useStore(s => s.snap?.player...)`.

Notes: wheel arrays are ordered `[RL, RR, FL, FR]`. If a track map draws mirrored, flip `FLIP_X` or `FLIP_Z` in `TrackMap.tsx`.
