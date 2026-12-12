// The app's map: modes, and the screens inside each mode. Pure data and URL helpers (no components, so
// the store can import it); screens.tsx maps screen ids to components.
//
// URLs are #/<mode>/<screen>. #/ is the home menu. Every device keeps its own current screen.

export type ModeId = 'practice' | 'trial' | 'race' | 'analysis' | 'tracks' | 'voice';

export interface ScreenDef {
  id: string;
  label: string;
  desc: string;
  /** A dash for a second screen or tablet: kiosk mode hides the top bar here. */
  dash?: boolean;
}

export interface ModeDef {
  id: ModeId;
  label: string;
  blurb: string;
  screens: ScreenDef[];
  /** Game session types this mode is made for (SESSION_TYPES ids). Used for the "open Race?" hint. */
  sessionTypes?: number[];
}

export const MODES: ModeDef[] = [
  {
    id: 'practice', label: 'Practice', blurb: 'Learn the car and the track', sessionTypes: [0, 1, 2, 3, 4],
    screens: [
      { id: 'overview', label: 'Overview', desc: 'Cluster, tyres, timing, traces, map and standings' },
      { id: 'traces', label: 'Traces', desc: 'Your lap against a reference, full screen' },
      { id: 'pace', label: 'Pace', desc: 'Turn by turn and sector by sector: where each lap loses time, and why' },
      { id: 'map', label: 'Map', desc: 'Track map with every car' },
    ],
  },
  {
    id: 'trial', label: 'Time Trial', blurb: 'Hotlaps and qualifying', sessionTypes: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 18],
    screens: [
      { id: 'coach', label: 'Coach', desc: 'Delta, sectors, corners and where the last lap was lost' },
      { id: 'delta', label: 'Delta', desc: 'Just the delta, huge: for a screen next to the wheel', dash: true },
      { id: 'pace', label: 'Pace', desc: 'Turn by turn and sector by sector: where each lap loses time, and why' },
    ],
  },
  {
    id: 'race', label: 'Race', blurb: 'Position, gaps and strategy', sessionTypes: [15, 16, 17],
    screens: [
      { id: 'dash', label: 'Dash', desc: 'Position, gaps, tyres, fuel and ERS at a glance', dash: true },
      { id: 'tower', label: 'Tower', desc: 'Full standings with gaps, tyres and pit stops' },
      { id: 'pace', label: 'Pace', desc: 'Turn by turn and sector by sector: where each lap loses time, and why' },
      { id: 'strategy', label: 'Strategy', desc: 'Fuel, tyre wear and pit window' },
      { id: 'map', label: 'Map', desc: 'Track map with every car' },
    ],
  },
  {
    id: 'analysis', label: 'Analysis', blurb: 'Review stored sessions',
    screens: [
      { id: 'sessions', label: 'Sessions', desc: 'Browse, rename, export and delete sessions and laps' },
      { id: 'compare', label: 'Compare', desc: 'Two drivers or laps side by side' },
      { id: 'pace', label: 'Pace', desc: 'Turn by turn and sector by sector: where each lap loses time, and why' },
    ],
  },
  {
    id: 'tracks', label: 'Tracks', blurb: 'The track database',
    screens: [{ id: 'browser', label: 'Tracks', desc: 'What is known about each circuit, and what was recorded' }],
  },
  {
    id: 'voice', label: 'Voice', blurb: 'Spoken race engineer, for the machine with the headset',
    screens: [{ id: 'engineer', label: 'Engineer', desc: 'Turn speech on for this device, pick what gets called out, see the log', dash: true }],
  },
];

/** `mode` is null on the home menu. */
export interface Route { mode: ModeId | null; screen: string }
export const HOME: Route = { mode: null, screen: '' };

export const modeOf = (id: ModeId | null) => MODES.find((m) => m.id === id);
export const screenOf = (r: Route) => modeOf(r.mode)?.screens.find((s) => s.id === r.screen);

/** The mode a game session type belongs to, for the live modes only. */
export const modeForSession = (sessionType: number): ModeId | null =>
  MODES.find((m) => m.sessionTypes?.includes(sessionType))?.id ?? null;

export const hashOf = (r: Route) => (r.mode ? `#/${r.mode}/${r.screen}` : '#/');

// Before modes, the tabs were #race #trial #compare #sessions (and no hash for Live).
const LEGACY: Record<string, Route> = {
  race: { mode: 'race', screen: 'dash' },
  trial: { mode: 'trial', screen: 'coach' },
  compare: { mode: 'analysis', screen: 'compare' },
  sessions: { mode: 'analysis', screen: 'sessions' },
  live: { mode: 'practice', screen: 'overview' },
};

/**
 * Hash -> route. '' (no hash) is null: the caller decides (this device's last screen, or home).
 * An unknown hash goes home. A known mode with an unknown screen opens the mode's first screen.
 */
export function parseHash(hash: string): Route | null {
  const h = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (!hash || hash === '#') return null;
  if (!h) return HOME;
  if (LEGACY[h]) return LEGACY[h];
  const [m, s] = h.split('/');
  const mode = modeOf(m as ModeId);
  if (!mode) return HOME;
  return { mode: mode.id, screen: mode.screens.find((x) => x.id === s)?.id ?? mode.screens[0].id };
}
