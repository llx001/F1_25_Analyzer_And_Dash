// Lookup tables from the F1 25 UDP specification (subset).

export const TRACKS: Record<number, string> = {
  0: 'Melbourne', 2: 'Shanghai', 3: 'Sakhir', 4: 'Catalunya', 5: 'Monaco', 6: 'Montreal',
  7: 'Silverstone', 9: 'Hungaroring', 10: 'Spa', 11: 'Monza', 12: 'Singapore', 13: 'Suzuka',
  14: 'Abu Dhabi', 15: 'Austin', 16: 'Interlagos', 17: 'Red Bull Ring', 19: 'Mexico City',
  20: 'Baku', 26: 'Zandvoort', 27: 'Imola', 29: 'Jeddah', 30: 'Miami', 31: 'Las Vegas',
  32: 'Losail', 39: 'Silverstone (Rev)', 40: 'Red Bull Ring (Rev)', 41: 'Zandvoort (Rev)',
};

export const SESSION_TYPES: Record<number, string> = {
  0: 'Unknown', 1: 'Practice 1', 2: 'Practice 2', 3: 'Practice 3', 4: 'Short Practice',
  5: 'Q1', 6: 'Q2', 7: 'Q3', 8: 'Short Quali', 9: 'One-Shot Quali',
  10: 'Sprint Shootout 1', 11: 'Sprint Shootout 2', 12: 'Sprint Shootout 3',
  13: 'Short Sprint Shootout', 14: 'One-Shot Sprint Shootout',
  15: 'Race', 16: 'Race 2', 17: 'Race 3', 18: 'Time Trial',
};

export const WEATHER: Record<number, string> = {
  0: 'Clear', 1: 'Light cloud', 2: 'Overcast', 3: 'Light rain', 4: 'Heavy rain', 5: 'Storm',
};

export const TEAMS: Record<number, { name: string; color: string }> = {
  0: { name: 'Mercedes', color: '#27F4D2' },
  1: { name: 'Ferrari', color: '#E8002D' },
  2: { name: 'Red Bull', color: '#3671C6' },
  3: { name: 'Williams', color: '#64C4FF' },
  4: { name: 'Aston Martin', color: '#229971' },
  5: { name: 'Alpine', color: '#FF87BC' },
  6: { name: 'RB', color: '#6692FF' },
  7: { name: 'Haas', color: '#B6BABD' },
  8: { name: 'McLaren', color: '#FF8000' },
  9: { name: 'Sauber', color: '#52E252' },
};
export const teamColor = (id: number) => TEAMS[id]?.color ?? '#8a8f98';

// Visual tyre compound -> label + color
export const TYRES: Record<number, { label: string; color: string }> = {
  16: { label: 'S', color: '#ff3b3b' },
  17: { label: 'M', color: '#ffd400' },
  18: { label: 'H', color: '#f2f2f2' },
  7: { label: 'I', color: '#39c449' },
  8: { label: 'W', color: '#2f80ed' },
};

export const ERS_MODES = ['None', 'Medium', 'Hotlap', 'Overtake'];
export const FUEL_MIX = ['Lean', 'Standard', 'Rich', 'Max'];
export const ERS_MAX_J = 4_000_000;

export const SAFETY_CAR = ['', 'Safety Car', 'VSC', 'Formation Lap'];

/** Lap traces are binned by lap distance; server and client must agree. */
export const BIN_M = 5;
export const binCount = (trackLength: number) => Math.ceil(trackLength / BIN_M) + 1;
