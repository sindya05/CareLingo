/**
 * Deterministic turn-by-turn navigation for the CareLingo demo floor plan.
 *
 * Generates walking directions from actual route GEOMETRY (room coordinates +
 * corridor adjacency), never from an LLM. Turns are computed relative to the
 * previous walking direction, so left/right stay correct in reverse navigation.
 * When the patient's starting orientation is unknown, instructions are phrased
 * relative to landmarks ("walk towards the registration counter") instead of
 * absolute compass directions.
 *
 * All text returned here is translation-KEY data (turn kinds, landmark names);
 * the UI renders localized sentences from templates so the logic stays
 * language-independent.
 */

/** Demo floor plan (Level 1) — 600x360 canvas, coordinates in pixels. */
const ROOMS = [
  { id: 'entrance', name: 'Main Entrance', x: 30, y: 150, w: 90, h: 60 },
  { id: 'counter', name: 'Registration Counter', x: 150, y: 40, w: 120, h: 55 },
  { id: 'consultA', name: 'Consultation Room A', x: 300, y: 30, w: 130, h: 60 },
  { id: 'consultB', name: 'Consultation Room B', x: 300, y: 110, w: 130, h: 60 },
  { id: 'pharmacy', name: 'Pharmacy', x: 460, y: 40, w: 110, h: 60 },
  { id: 'waiting', name: 'Waiting Area', x: 150, y: 150, w: 120, h: 60 },
  { id: 'toilets', name: 'Toilets', x: 150, y: 250, w: 120, h: 55 },
  { id: 'lifts', name: 'Lifts', x: 460, y: 250, w: 110, h: 55 },
];

/** Corridor adjacency (bidirectional walking connections). */
const CONNECTIONS = {
  entrance: ['waiting'],
  waiting: ['entrance', 'counter', 'toilets', 'consultB'],
  counter: ['waiting', 'consultA'],
  consultA: ['counter', 'consultB', 'pharmacy'],
  consultB: ['waiting', 'consultA', 'pharmacy', 'lifts'],
  pharmacy: ['consultA', 'consultB', 'lifts'],
  toilets: ['waiting', 'lifts'],
  lifts: ['consultB', 'pharmacy', 'toilets'],
};

const roomById = (id) => ROOMS.find((r) => r.id === id);

/** Centre point of a room. */
function centre(room) {
  return { x: room.x + room.w / 2, y: room.y + room.h / 2 };
}

/** BFS shortest path between two rooms (uniform edge cost). */
export function findRoute(startId, destId) {
  if (!roomById(startId) || !roomById(destId)) return null;
  if (startId === destId) return [startId];
  const visited = new Set([startId]);
  const queue = [[startId]];
  while (queue.length) {
    const path = queue.shift();
    const last = path[path.length - 1];
    for (const next of CONNECTIONS[last] || []) {
      if (visited.has(next)) continue;
      const nextPath = [...path, next];
      if (next === destId) return nextPath;
      visited.add(next);
      queue.push(nextPath);
    }
  }
  return null; // unreachable
}

/** Cardinal heading from room A to room B (screen coords; y grows downward). */
function headingBetween(aId, bId) {
  const a = centre(roomById(aId));
  const b = centre(roomById(bId));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'east' : 'west';
  return dy > 0 ? 'south' : 'north';
}

/** Quarter-turn direction from heading `from` to heading `to`, or 'straight'/'uturn'. */
function turnBetween(from, to) {
  if (from === to) return 'straight';
  const order = ['north', 'east', 'south', 'west'];
  const diff = (order.indexOf(to) - order.indexOf(from) + 4) % 4;
  if (diff === 0) return 'straight';
  if (diff === 2) return 'uturn';
  return diff === 1 ? 'right' : 'left';
}

/**
 * Build turn-by-turn steps from a route.
 * orientation: optional starting heading ('north'|'south'|'east'|'west').
 * If null, the FIRST instruction is orientation-neutral ("walk towards <landmark>")
 * and turns from step 2 onward are relative to the actual walked path.
 * Returns [{ kind, fromId, toId, turn|null, heading }] where kind is one of:
 *   'start' | 'arrive' | 'turn' | 'pass' | 'straight'
 */
export function buildSteps(route, orientation = null) {
  if (!route || route.length === 0) return [];
  const steps = [];
  const start = route[0];
  const dest = route[route.length - 1];

  if (route.length === 1) {
    return [{ kind: 'arrive', fromId: start, toId: start, turn: null, heading: null }];
  }

  // First move: heading is either given by the patient's orientation or, when
  // unknown, expressed relative to the first landmark ("walk towards X").
  let prevHeading = orientation;
  let first = route[1];
  const absoluteFirst = headingBetween(start, first);
  steps.push({
    kind: 'start',
    fromId: start,
    toId: first,
    turn: null,
    heading: absoluteFirst,
    orientationKnown: Boolean(orientation),
  });
  prevHeading = absoluteFirst;

  // Intermediate moves: compute the turn relative to the previous walked heading.
  for (let i = 1; i < route.length - 1; i++) {
    const from = route[i];
    const to = route[i + 1];
    const heading = headingBetween(from, to);
    const turn = turnBetween(prevHeading, heading);
    const prevRoom = route[i - 1];
    // When the patient just turned AT this room, the room is the landmark where
    // the turn happens; otherwise they pass by it while continuing straight.
    steps.push({
      kind: turn === 'straight' ? 'pass' : 'turn',
      fromId: from,
      toId: to,
      turn: turn === 'straight' ? null : turn,
      heading,
      viaId: from,
      uturn: turn === 'uturn',
    });
    prevHeading = heading;
  }

  steps.push({ kind: 'arrive', fromId: dest, toId: dest, turn: null, heading: null });
  return steps;
}

/**
 * Human-readable route preview summary (step count + first landmark) used by the
 * dashboard and voice. Returns key-data, not localized text.
 */
export function routeSummary(route) {
  const steps = buildSteps(route);
  const turnCount = steps.filter((s) => s.turn).length;
  return {
    totalSteps: steps.length,
    turns: turnCount,
    landmarks: route.slice(1, -1),
    reachable: Boolean(route),
  };
}

/** Validity helpers used by recovery flow. */
export function isValidRoom(id) { return Boolean(roomById(id)); }
export function reachable(fromId, destId) { return Boolean(findRoute(fromId, destId)); }
export { ROOMS, CONNECTIONS, roomById };
