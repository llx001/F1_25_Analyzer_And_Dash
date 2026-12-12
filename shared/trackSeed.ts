// Starting data for every circuit the game can report (ids from TRACKS in constants.ts).
//
// APPROXIMATE, written from public knowledge of the real circuits and the 2025 calendar. The game's
// own numbers differ a little (track length, race laps depend on the race-length setting, DRS zones
// change between seasons, pit loss varies with safety cars and tyre choice). The server replaces the
// length with the one the game reports, and records outline and sector starts while you drive.
// Anything recorded is never overwritten by this table.
export interface TrackSeed {
  id: number;
  name: string;
  country: string; // ISO 3166 alpha-2
  lengthM: number;
  turns: number;
  /** Laps of a full-distance (100%) race, about 305 km (Monaco 260 km). */
  raceLaps: number;
  drsZones: number;
  /** Time lost driving through the pit lane vs. staying on track, seconds (a normal stop, no safety car). */
  pitLossS: number;
}

export const TRACK_SEED: TrackSeed[] = [
  { id: 0, name: 'Melbourne', country: 'AU', lengthM: 5278, turns: 14, raceLaps: 58, drsZones: 4, pitLossS: 21 },
  { id: 2, name: 'Shanghai', country: 'CN', lengthM: 5451, turns: 16, raceLaps: 56, drsZones: 2, pitLossS: 22 },
  { id: 3, name: 'Sakhir', country: 'BH', lengthM: 5412, turns: 15, raceLaps: 57, drsZones: 3, pitLossS: 23 },
  { id: 4, name: 'Catalunya', country: 'ES', lengthM: 4657, turns: 14, raceLaps: 66, drsZones: 2, pitLossS: 22 },
  { id: 5, name: 'Monaco', country: 'MC', lengthM: 3337, turns: 19, raceLaps: 78, drsZones: 1, pitLossS: 19 },
  { id: 6, name: 'Montreal', country: 'CA', lengthM: 4361, turns: 14, raceLaps: 70, drsZones: 2, pitLossS: 19 },
  { id: 7, name: 'Silverstone', country: 'GB', lengthM: 5891, turns: 18, raceLaps: 52, drsZones: 2, pitLossS: 20 },
  { id: 9, name: 'Hungaroring', country: 'HU', lengthM: 4381, turns: 14, raceLaps: 70, drsZones: 2, pitLossS: 20 },
  { id: 10, name: 'Spa', country: 'BE', lengthM: 7004, turns: 19, raceLaps: 44, drsZones: 2, pitLossS: 18 },
  { id: 11, name: 'Monza', country: 'IT', lengthM: 5793, turns: 11, raceLaps: 53, drsZones: 2, pitLossS: 24 },
  { id: 12, name: 'Singapore', country: 'SG', lengthM: 4940, turns: 19, raceLaps: 62, drsZones: 3, pitLossS: 26 },
  { id: 13, name: 'Suzuka', country: 'JP', lengthM: 5807, turns: 18, raceLaps: 53, drsZones: 1, pitLossS: 22 },
  { id: 14, name: 'Abu Dhabi', country: 'AE', lengthM: 5281, turns: 16, raceLaps: 58, drsZones: 2, pitLossS: 21 },
  { id: 15, name: 'Austin', country: 'US', lengthM: 5513, turns: 20, raceLaps: 56, drsZones: 2, pitLossS: 20 },
  { id: 16, name: 'Interlagos', country: 'BR', lengthM: 4309, turns: 15, raceLaps: 71, drsZones: 2, pitLossS: 20 },
  { id: 17, name: 'Red Bull Ring', country: 'AT', lengthM: 4318, turns: 10, raceLaps: 71, drsZones: 3, pitLossS: 19 },
  { id: 19, name: 'Mexico City', country: 'MX', lengthM: 4304, turns: 17, raceLaps: 71, drsZones: 3, pitLossS: 21 },
  { id: 20, name: 'Baku', country: 'AZ', lengthM: 6003, turns: 20, raceLaps: 51, drsZones: 2, pitLossS: 20 },
  { id: 26, name: 'Zandvoort', country: 'NL', lengthM: 4259, turns: 14, raceLaps: 72, drsZones: 2, pitLossS: 18 },
  { id: 27, name: 'Imola', country: 'IT', lengthM: 4909, turns: 19, raceLaps: 63, drsZones: 1, pitLossS: 27 },
  { id: 29, name: 'Jeddah', country: 'SA', lengthM: 6174, turns: 27, raceLaps: 50, drsZones: 3, pitLossS: 19 },
  { id: 30, name: 'Miami', country: 'US', lengthM: 5412, turns: 19, raceLaps: 57, drsZones: 3, pitLossS: 20 },
  { id: 31, name: 'Las Vegas', country: 'US', lengthM: 6201, turns: 17, raceLaps: 50, drsZones: 2, pitLossS: 20 },
  { id: 32, name: 'Losail', country: 'QA', lengthM: 5419, turns: 16, raceLaps: 57, drsZones: 1, pitLossS: 21 },
  // Reverse layouts: same circuits driven the other way. Turn count and zones are guesses until recorded.
  { id: 39, name: 'Silverstone (Rev)', country: 'GB', lengthM: 5891, turns: 18, raceLaps: 52, drsZones: 2, pitLossS: 20 },
  { id: 40, name: 'Red Bull Ring (Rev)', country: 'AT', lengthM: 4318, turns: 10, raceLaps: 71, drsZones: 3, pitLossS: 19 },
  { id: 41, name: 'Zandvoort (Rev)', country: 'NL', lengthM: 4259, turns: 14, raceLaps: 72, drsZones: 2, pitLossS: 18 },
];
