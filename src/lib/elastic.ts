/**
 * A highlight that travels like a piece of elastic: its two ends ride
 * separate springs. The end facing the way it goes is stiffer and leaves at
 * once; the other is softer and follows a beat later, so on the way the shape
 * stretches along its path and thins across it, then overshoots by about two
 * pixels, squashes a little and rests, in roughly 0.45 s.
 *
 * Everything that marks "this one is chosen" by moving to it runs on this:
 * the nav pill, the project list, the calendar's day, the search results and
 * the skin picker. It is live, not a recorded animation: a new target keeps
 * each edge's place and speed, so a second pick mid-way turns it around from
 * wherever it is.
 */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The leading end: stiffness, and damping ratio over a short hop. */
const LEAD_K = 420;
const LEAD_Z = 0.82;
/** The trailing end. */
const TRAIL_K = 350;
const TRAIL_Z = 0.8;
/** How long the trailing end waits, in seconds. */
const LAG = 0.04;
/** Free, the shape grows by about this share of the distance it covers. */
const FREE_STRETCH = 0.37;
/** An end passes its place by about this much, however far it came. */
const OVERSHOOT_PX = 2;
/** The springs are integrated in steps no longer than this. */
const STEP = 0.004;

interface Edge {
  x: number;
  v: number;
  to: number;
  k: number;
  c: number;
}

const edge = (): Edge => ({ x: 0, v: 0, to: 0, k: LEAD_K, c: 0 });

/** Damping for a trip of `dist`: never livelier than the nav's, and calmer
 *  the longer the trip, so the overshoot stays a couple of pixels. */
function damping(k: number, zeta: number, dist: number): number {
  const l = Math.log(Math.max(1, Math.abs(dist)) / OVERSHOOT_PX);
  const z = l > 0 ? Math.max(zeta, l / Math.hypot(Math.PI, l)) : zeta;
  return 2 * z * Math.sqrt(k);
}

function advance(e: Edge, h: number) {
  e.v += (e.k * (e.to - e.x) - e.c * e.v) * h;
  e.x += e.v * h;
}

const still = (e: Edge) => Math.abs(e.to - e.x) < 0.05 && Math.abs(e.v) < 0.5;

class Axis {
  lo = edge();
  hi = edge();
  /** The length it would have if nothing pulled on it. */
  rest = edge();
  private lag = 0;
  private late: { edge: Edge; to: number } | null = null;

  place(lo: number, hi: number) {
    this.late = null;
    this.lag = 0;
    for (const [e, x] of [[this.lo, lo], [this.hi, hi], [this.rest, hi - lo]] as const) {
      e.x = e.to = x;
      e.v = 0;
    }
  }

  /** `cap`: the most it may grow on the way, in pixels. */
  go(lo: number, hi: number, cap: number) {
    this.late = null;
    const move = (lo + hi) / 2 - (this.lo.x + this.hi.x) / 2;
    const free = Math.abs(move) * FREE_STRETCH;
    // Held to `cap`, the trailing end waits less and pulls harder.
    const slack = free < 0.5 || cap === Infinity ? 1 : (cap * (1 - Math.exp(-free / cap))) / free;
    const lead = move >= 0 ? this.hi : this.lo;
    const trail = move >= 0 ? this.lo : this.hi;
    const leadTo = move >= 0 ? hi : lo;
    const trailTo = move >= 0 ? lo : hi;
    lead.k = LEAD_K;
    lead.to = leadTo;
    lead.c = damping(lead.k, LEAD_Z, leadTo - lead.x);
    trail.k = LEAD_K + (TRAIL_K - LEAD_K) * slack;
    trail.c = damping(trail.k, TRAIL_Z, trailTo - trail.x);
    this.lag = Math.abs(move) < 0.5 ? 0 : LAG * slack;
    if (this.lag > 0) this.late = { edge: trail, to: trailTo };
    else trail.to = trailTo;
    this.rest.to = hi - lo;
    this.rest.k = LEAD_K;
    this.rest.c = 2 * Math.sqrt(LEAD_K);
  }

  step(h: number) {
    if (this.late && (this.lag -= h) <= 0) {
      this.late.edge.to = this.late.to;
      this.late = null;
    }
    advance(this.lo, h);
    advance(this.hi, h);
    advance(this.rest, h);
  }

  settled(): boolean {
    return !this.late && still(this.lo) && still(this.hi) && still(this.rest);
  }

  /** Where it is, never shorter than four fifths of itself. */
  span(): [number, number] {
    const min = this.rest.x * 0.8;
    const mid = (this.lo.x + this.hi.x) / 2;
    return this.hi.x - this.lo.x < min ? [mid - min / 2, mid + min / 2] : [this.lo.x, this.hi.x];
  }

  /** What stretching this axis leaves of the other one. */
  thin(squeeze: number): number {
    const [lo, hi] = this.span();
    return this.rest.x > 0 ? Math.min(1.04, Math.max(0.8, Math.pow(this.rest.x / (hi - lo), squeeze))) : 1;
  }
}

export class ElasticBox {
  private x = new Axis();
  private y = new Axis();
  private target: Rect = { left: 0, top: 0, width: 0, height: 0 };

  /** `stretch`: the most it may grow on the way, as a share of its own size.
   *  `squeeze`: how much it thins for it; a wide shape shows it sooner, so it takes less. */
  constructor(private stretch = Infinity, private squeeze = 0.2) {}

  /** Put it there, at rest. */
  place(to: Rect) {
    this.target = to;
    this.x.place(to.left, to.left + to.width);
    this.y.place(to.top, to.top + to.height);
  }

  /** Send it there from wherever it is, at the speed it has. */
  go(to: Rect) {
    this.target = to;
    this.x.go(to.left, to.left + to.width, to.width * this.stretch);
    this.y.go(to.top, to.top + to.height, to.height * this.stretch);
  }

  /** Move `seconds` on. Returns whether it is still moving; at rest it sits exactly on its target. */
  advance(seconds: number): boolean {
    const n = Math.max(1, Math.ceil(seconds / STEP));
    for (let i = 0; i < n; i++) {
      this.x.step(seconds / n);
      this.y.step(seconds / n);
    }
    if (!this.x.settled() || !this.y.settled()) return true;
    this.place(this.target);
    return false;
  }

  rect(): Rect {
    const [x0, x1] = this.x.span();
    const [y0, y1] = this.y.span();
    const width = (x1 - x0) * this.y.thin(this.squeeze);
    const height = (y1 - y0) * this.x.thin(this.squeeze);
    return { left: (x0 + x1 - width) / 2, top: (y0 + y1 - height) / 2, width, height };
  }
}
