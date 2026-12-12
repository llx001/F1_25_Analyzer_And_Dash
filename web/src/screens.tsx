// Which component draws each screen. The ids come from routes.ts: '<mode>/<screen>'.
import type { ComponentType } from 'react';
import { Live } from './views/Live';
import { Race } from './views/Race';
import { Trial } from './views/Trial';
import { Delta } from './views/Delta';
import { Tower } from './views/Tower';
import { Strategy } from './views/Strategy';
import { Sessions } from './views/Sessions';
import { Compare } from './views/Compare';
import { Tracks } from './views/Tracks';
import { Pace } from './views/Pace';
import { VoiceScreen } from './views/VoiceScreen';
import { Traces } from './components/Traces';
import { TrackMap } from './components/TrackMap';
import type { Route } from './routes';

const TracesScreen = () => <main className="flex min-h-0 flex-col p-2"><Traces /></main>;
const MapScreen = () => <main className="flex min-h-0 flex-col p-2"><TrackMap full /></main>;

const SCREENS: Record<string, ComponentType> = {
  'practice/overview': Live,
  'practice/traces': TracesScreen,
  'practice/pace': Pace,
  'practice/map': MapScreen,
  'trial/coach': Trial,
  'trial/delta': Delta,
  'trial/pace': Pace,
  'race/dash': Race,
  'race/tower': Tower,
  'race/pace': Pace,
  'race/strategy': Strategy,
  'race/map': MapScreen,
  'analysis/sessions': Sessions,
  'analysis/compare': Compare,
  'analysis/pace': Pace,
  'tracks/browser': Tracks,
  'voice/engineer': VoiceScreen,
};

export const screenComponent = (r: Route) => SCREENS[`${r.mode}/${r.screen}`] ?? null;
