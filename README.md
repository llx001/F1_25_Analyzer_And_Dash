# F1 25 Telemetry

A LAN dashboard for F1 25 UDP telemetry. No auth and no accounts.

```
F1 25 ──UDP :22025──▶ Node server (parse + aggregate) ──WebSocket /ws @60Hz──▶ React dashboard
```

## Vibe coded

This whole project is **vibe coded**: it was built for fun, mostly by prompting an AI coding assistant and
keeping whatever worked. Nobody reviewed it line by line, there are no tests to speak of, and the numbers it shows
(deltas, corner times, fuel, tyre wear, gaps, ideal laps) are best-effort estimates from the game's UDP feed, not
official or verified data.

**No responsibility is taken for anything.** The software is provided as is, without warranty of any kind. Use it at
your own risk: if it crashes, shows wrong numbers, loses your sessions, or makes you brake too late into Turn 1, that's
on you. It has no authentication, so only run it on a network you trust.

It's a fun project, not a product. Enjoy it, fork it, break it.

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

Env vars: `UDP_PORT` (22025), `HTTP_PORT` (3025), `WEB_PORT` (5025, fixed: Vite exits if it is taken instead of picking another port), `BROADCAST_HZ` (60), `DB_PATH` (`data/telemetry.db`). Needs Node 22.13 or newer (the database is Node's built-in `node:sqlite`, no extra dependency).

Record one session and replay it while you work on the UI, so you don't need to be in a car.

## Screens

The app is organised in **modes**, each with a few **screens**. The URL is `#/<mode>/<screen>`; `#/` is the home menu (big tiles, made for a tablet). **Every device remembers its own last screen** (localStorage), so a tablet that was left on the Race dash reopens there while your PC shows something else. The old links `#race`, `#trial`, `#compare` and `#sessions` still work. Back/Forward move between screens.

The top bar has the mode switcher, the screens of the current mode, the session chips, and a per-device **Kiosk** toggle: with it on, the bar is hidden on dash screens (tap the top-left corner or press Esc to bring it back). When the game's session type doesn't match the mode you are in, a yellow chip offers to switch ("Race detected → open Race?"). It never switches by itself.

| Mode | Screen | What it is |
|---|---|---|
| Practice | Overview | The original dashboard: cluster, tyres, timing, traces vs a reference lap, map, standings. The reference dropdown next to "Lap traces" offers your previous lap, your best, the session's fastest, or any stored lap. |
| | Traces | The lap traces full screen. |
| | Map | Track map with every car. |
| Time Trial | Coach | For hotlapping. Everything is measured against one reference lap (your PB by default). Live delta with a bar and a "gaining/losing over the last 100 m" trend, predicted lap, sector table with your best sectors and the **ideal lap**, the **next corner** with a countdown to the reference braking point, a corner strip that fills in green/red as you drive, and after every lap the corners where you gained or lost most, with the reason. |
| | Delta | Just the delta, huge, with a bar and trend: for a screen next to the wheel. A dash screen. |
| Race | Dash | A glance-able dash without what the game already shows (no speed, gear or rev lights): flags, position and lap, gaps ahead/behind with a per-lap trend and DRS hint, the delta to a reference lap (picker on the dash, your best by default) with predicted lap, live sectors coloured purple/green/yellow with the running sector's own delta, the next corner with the reference braking point, a track map painted green/red where this lap gains or loses time with a ghost of the reference, a corner-by-corner strip, tyres (wear, temps, pressure, brakes), fuel, ERS, damage, and the cars three places either side. A dash screen. |
| | Pace | Same as Analysis → Pace, for the race in progress. |
| | Tower | The whole field: gap to the leader, interval, last and best lap, tyre and age, pit state. |
| | Strategy | **Race pace target** for consistency: a rolling average of your last N clean laps (default 5), the average of the current stint, or a time you set. Lap 1, in/out laps, invalid and safety-car laps never count, and laps more than 2% (adjustable) off the median are ignored as mistakes. Shows the target, spread, last lap vs target, % of laps within ±0.3 s, and a bar per lap against the target as it was before that lap. Pick **Target pace** in any reference dropdown (default on the Race dash) to run the live delta against it; the voice engineer uses it for lap calls in races. Also fuel, tyre wear and burn per lap, pit loss and the per-lap table. |
| | Map | Track map. |
| Analysis | Sessions | The session browser, see below. |
| | Compare | Pick drivers A and B (the same driver twice compares two of your own laps). Lap and sector times, lap-time trend, overlaid traces, a track map coloured by who was faster in each mini-sector, and playback (Space = play/pause, ←/→ = seek, click a chart to jump). |
| | Pace | Turn by turn and sector by sector for one driver over a session (live or stored): the lap cut into corners and straights, a laps × segments heatmap of time lost against the best pass, the **ideal lap** from the best of every segment, sector best/average/spread, the biggest opportunities with the reason, and one corner in detail (speed, throttle and brake of every lap). Also under Practice, Time Trial and Race. |
| Tracks | Tracks | Read-only view of the track database: what is seed data and what was recorded, with the outline. |
| Voice | Engineer | The spoken race engineer: switch speech on for this device, pick a voice, volume and what gets called out, and see the log of calls. See below. A dash screen. |

Screens and modes are listed in `web/src/routes.ts` (pure data); `web/src/screens.tsx` maps them to components. To add a screen: write the component, add it to both.

### Voice engineer (Voice → Engineer)

Short spoken calls: lap times against your best ("Lap 12, 1 23.4, plus .31", "Personal best!"), purple and personal-best sectors, flags, safety car, penalties, and corner coaching ("Turn 4, lost .18, braked 8 metres earlier") against the reference lap. Every group can be switched off. Flags cut in over anything else.

**In races** the engineer talks about the race, not every corner: lap time against the target pace, position and gaps with their trend at the line and again at half distance ("P5, gap ahead 1.4, closing .2, behind 2.1"), position changes, DRS range, rivals ahead or behind pitting, laps to go, tyre wear every 10% from 30% with the laps left to 70%, fuel every 5 laps (every lap when short), battery low and damage to any part. Corner coaching becomes one call per lap with the corner where most time went (or every corner losing 0.15 s or more, or off: Voice screen). Only purple sectors are called.

**Speech is per device and off by default.** Every browser works out the calls and shows them in the log, but only a device where you switch speech on actually talks. So you can watch the dashboards on a laptop without speakers and hear the engineer on the game PC:

1. Run the app as usual (on the laptop or anywhere on the LAN).
2. On the game PC, open `http://<server-ip>:5025/#/voice/engineer` (or `:3025` with `npm start`) and click **Silent on this device** to turn it on. Use the **🔊 Voice** button in the top bar on any screen to toggle it quickly.
3. Keep that page in its own small or minimised browser window rather than a background tab, so the browser doesn't put it to sleep while the game is in front. The sound goes to the PC's default output, so your headset.

Browsers only allow speech after you have clicked the page once; after a reload a yellow "Tap to start the voice engineer" button appears until you do.

### Session browser (Analysis → Sessions)

- **Left:** search (name, notes, tags, track), filters for track, session type and date range, and the sessions grouped by date with the one being recorded on top. Tick rows to delete several at once.
- **Right:** rename the session, add tags and notes (saved when you leave a field), see its facts, and review its laps (sectors, tyre and age, fuel at the line, tyre wear, position, pit). Every lap can be deleted (a cut or an off: its trace goes too and the best lap is recomputed) or opened in Compare. "All cars" shows every driver's laps. Actions: Compare, Laps CSV, **Export JSON**, End, Delete. Deleting asks for a second click.
- **Import** (top left) adds a session from an Export JSON file, so sessions can be backed up or moved to another machine.

### Corner analysis (Compare → Corners / Consistency)

Corners are detected automatically on the faster of the two loaded laps (speed dips of at least 10 km/h, plus flat-out bends found from track curvature), and both laps are measured against the same zones:

- **Brake m**: how far before the apex braking starts (brake ≥ 10%).
- **Min km/h**: minimum speed in the corner.
- **Pickup m**: metres from the minimum-speed point to full throttle (≥ 90% held for 15 m).
- **Exit km/h** and **Time s**: speed at the end of the zone and time spent in it. **Δ B–A** is time lost (red) or gained (green) per corner. The footer splits the lap delta into corners vs. the rest of the lap.

**Consistency** runs the same metrics over all stored laps of driver A or B and shows the lap-to-lap spread (σ) of braking point, minimum speed and pickup, plus the average time lost against the driver's own best pass through each corner. Braking points that vary by more than 10 m are shown in amber. Detection and metrics live in `shared/corners.ts`; thresholds are constants at the top of that file.

## Sessions and the database

Everything is stored in one SQLite file, `data/telemetry.db` (override with `DB_PATH`). It is created on first start. Sessions recorded by older versions under `data/sessions/*.json` are not imported; they are left on disk, unused.

A session is recorded from the game's first Session packet until it is closed. It closes when:

- the game sends **Session Ended**. The server waits 3 s first, so the final lap times from the last SessionHistory packets still make it in;
- the game starts a **different session** (new session UID), e.g. you quit to the menu without a clean end;
- you press **End session** in the top bar or in the session browser.

A closed session keeps all its laps and traces but records nothing more, even if the game keeps sending packets for it. A session that ends with no laps is discarded. A session left open by a crash or a killed server shows as ended, with its last update as the end time; if the server restarts mid-session it simply resumes.

The server stores lap times for every car (from the game's session history packet) and a full trace for every completed lap that has at least 80% of its samples. A lap that was already in progress when the server started or restarted won't have enough samples, so it gets no trace. It also stores, as each lap ends, the tyre compound and age, the car's position and whether it pitted; for your car also the fuel in the tank and the mean tyre wear. These are the history the strategy work builds on.

Each trace stores, per 5 m bin: speed, throttle, brake, gear, rpm, steer, lap time, x/z position, lateral and longitudinal g, DRS, ERS store % and the lap-invalid flag.

Tables (`server/db.ts`, migrations tracked by `PRAGMA user_version`): `tracks`, `track_corners`, `sessions`, `cars`, `laps`, `traces`. Child tables cascade when a session is deleted. All SQL is in `server/repo.ts`.

### Track database

`shared/trackSeed.ts` has a starting row for each of the 27 circuits the game reports: country, length, turns, full-distance race laps, DRS zones and an approximate pit-lane loss. **These are approximate**, written from public knowledge. They are inserted at startup and refreshed from the file, except for fields that were recorded. Driving fills in the real values, and recorded values are never overwritten by the seed:

- **Length:** the one the game reports.
- **Outline:** from the first stored lap of yours with positions for the whole track. The browser uses it for the map (falling back to its own localStorage copy while it loads).
- **Sector 2 and 3 start:** the lap distance where your sector changes, the first time it is seen.

`track_corners` is empty for now. `cornersFor(trackId, refTrace)` in `shared/corners.ts` returns stored corners when a track has them and otherwise detects them on the reference lap, which is what Coach, Compare and `corners.csv` use.

### API

Changing requests (POST, PATCH, DELETE) must come from this server's own pages: a request with a foreign `Origin` header gets 403.

| Endpoint | Returns |
|---|---|
| `GET /api/sessions[?track=&type=&q=&from=&to=]` | session list, newest first (with `live`, `endedAt`, name, notes, tags). `from`/`to` are ms since epoch, `q` searches name, notes, tags and track name |
| `GET /api/sessions/:uid` | lap times of every car |
| `PATCH /api/sessions/:uid` | `{name?, notes?, tags?}` |
| `DELETE /api/sessions/:uid` | delete a session and its traces. Deleting the live one stops recording it |
| `POST /api/sessions/delete` | `{uids: []}`, delete several: `{deleted, failed}` |
| `POST /api/sessions/:uid/close` | end the session being recorded (409 if it already ended) |
| `DELETE /api/sessions/:uid/laps/:car/:lap` | delete one lap and its trace, recompute the best lap |
| `GET /api/sessions/:uid/export.json` | the whole session with all traces |
| `POST /api/sessions/import[?replace=1]` | add a session from an export file (409 if the uid is stored already, unless `replace`) |
| `GET /api/sessions/:uid/trace/:car/:lap` | lap trace JSON (`?download=1` to save as a file) |
| `GET /api/sessions/:uid/trace/:car/:lap.csv` | lap trace, one row per distance bin |
| `GET /api/sessions/:uid/laps.csv` | lap and sector times of every car |
| `GET /api/sessions/:uid/corners.csv[?ref=car-lap]` | per-corner metrics for every stored lap; corners are the track's stored ones, else detected on `ref` (default: the session's fastest valid lap) |
| `GET /api/tracks` | the 27+ tracks with what is recorded |
| `GET /api/tracks/:id` | one track with its outline and stored corners |

The same downloads are in the **Export** menu on the Compare screen.

## Latency

The server pushes a snapshot as soon as each CarTelemetry packet arrives, capped at `BROADCAST_HZ`. The browser connects straight to the server, not through the Vite proxy, and renders at most once per animation frame using the newest snapshot. If rendering falls behind, frames are dropped instead of queueing. The top bar shows the server-to-screen delay in ms. It's only accurate when the browser runs on the same machine as the server.

## Layout

- `server/parser.ts`: binary decoders, one function per packet id. Add new fields here.
- `server/state.ts`: merges packets into one state and builds the `Snapshot` sent to clients.
- `shared/types.ts`: the wire types shared by server and web. Change a type and both sides fail to typecheck until they match.
- `shared/constants.ts`: track, team, tyre and session lookup tables.
- `server/history.ts`: the session being recorded (in memory, written to the database about once a second) and the edit side of the API. `server/db.ts`: SQLite and migrations. `server/repo.ts`: all queries. `shared/trackSeed.ts`: the seed track data.
- `web/src/laps.ts`: live current-lap trace and reference lap, binned every 5 m of lap distance, plus the live delta and the track outline (from the track database, with a localStorage copy as fallback).
- `web/src/trace.ts`, `web/src/playback.ts`: time and distance lookups on stored traces, and the playback clock.
- `web/src/routes.ts`, `screens.tsx`, `store.ts`: modes, screens and routing. `web/src/views/`: one file per screen. `web/src/ui/`: bits shared by the Tailwind screens. `web/src/components/Plot.tsx` is the shared uPlot wrapper.
- `web/src/components/*`: one file per dashboard panel.
- `shared/corners.ts`: corner detection and per-corner metrics (used by the Compare view and `corners.csv`). `server/export.ts`: CSV exports.
- Styling: `styles.css` holds the existing panels. New UI uses Tailwind v4 (`web/src/tw.css`, without preflight so it doesn't restyle the old CSS). Theme colours map to the CSS variables: `bg-panel`, `text-muted`, `text-pos`, `border-border`, and so on.

Adding a metric: decode it in `parser.ts`, add it to the type in `shared/types.ts`, then read it in a component with `useStore(s => s.snap?.player...)`.

Notes: wheel arrays are ordered `[RL, RR, FL, FR]`. If a track map draws mirrored, flip `FLIP_X` or `FLIP_Z` in `TrackMap.tsx`.
