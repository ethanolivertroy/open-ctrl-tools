import { type Box, type Point, right, bottom, simplifyPolyline } from "./geometry.js";

export type Direction = 0 | 1 | 2 | 3;
/** Unit vectors for right, down, left, up. */
const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

export function directionOf(vector: Point): Direction {
  if (Math.abs(vector.x) >= Math.abs(vector.y)) return vector.x >= 0 ? 0 : 2;
  return vector.y >= 0 ? 1 : 3;
}

export function vectorOf(direction: Direction): Point {
  return { x: DX[direction], y: DY[direction] };
}

export interface Segment {
  a: Point;
  b: Point;
}

export interface RouteRequest {
  start: Point;
  /** Outward direction at the start port. */
  startDir: Direction;
  end: Point;
  /** Outward direction at the end port; the route arrives travelling the opposite way. */
  endDir: Direction;
  obstacles: readonly Box[];
  /** Segments of edges routed earlier, used to discourage overlaps and crossings. */
  used: readonly Segment[];
  /** Length of the straight run out of each port; defaults to `RouteOptions.stub`. */
  stub?: number;
  /**
   * Keeps the route inside this box. Callers that pass only the obstacles near
   * the endpoints set it so the route cannot wander past obstacles left out.
   */
  bounds?: Box;
  /** Search states to expand before giving up; defaults to 400,000. */
  maxExpansions?: number;
}

export interface RouteOptions {
  margin: number;
  stub: number;
  bendPenalty: number;
  overlapPenalty: number;
  crossingPenalty: number;
}

export const DEFAULT_ROUTE_OPTIONS: RouteOptions = {
  margin: 10,
  stub: 16,
  bendPenalty: 28,
  overlapPenalty: 3,
  crossingPenalty: 14,
};

function uniqueSorted(values: number[]): number[] {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (out.length === 0 || value - out[out.length - 1]! > 0.5) out.push(value);
  }
  return out;
}

/** Index of the first element >= value. */
function lowerBound(values: readonly number[], value: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function nearestIndex(values: readonly number[], value: number): number {
  const i = lowerBound(values, value);
  if (i >= values.length) return values.length - 1;
  if (i > 0 && value - values[i - 1]! <= values[i]! - value) return i - 1;
  return i;
}

/** Moves the grid line nearest to `value` onto it, so a port slightly off a merged line stays on it. */
function pinLine(values: number[], value: number): void {
  const i = nearestIndex(values, value);
  if (i >= 0 && Math.abs(values[i]! - value) <= 0.5) values[i] = value;
}

/** Grids above this many nodes fall back to an elbow connector instead of allocating them. */
const MAX_GRID_NODES = 6_000_000;
/** Above this many search states, keep search state in maps instead of grid-sized arrays. */
const DENSE_STATES = 6_000_000;
/** Searches that expand this many states without reaching the goal give up. */
const MAX_EXPANSIONS = 400_000;
/**
 * Above this many grid nodes the search weights its heuristic, trading a
 * slightly longer route for far fewer expansions.
 */
const GREEDY_GRID_NODES = 150_000;

class MinHeap {
  private keys: number[] = [];
  private values: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, value: number): void {
    const keys = this.keys;
    const values = this.values;
    let i = keys.length;
    keys.push(key);
    values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      keys[i] = keys[parent]!;
      values[i] = values[parent]!;
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }

  pop(): number {
    const keys = this.keys;
    const values = this.values;
    const top = values[0]!;
    const lastKey = keys.pop()!;
    const lastValue = values.pop()!;
    if (keys.length > 0) {
      let i = 0;
      const n = keys.length;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        let smallestKey = lastKey;
        if (l < n && keys[l]! < smallestKey) {
          smallest = l;
          smallestKey = keys[l]!;
        }
        if (r < n && keys[r]! < smallestKey) smallest = r;
        if (smallest === i) break;
        keys[i] = keys[smallest]!;
        values[i] = values[smallest]!;
        i = smallest;
      }
      keys[i] = lastKey;
      values[i] = lastValue;
    }
    return top;
  }
}

/** A simple orthogonal connector used when no obstacle-free route exists. */
export function elbowRoute(
  request: Pick<RouteRequest, "start" | "startDir" | "end" | "endDir">,
  stub: number,
): Point[] {
  const { start, end } = request;
  const s = { x: start.x + DX[request.startDir] * stub, y: start.y + DY[request.startDir] * stub };
  const e = { x: end.x + DX[request.endDir] * stub, y: end.y + DY[request.endDir] * stub };
  const startHorizontal = request.startDir % 2 === 0;
  const endHorizontal = request.endDir % 2 === 0;
  let middle: Point[];
  if (startHorizontal && endHorizontal) {
    const mx = (s.x + e.x) / 2;
    middle = [
      { x: mx, y: s.y },
      { x: mx, y: e.y },
    ];
  } else if (!startHorizontal && !endHorizontal) {
    const my = (s.y + e.y) / 2;
    middle = [
      { x: s.x, y: my },
      { x: e.x, y: my },
    ];
  } else if (startHorizontal) {
    middle = [{ x: e.x, y: s.y }];
  } else {
    middle = [{ x: s.x, y: e.y }];
  }
  return simplifyPolyline([start, s, ...middle, e, end]);
}

interface SearchState {
  cost(state: number): number;
  setCost(state: number, value: number): void;
  parent(state: number): number;
  setParent(state: number, value: number): void;
  isClosed(state: number): boolean;
  close(state: number): void;
}

function denseSearchState(states: number): SearchState {
  const g = new Float64Array(states).fill(Infinity);
  const parent = new Int32Array(states).fill(-1);
  const closed = new Uint8Array(states);
  return {
    cost: (state) => g[state]!,
    setCost: (state, value) => {
      g[state] = value;
    },
    parent: (state) => parent[state]!,
    setParent: (state, value) => {
      parent[state] = value;
    },
    isClosed: (state) => closed[state] === 1,
    close: (state) => {
      closed[state] = 1;
    },
  };
}

/** For very large grids, where a search touches a small share of the states. */
function sparseSearchState(): SearchState {
  const g = new Map<number, number>();
  const parent = new Map<number, number>();
  const closed = new Set<number>();
  return {
    cost: (state) => g.get(state) ?? Infinity,
    setCost: (state, value) => {
      g.set(state, value);
    },
    parent: (state) => parent.get(state) ?? -1,
    setParent: (state, value) => {
      parent.set(state, value);
    },
    isClosed: (state) => closed.has(state),
    close: (state) => {
      closed.add(state);
    },
  };
}

/**
 * Routes one connector on an orthogonal visibility grid with A*. Grid lines
 * come from the inflated obstacle edges, the port stubs, and the midlines of
 * the channels between them, so routes hug channel centers. The cost is path
 * length plus penalties for bends, for running along earlier connectors, and
 * for crossing them.
 */
export function routeOrthogonal(
  request: RouteRequest,
  options: RouteOptions = DEFAULT_ROUTE_OPTIONS,
): Point[] | null {
  const { start, end, startDir, endDir } = request;
  const stub = request.stub ?? options.stub;
  const s = { x: start.x + DX[startDir] * stub, y: start.y + DY[startDir] * stub };
  const e = { x: end.x + DX[endDir] * stub, y: end.y + DY[endDir] * stub };
  const arriveDir = ((endDir + 2) % 4) as Direction;

  const rects = request.obstacles.map((box) => ({
    x1: box.x - options.margin,
    y1: box.y - options.margin,
    x2: right(box) + options.margin,
    y2: bottom(box) + options.margin,
  }));

  let minX = Math.min(s.x, e.x);
  let maxX = Math.max(s.x, e.x);
  let minY = Math.min(s.y, e.y);
  let maxY = Math.max(s.y, e.y);
  for (const rect of rects) {
    minX = Math.min(minX, rect.x1);
    maxX = Math.max(maxX, rect.x2);
    minY = Math.min(minY, rect.y1);
    maxY = Math.max(maxY, rect.y2);
  }
  const pad = 48;
  let rawXs = [s.x, e.x, minX - pad, maxX + pad];
  let rawYs = [s.y, e.y, minY - pad, maxY + pad];
  for (const rect of rects) {
    rawXs.push(rect.x1, rect.x2);
    rawYs.push(rect.y1, rect.y2);
  }
  const bounds = request.bounds;
  if (bounds) {
    const inX = (x: number): boolean => x >= bounds.x && x <= right(bounds);
    const inY = (y: number): boolean => y >= bounds.y && y <= bottom(bounds);
    if (!inX(s.x) || !inX(e.x) || !inY(s.y) || !inY(e.y)) return null;
    rawXs = [...rawXs.filter(inX), bounds.x, right(bounds)];
    rawYs = [...rawYs.filter(inY), bounds.y, bottom(bounds)];
  }
  const baseXs = uniqueSorted(rawXs);
  const baseYs = uniqueSorted(rawYs);
  const xs = uniqueSorted([...baseXs, ...baseXs.slice(1).map((x, i) => (x + baseXs[i]!) / 2)]);
  const ys = uniqueSorted([...baseYs, ...baseYs.slice(1).map((y, i) => (y + baseYs[i]!) / 2)]);
  pinLine(xs, e.x);
  pinLine(xs, s.x);
  pinLine(ys, e.y);
  pinLine(ys, s.y);
  const nx = xs.length;
  const ny = ys.length;
  if (nx * ny > MAX_GRID_NODES) return null;
  const node = (i: number, j: number): number => j * nx + i;

  // hBlocked[node(i,j)] blocks the segment (i,j)-(i+1,j); vBlocked blocks (i,j)-(i,j+1).
  const hBlocked = new Uint8Array(nx * ny);
  const vBlocked = new Uint8Array(nx * ny);
  for (const rect of rects) {
    const jStart = lowerBound(ys, rect.y1 + 1e-6);
    const jEnd = lowerBound(ys, rect.y2 - 1e-6);
    const iStart = lowerBound(xs, rect.x1 + 1e-6);
    const iEnd = lowerBound(xs, rect.x2 - 1e-6);
    // Horizontal segments on rows strictly inside the rect, overlapping its x range.
    for (let j = jStart; j < jEnd; j++) {
      for (let i = Math.max(0, iStart - 1); i < iEnd; i++) hBlocked[node(i, j)] = 1;
    }
    // Vertical segments on columns strictly inside the rect, overlapping its y range.
    for (let i = iStart; i < iEnd; i++) {
      for (let j = Math.max(0, jStart - 1); j < jEnd; j++) vBlocked[node(i, j)] = 1;
    }
  }

  const hPenalty = new Float32Array(nx * ny);
  const vPenalty = new Float32Array(nx * ny);
  const addPenalty = (cells: Float32Array, cell: number, amount: number): void => {
    cells[cell]! += amount;
  };
  for (const segment of request.used) {
    const horizontal = Math.abs(segment.a.y - segment.b.y) < 0.5;
    const x1 = Math.min(segment.a.x, segment.b.x);
    const x2 = Math.max(segment.a.x, segment.b.x);
    const y1 = Math.min(segment.a.y, segment.b.y);
    const y2 = Math.max(segment.a.y, segment.b.y);
    if (horizontal) {
      const j = lowerBound(ys, y1 - 0.5);
      const iStart = lowerBound(xs, x1 - 0.5);
      const iEnd = lowerBound(xs, x2 + 0.5);
      if (j < ny && Math.abs(ys[j]! - y1) < 1) {
        for (let i = iStart; i < iEnd - 1; i++) {
          addPenalty(hPenalty, node(i, j), options.overlapPenalty * (xs[i + 1]! - xs[i]!) + 6);
        }
      }
      const jCross = lowerBound(ys, y1);
      if (jCross > 0 && jCross < ny) {
        for (let i = lowerBound(xs, x1 + 0.5); i < nx && xs[i]! < x2 - 0.5; i++) {
          addPenalty(vPenalty, node(i, jCross - 1), options.crossingPenalty);
        }
      }
    } else {
      const i = lowerBound(xs, x1 - 0.5);
      const jStart = lowerBound(ys, y1 - 0.5);
      const jEnd = lowerBound(ys, y2 + 0.5);
      if (i < nx && Math.abs(xs[i]! - x1) < 1) {
        for (let j = jStart; j < jEnd - 1; j++) {
          addPenalty(vPenalty, node(i, j), options.overlapPenalty * (ys[j + 1]! - ys[j]!) + 6);
        }
      }
      const iCross = lowerBound(xs, x1);
      if (iCross > 0 && iCross < nx) {
        for (let j = lowerBound(ys, y1 + 0.5); j < ny && ys[j]! < y2 - 0.5; j++) {
          addPenalty(hPenalty, node(iCross - 1, j), options.crossingPenalty);
        }
      }
    }
  }

  const si = nearestIndex(xs, s.x);
  const sj = nearestIndex(ys, s.y);
  const ei = nearestIndex(xs, e.x);
  const ej = nearestIndex(ys, e.y);
  const startNode = node(si, sj);
  const goalNode = node(ei, ej);

  const states = nx * ny * 4;
  const search = states <= DENSE_STATES ? denseSearchState(states) : sparseSearchState();
  const heap = new MinHeap();
  const gx = xs[ei]!;
  const gy = ys[ej]!;
  // Off both of the goal's lines, a route needs at least one more bend.
  const heuristic = (n: number): number => {
    const dx = Math.abs(xs[n % nx]! - gx);
    const dy = Math.abs(ys[Math.floor(n / nx)]! - gy);
    return dx + dy + (dx > 0.25 && dy > 0.25 ? options.bendPenalty : 0);
  };

  const startState = startNode * 4 + startDir;
  search.setCost(startState, 0);
  const weight = nx * ny > GREEDY_GRID_NODES ? 1.6 : 1;
  heap.push(weight * heuristic(startNode), startState);
  let bestGoalState = -1;
  let bestGoalCost = Infinity;
  let expanded = 0;
  const maxExpansions = request.maxExpansions ?? MAX_EXPANSIONS;

  while (heap.size > 0) {
    const state = heap.pop();
    if (search.isClosed(state)) continue;
    search.close(state);
    if (++expanded > maxExpansions) break;
    const cost = search.cost(state);
    if (cost + heuristic(Math.floor(state / 4)) >= bestGoalCost) break;
    const n = Math.floor(state / 4);
    const dir = (state % 4) as Direction;
    if (n === goalNode) {
      const total = cost + (dir === arriveDir ? 0 : options.bendPenalty);
      if (total < bestGoalCost) {
        bestGoalCost = total;
        bestGoalState = state;
      }
      if (weight > 1) break;
      continue;
    }
    const i = n % nx;
    const j = Math.floor(n / nx);
    for (let d = 0 as Direction; d < 4; d = (d + 1) as Direction) {
      if ((d + 2) % 4 === dir) continue;
      let ni = i;
      let nj = j;
      let blocked: number;
      let penalty: number;
      if (d === 0) {
        if (i + 1 >= nx) continue;
        ni = i + 1;
        blocked = hBlocked[n]!;
        penalty = hPenalty[n]!;
      } else if (d === 2) {
        if (i === 0) continue;
        ni = i - 1;
        blocked = hBlocked[node(ni, j)]!;
        penalty = hPenalty[node(ni, j)]!;
      } else if (d === 1) {
        if (j + 1 >= ny) continue;
        nj = j + 1;
        blocked = vBlocked[n]!;
        penalty = vPenalty[n]!;
      } else {
        if (j === 0) continue;
        nj = j - 1;
        blocked = vBlocked[node(i, nj)]!;
        penalty = vPenalty[node(i, nj)]!;
      }
      if (blocked) continue;
      const next = node(ni, nj);
      const length = Math.abs(xs[ni]! - xs[i]!) + Math.abs(ys[nj]! - ys[j]!);
      const nextCost = cost + length + penalty + (d === dir ? 0 : options.bendPenalty);
      const nextState = next * 4 + d;
      if (nextCost < search.cost(nextState)) {
        search.setCost(nextState, nextCost);
        search.setParent(nextState, state);
        heap.push(nextCost + weight * heuristic(next), nextState);
      }
    }
  }

  if (bestGoalState < 0) return null;
  const gridPoints: Point[] = [];
  for (let state = bestGoalState; state >= 0; state = search.parent(state)) {
    const n = Math.floor(state / 4);
    gridPoints.push({ x: xs[n % nx]!, y: ys[Math.floor(n / nx)]! });
    if (state === startState) break;
  }
  gridPoints.reverse();
  return simplifyPolyline([start, s, ...gridPoints, e, end]);
}
