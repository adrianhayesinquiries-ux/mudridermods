const e=`// White Ridge II: the redesign (three acts, the jump line, the forest descent and the alpine village), copied from
// whiteRidge.ts (v15, backed up in backup/white-ridge-v15-2026-10-16) so the original map stays as it is.
import { trackKey } from './bakedTerrain';
import { parkJumpShape } from './parkJumps';
import type { ParkKind } from './parkJumps';
import type { CourseData, CoursePipe, CourseSign, CourseStairs, CourseSurface, CourseWidth, Jump } from '../track';
import type { CourseZone } from '../Game';
import type { DemData, GondolaData } from '../world';
import type { SnowSpec } from '../snow';

/**
 * White Ridge: a winter downhill on a ski mountain, ridden the way the big speed films are, on a DH bike with spiked
 * tyres. It pedals off the summit station's terrace down a steep start schuss and along a corniced knife-edge ridge,
 * then the mountain opens into the Face: the whole open face under the summit, deep untracked snow, drifts and
 * benches, no built hits. Into the groomed resort over the Trapdoor (a blind crest onto a face of 75 %), the
 * Carousel's long S, a short mogul field, the Tree Run through the old fir wood, the mountain restaurant's terrace and
 * its heli pad, the Mini Park (pump line, mini pipe, box and rail), Big Air's giant table, the Edge, the final schuss
 * with its two speed jumps, and down through the village's streets to the finish in its square.
 *
 * Every jump on the line is snow (or the mountain's own rock); timber only where it hangs out over the slope as a
 * terrace to drop off. The houses stand beside the line, never on it.
 */
/** Height of the finish floor above sea level. */
export const END_HEIGHT = 1240;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type TurnKind = 'flat' | 'berm' | 'off';

/**
 * The line written down in riding order, a metre at a time: the grade of each metre (eased into its neighbours unless it
 * is \`sharp\`, as on the crest of a big drop), the turns, and everything that happens along the way.
 */
class Script {
  s = 0;
  grades: number[] = [];
  sharp: boolean[] = [];
  /** 'flat': level across; 'berm': banked into the turn (\`bank\` degrees); 'off': off-camber, falling away outward. */
  turns: { at: number; len: number; deg: number; kind: TurnKind; bank: number; name?: string }[] = [];
  jumps: Record<string, Jump> = {};
  widths: CourseWidth[] = [];
  narrows: CourseWidth[] = [];
  surfaces: CourseSurface[] = [];
  marks: Record<string, number> = {};

  grade(len: number, g: number, sharp = false) {
    for (let i = 0; i < len; i++) {
      this.grades.push(g);
      this.sharp.push(sharp);
    }
    this.s += len;
    return this;
  }

  hard(len: number, g: number) {
    return this.grade(len, g, true);
  }

  /** Starts a turn here, \`len\` m long; the grade carries on regardless. */
  turn(len: number, deg: number, kind: TurnKind = 'berm', bank = kind === 'off' ? 9 : 26, name?: string) {
    this.turns.push({ at: this.s, len, deg, kind, bank, name });
    return this;
  }

  mark(name: string) {
    this.marks[name] = this.s;
    return this;
  }

  jump(name: string, j: Omit<Jump, 's'> & { s?: number }) {
    this.jumps[name] = { ...j, s: j.s ?? this.s } as Jump;
    return this;
  }
}

const S = new Script();
/**
 * The Face's lanes (+ left), now only where the sims ride it: down its left, its middle and its right (it has no built
 * features: see the Face).
 */
export const FACE_PRO: [number, number] = [0.5, 2.5];
/** (no line of its own any more: the open snow between the two, for the sims' middle rider) */
export const FACE_MAIN: [number, number] = [-2, 2];
export const FACE_FLOW: [number, number] = [-5, -2];
const FACE_HALF = 8;
const hump = (s: number, height: number, len: number, lane?: [number, number]): Jump => ({
  s,
  kind: 'roller',
  shape: 'hump',
  height,
  up: len / 2,
  table: 0,
  down: len / 2,
  ...(lane ? { lane } : {}),
});

/**
 * The Face's ledges: a rock band buried under the snow, ridden off its corniced edge. Snow on top and down its sides;
 * only the drop's own face shows rock (the scene dresses them: SnowScene.ledge).
 */
const LEDGES: string[] = [];

/** A built block of snow in a lane \`half\` m either side of the line: a kicker, a table, an event build in a street. */
const block = (j: Omit<Jump, 's' | 'kind'>, half: number): Omit<Jump, 's'> => ({
  kind: 'table',
  ...j,
  lane: [-half, half],
  laneEdge: 0.04,
  built: true,
  solidFace: true,
});

/**
 * A park jump \`kind\` with its lip \`hk\` m up, at the script's place (see parkJumps.ts): the kicker \`w\` m wide in the
 * middle is \`key\`, the heap either side of it \`key\`L and \`key\`R. Returns the lengths to lay the slope under it.
 */
const parkJump = (key: string, kind: ParkKind, hk: number, w = 4, half = 5.5) => {
  const p = parkJumpShape(kind, hk, w, half);
  S.jumps[key] = { s: S.s, ...p.kicker } as Jump;
  S.jumps[\`\${key}L\`] = { s: S.s, ...p.left } as Jump;
  S.jumps[\`\${key}R\`] = { s: S.s, ...p.right } as Jump;
  return { run: p.run, land: p.land, mid: p.mid, grade: p.grade };
};

/** Half-pipes along the line (see CoursePipe). */
const PIPES: CoursePipe[] = [];

/** Flights of steps (ridden down) on the line. */
const STAIRS: CourseStairs[] = [];

/**
 * Roofs ridden over: a house built into the slope, ridden over its roof and off its eave. Its shape is written as
 * heights ([u, y] along it from its front, y in m above the line at \`base\`, its front unless given, or 'g' for the
 * ground itself), turned into the jump's profile once the line's heights are known.
 */
const ROOFS: { key: string; pts: [number, number | 'g'][]; ridge: number; eave: number; front: number; base?: number }[] = [];

// ── Summit: the start terrace of the summit station, ridden off its edge onto the start schuss ───────────────
// The terrace runs out level from the station; under it the slope falls away, so its end stands 2.6 m up.
// (its floor is the restaurant terrace's stone tiles, laid by the scene: bare, no planks from the world)
S.jump('terrace', { kind: 'wood', level: true, wide: true, bare: true, height: 2.6, up: 0, table: 18, road: 4, landing: 0, down: 14, split: 99 });
S.hard(7, 0).hard(4, 0.5).hard(7, 0.08);
S.mark('dropIn');
S.grade(26, 0.6).grade(12, 0.42).grade(10, 0.24).grade(10, 0.13);

// ── The Ridge: a corniced knife-edge, its snow smooth all the way along. The calm before the Face ─────────────────
S.mark('ridge');
const ridgeFrom = S.s;
S.turn(30, -24, 'flat').grade(30, 0.12);
S.grade(10, 0.12);
S.turn(30, 30, 'flat').grade(30, 0.13);
S.grade(14, 0.15);
const ridgeTo = S.s;
// (a knife edge: a bike's width and a little)
S.narrows.push({ from: ridgeFrom + 4, to: ridgeTo - 4, half: 1.2, ease: 10 });

// ── The Face: the whole open face under the summit, ungroomed: no built hits ──────────────────────────────────────
// Off the end of the ridge the mountain opens out into a face of deep, untracked snow, as wide as a piste and then
// some: three benches with steep rolls between them, wind drifts and buried stones across it (short and sharp: the
// bike bounces from one to the next; no built hits), the line picked freely down it. A groomer stands parked on its left edge.
// The big hits come later in the run: the first commitment is the Trapdoor at its foot.
S.mark('face');
const faceFrom = S.s;
S.grade(20, 0.24);
S.grade(26, 0.34).grade(32, 0.62).grade(24, 0.36);
S.grade(37, 0.3).grade(30, 0.68).grade(22, 0.36);
S.grade(22, 0.3).grade(30, 0.56).grade(24, 0.32);
const faceTo = S.s;
// The drifts: in rows down the face, two or three to a row at random across it, each a low rounded swell of snow a few
// metres wide, none touching the next. (A seeded random: the same face every run.)
{
  let seed = 9173;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let k = 0;
  for (let at = faceFrom + 26; at < faceTo - 14; at += 9 + rnd() * 6) {
    const taken: [number, number][] = [];
    for (let n = 2 + Math.floor(rnd() * 2), tries = 0; n > 0 && tries < 12; tries++) {
      const w = 2.5 + rnd() * 3.5;
      const c = -FACE_HALF + 1 + w / 2 + rnd() * (2 * FACE_HALF - 2 - w);
      const lane: [number, number] = [c - w / 2, c + w / 2];
      if (taken.some(([a0, a1]) => lane[0] < a1 + 1.5 && lane[1] > a0 - 1.5)) continue;
      taken.push(lane);
      // (short and steep enough to kick the bike up: the face is ridden hopping from one to the next)
      S.jumps[\`drift\${++k}\`] = hump(at + (rnd() - 0.5) * 4, 0.3 + rnd() * 0.5, 5 + rnd() * 4, lane);
      n--;
    }
  }
}
// The groomer, stopped for the day on the face's left edge, pointing down it: ride the very edge and you meet it (it is
// solid, see WhiteRidge2Scene.buildCat). Its middle, and how far out from the line.
const CAT_AT = faceTo - 46;
const CAT_D = 5.6;
S.widths.push({ from: faceFrom + 6, to: faceTo, half: FACE_HALF, ease: 22 });
// Deep snow from the col to the bottom of the Face: it holds the bike back and cushions the landings.
S.surfaces.push({ from: faceFrom + 8, to: faceTo, kind: 'powder' });

// ── The Trapdoor: a rounded crest, and under it a face of 75 % ──────────────────────────────────────────────
S.mark('trap');
S.grade(26, 0.26);
S.jump('trap', { kind: 'table', height: 0, up: 1, table: 0, down: 40, s: S.s - 1 });
// (eased like any grade, its crest rounded and its foot too, not a hard edge: user 2026-10-18)
S.grade(3, 0.3).grade(3, 0.45).grade(3, 0.6).grade(40, 0.75).grade(5, 0.62).grade(5, 0.48).grade(8, 0.34).grade(10, 0.22).grade(10, 0.15);

// ── The Carousel and the red gap: a banked turn out of the compression, a snow kicker and a gap to a landing on the
// far side, a second banked turn into the mid-station ──────────────────────────────────────────────────────────
S.mark('carousel');
S.turn(56, 55, 'berm', 20, 'carousel1').grade(56, 0.16);
S.grade(10, 0.2);
S.mark('redGap');
const red = parkJump('redGap', 'down', 3.2, 4, 5);
/** The red gap's middle. */
const RED_CROSS = S.s + red.mid;
S.grade(red.run, 0.2).grade(red.land, red.grade).grade(8, 0.2);
S.turn(44, -45, 'berm', 18, 'carousel2').grade(44, 0.17);
S.grade(8, 0.2);

// ── The Mid-Station: the gondola's middle station stands on a knoll, the line straight in through the left of its
// hall on the level concrete floor, the cabins coming round on the right at the platform; the slope falls away under
// it, so out of the hall's far end the floor stands 3 m up: drop off it onto the steep below ───────────────────────
S.mark('station');
const stationFrom = S.s;
S.grade(8, 0.16);
const HALL: [number, number] = [S.s, S.s + 30];
/** The hall's lane: m either side of the line, its shoulder on to the left wall (1.2 m, SHOULDER). */
export const HALL_LANE = 1.4;
/** The gondola's rope through the hall: m right of the line (its two ropes 1.6 m either side): the lane's edge, a
 * 1.2 m walkway, the cabin's half width. And the far wall, past the far cabins' walkway (1.0 m). */
export const HALL_ROPE = HALL_LANE + 1.2 + 1.2 + 1.1 + 1.6;
export const HALL_FAR = HALL_ROPE + 1.6 + 1.1 + 1.0;
/** The hall's floor across: from the left wall (0.4 m past the lane's edge) to the far wall. */
const HALL_LEFT = HALL_LANE + 1.2 + 0.4;
/** The rope's height over the hall's floor: a cabin's tray hangs 4.3 m under it, just over the platform. */
/** The woods stand only within this many metres of the line (see WhiteRidge2Scene.plantWoods). */
export const WOODS_REACH = 300;
export const HALL_CABIN = 4.4;
/** How far the gondola's rope runs straight on out of either end of the hall before it turns (m). */
const HALL_STRAIGHT = 80;
/**
 * The station's clutter on the lane through its hall, all piled against its left wall (+1; -1 would be the platform's edge):
 * \`u\` m in from the hall's top end, \`len\` m along, reaching \`depth\` m in from the lane's edge. Ride round it.
 */
export const HALL_CLUTTER: { u: number; side: 1 | -1; len: number; depth: number; kind: 'skiRack' | 'crates' | 'sled' | 'pads' | 'bins' | 'boardRack' }[] = [
  { u: 3, side: 1, len: 3.2, depth: 0.8, kind: 'skiRack' },
  { u: 7.5, side: 1, len: 1.7, depth: 1.4, kind: 'crates' },
  { u: 12, side: 1, len: 2.7, depth: 1.6, kind: 'sled' },
  { u: 16.5, side: 1, len: 1.3, depth: 1.7, kind: 'pads' },
  { u: 20.5, side: 1, len: 2.0, depth: 1.3, kind: 'bins' },
  { u: 24, side: 1, len: 3.0, depth: 0.8, kind: 'boardRack' },
];
/** The clutter as the physics' boulders (track.rocks): a row of 0.5 m circles along each piece's inner face. */
export const hallRocks = (halfWidth: (s: number) => number) =>
  HALL_CLUTTER.flatMap((c) => {
    const n = Math.max(2, Math.ceil(c.len / 0.8));
    return Array.from({ length: n }, (_, k) => {
      const s = HALL[0] + c.u + 0.4 + ((c.len - 0.8) * k) / (n - 1);
      return { s, d: c.side * (halfWidth(s) + 1.2 - c.depth + 0.5), r: 0.5 };
    });
  });
// (its floor is the scene's concrete: bare, no planks from the world)
// (the floor runs from the left wall to the far wall past the platform: ride out onto the platform and it is still
// floor, the cabins coming round on it)
S.jump('hall', { kind: 'wood', level: true, wide: true, bare: true, height: 3, up: 0, table: 30, road: 4, landing: 0, down: 12, split: 99, deckHalf: (HALL_LEFT + HALL_FAR) / 2, deckCenter: (HALL_LEFT - HALL_FAR) / 2 });
S.grade(30, 0.1).hard(14, 0.32).grade(10, 0.18);
const stationTo = S.s;
S.narrows.push({ from: stationFrom + 2, to: stationTo - 2, half: 3.2, ease: 6 });
// (narrower through the hall itself: its lane between the wall and the platform, cluttered, see HALL_CLUTTER)
S.narrows.push({ from: HALL[0] - 1, to: HALL[1] - 1, half: HALL_LANE, ease: 3 });

// ── The Moguls: a short field of bumps on the steep, offset like a chessboard ─────────────────────────────────
S.mark('moguls');
const mogulFrom = S.s;
S.grade(8, 0.22);
const MOGUL_ROWS = 4;
for (let r = 0; r < MOGUL_ROWS; r++) {
  const centres = r % 2 ? [-3.6, 0, 3.6] : [-5.4, -1.8, 1.8, 5.4];
  centres.forEach((c, k) => (S.jumps[\`mogul\${r}_\${k}\`] = hump(S.s + r * 6.5, 0.45, 5.5, [c - 1.3, c + 1.3])));
}
S.grade(MOGUL_ROWS * 6.5 + 4, 0.26);
const mogulTo = S.s;
S.grade(12, 0.16);

// ── The Tree Run: off the piste into the old fir wood, a narrow line through the trunks in the soft snow ─────────
// A rock step and a kicker the patrol shaped in a gap; the firs stand close either side and a trunk stops you dead.
// Out under the skiers' bridge at the bottom.
S.mark('trees');
const treeFrom = S.s;
S.grade(8, 0.17);
S.turn(20, 30, 'berm', 14, 'tree1').grade(20, 0.2);
S.grade(16, 0.21);
S.turn(22, -38, 'berm', 16, 'tree2').grade(22, 0.21);
S.grade(10, 0.22);
// A steep pitch between the firs.
S.grade(4, 0.2).grade(22, 0.36).grade(8, 0.22);
S.turn(20, 34, 'berm', 16, 'tree3').grade(20, 0.2);
S.grade(18, 0.21);
S.turn(22, -32, 'berm', 14, 'tree4').grade(22, 0.2);
S.grade(6, 0.2);
// Another steep pitch, down a gap in the trees.
S.grade(5, 0.2).grade(24, 0.36).grade(8, 0.2);
S.turn(26, -42, 'berm', 14, 'tree6').grade(26, 0.2);
S.grade(12, 0.16);
// The creek: its gully cuts across the wood, and an old timber footbridge carries the line over it, level, from bank to
// bank, a railing either side; ride off its edge and you are in the creek.
const STEG = S.s;
/** Half the footbridge's deck (m): a little wider than the line through the wood. */
export const STEG_HALF = 2.4;
// (its deck falls at the slope's own 18 %, between the 16 % in and the 20 % out: no crease at either end; the gully
// under it as deep as it was)
const STEG_GRADE = 0.18;
S.jump('steg', { kind: 'wood', level: true, deckGrade: STEG_GRADE, timber: true, height: 0, up: 0, table: 16, down: 0.2, deckHalf: STEG_HALF });
S.hard(8, 0.45 + STEG_GRADE).hard(8, -0.45 + STEG_GRADE);
S.grade(10, 0.2);
S.turn(22, 34, 'berm', 14, 'tree7').grade(22, 0.2);
S.grade(14, 0.22);
S.turn(24, 40, 'berm', 16, 'tree5').grade(24, 0.18);
S.mark('bridge');
S.grade(30, 0.18);
const treeTo = S.s;
// (narrower again, 1.9 → 1.6: user 2026-10-18)
S.narrows.push({ from: treeFrom + 4, to: treeTo - 4, half: 1.6, ease: 8 });
// (the footbridge as wide as its deck)
S.narrows.push({ from: STEG - 1, to: STEG + 17, half: STEG_HALF, ease: 4 });
// Soft, tracked-out snow in the wood: a little less grip, a little drag, softer landings.
S.surfaces.push({ from: treeFrom + 6, to: treeTo - 8, kind: 'crud' });
S.turn(42, 58, 'berm', 28, 'almTurn').grade(42, 0.12);

// ── The Alm meadow: out of the wood onto the open slope below the mountain restaurant, down a halfpipe dug into it
// (ride up its walls; over the top of one and you are off the trail), then down the steep under it to the
// shelf of the jump line ─────────────────────────────────────────────────────────────────────────────────────────
S.mark('alm');
const almFrom = S.s;
S.mark('pipe');
/**
 * The halfpipe's floor, half its width (m); each wall's width across, and its height (see Track.pipeLift): a narrow
 * floor, the walls curving up from close to the middle (a wide flat floor felt flat), 3.8 m up over 4 m across, their
 * steepest at the coping some 62° (user 2026-10-18).
 */
const PIPE_FLAT = 1.5;
const PIPE_SPAN = 4;
const PIPE_WALL = 3.8;
const pipeFrom = S.s;
// (falling 28 % down its length, steeper than the slope out of it: some of that slope's drop borrowed)
S.grade(100, 0.28);
const pipeTo = S.s;
// (no special riding in it: carried up and over a coping, the bike is off the trail, a crash; user 2026-10-18)
PIPES.push({ from: pipeFrom, to: pipeTo, wall: PIPE_WALL, flat: PIPE_FLAT });
S.widths.push({ from: pipeFrom - 2, to: pipeTo + 2, half: PIPE_FLAT + PIPE_SPAN, ease: 6 });
// (out of the pipe, easing off down to the shelf: the Alm's drop as it was, 31.5 m, the pipe having taken most of it)
S.grade(6, 0.22).grade(8, 0.16).grade(8, 0.12);
const almTo = S.s;

// ── The Jump Line: three snow tables in a row on the open shelf under the chairlift, the lake and the village below ──
// As a snowpark's pro line is built: a table, a step-up and a big step-down (see parkJump), the landing of one running
// straight on into the run-in of the next. No flat to set up on: the speed
// out of one landing is the speed into the next lip, so the first one ridden right sets up the other two. They stand
// on one straight, lip behind lip on the same centre line.
S.mark('jumps');
const jumpsFrom = S.s;
S.grade(10, 0.12);
S.turn(30, -40, 'flat', 0, 'lineTurn').grade(30, 0.16);
S.grade(30, 0.24);
// A table to start on, a step-up, and a big step-down to finish.
const LINE = [
  { kind: 'table', hk: 3.0 },
  { kind: 'up', hk: 4.0 },
  { kind: 'down', hk: 3.6 },
] as const;
LINE.forEach((j, k) => {
  const p = parkJump(\`line\${k + 1}\`, j.kind, j.hk, 4.4, 6);
  // (over the run-in and the deck, then the landing: the slope the jump is built on)
  S.grade(p.run, 0.2).grade(p.land, p.grade);
  // Out of the landing, a short straight run-out: the three kickers stand in one straight line, lip behind lip.
  S.grade(14, 0.2);
});
const jumpsTo = S.s;
S.widths.push({ from: jumpsFrom + 70, to: jumpsTo - 4, half: 6.5, ease: 12 });

// ── The blue gap: out of the jump line, a snow kicker and a gap to a landing below ─────────────────────────────
S.grade(6, 0.2);
S.mark('blueGap');
const blue = parkJump('blueGap', 'table', 3.0, 4, 5);
/** The blue gap's middle. */
const BLUE_CROSS = S.s + blue.mid;
S.grade(blue.run, 0.22).grade(blue.land, blue.grade).grade(8, 0.26);

// ── The Edge: a crest off the shoulder of the hill, into the forest ──────────────────────────────────────────
S.mark('edge');
S.grade(20, 0.2);
S.jump('edge', { kind: 'table', height: 0, up: 1, table: 0, down: 22, s: S.s - 1 });
// (eased like any grade, the crest rounded, not a hard edge: user 2026-10-18)
S.grade(3, 0.25).grade(3, 0.42).grade(20, 0.56).grade(4, 0.45).grade(10, 0.3);

S.grade(10, 0.18).grade(8, 0.08).grade(24, 0.1).grade(8, 0.12);

// ── The Forest Descent: off the edge into the steep fir forest above the village, a narrow line snaking down
// between the trunks, turn after turn on the natural banks; rocks stand at the turns' insides, so cutting a corner
// costs you ─────────────────────────────────────────────────────────────────────────────────────────────────
S.mark('schuss');
S.mark('forest');
const forestFrom = S.s;
S.grade(8, 0.3);
const FOREST: [number, number, number][] = [
  [22, 46, 0.32],
  [20, -52, 0.34],
  [24, 40, 0.3],
  [18, -58, 0.36],
  [22, 50, 0.32],
  [20, -44, 0.34],
  [24, 38, 0.3],
];
FOREST.forEach(([len, deg, g], k) => {
  S.grade(10, g + 0.04);
  S.turn(len, deg, 'berm', 12, \`forest\${k + 1}\`).grade(len, g);
});
S.grade(12, 0.28);
const forestTo = S.s;
// (narrower again, 2.1 → 1.8: user 2026-10-18)
S.narrows.push({ from: forestFrom + 4, to: forestTo - 2, half: 1.8, ease: 8 });

// ── The Meadow Drop: out of the trees onto the open snow slope above the village, steep, over its brow and straight
// down it, easing out at its foot where the first chalets stand. The village itself lies on the gentle ground below ──
S.mark('meadow');
// (some 8 m of its drop handed on to the village streets below, which were too gentle: user 2026-10-18)
S.grade(10, 0.28).grade(20, 0.38).grade(24, 0.42).grade(20, 0.34).grade(12, 0.24).grade(10, 0.14);
S.mark('runout');

// ── The Village: in at the top of the village and down its streets to the square, gently, the people out on their
// balconies and at their doors. Lanes: level corners, no berms ──────────────────────────────────────────────────
S.mark('town');
const townFrom = S.s;
S.grade(18, 0.13);
S.turn(30, 60, 'flat', 0, 'town1').grade(30, 0.13);
S.grade(8, 0.21);

// ── The upper street: down between the chalets into the main street ─────────────────────────────────────────────
S.mark('roofs');
const roofsFrom = S.s;
S.grade(30, 0.16);
const roofsTo = S.s;

// ── The lower village: an event kicker built in the main street, the stone steps down to the lane
// below, and into the square to the finish ──────────────────────────────────────────────────────────────────────
S.grade(10, 0.11);
// The kicker the event built of snow in the street outside the hotel.
// (its landing 15 m, not 9: too short to come down on, user 2026-10-18)
S.jump('dorfTable', block({ height: 1.4, up: 6, table: 4, down: 15 }, 2.2));
S.grade(8, 0.12);
S.grade(14, 0.12).grade(8, 0.12);
S.turn(30, -64, 'flat', 0, 'town2').grade(30, 0.11);
S.grade(14, 0.11);
// The steps: the upper street ends at a flight of stone steps down to the lane below. Ride them down.
STAIRS.push({ s: S.s, steps: 10, rise: 0.2, tread: 0.9, ride: true });
S.hard(9, 0.2 / 0.9);
S.grade(14, 0.11);
S.turn(28, 50, 'flat', 0, 'town3').grade(28, 0.11);
S.grade(10, 0.11);
// A second kicker of snow, down the lane below the steps before the square (user 2026-10-18).
S.jump('gasse', block({ height: 1.5, up: 6, table: 5, down: 16 }, 2.4));
S.grade(24, 0.12);
// The square: the church on the left, the crowd all round.
S.mark('church');
S.grade(24, 0.09);
S.turn(28, -44, 'flat', 0, 'town4').grade(28, 0.11);
S.grade(14, 0.13);
// The finish kicker: the event's last build, a table across the bottom of the square, then down to the line.
// (its landing 18 m, not 12: user 2026-10-18)
S.jump('ziel', block({ height: 1.8, up: 7, table: 5, down: 18 }, 3));
S.grade(24, 0.1).grade(12, 0.05).grade(10, 0.0);
// The finish area climbs a little (a counter-slope, as every ski finish has) so the bike crosses the line slower.
S.grade(30, -0.05).grade(8, 0);
const townTo = S.s;
// (a village street, barriered both sides for the race: see the scene's buildTown)
S.narrows.push({ from: townFrom + 10, to: townTo, half: 3.2, ease: 10 });
const LENGTH = S.s;
const J = S.jumps;
/** A turn by its name. */
const T = (name: string) => S.turns.find((t) => t.name === name)!;

/** m either side a metre's grade is eased over (7 m was too short: a change of grade read as a crease, user 2026-10-18). */
const GRADE_EASE = 7;
/** The grade of each metre, eased into its neighbours except at the sharp edges. */
const GRADE = (() => {
  const g = S.grades;
  const out = g.slice();
  for (let i = 0; i < g.length; i++) {
    if (S.sharp[i]) continue;
    let sum = 0;
    let c = 0;
    for (let k = Math.max(0, i - GRADE_EASE); k <= Math.min(g.length - 1, i + GRADE_EASE); k++) {
      if (S.sharp[k]) continue;
      sum += g[k];
      c++;
    }
    out[i] = sum / c;
  }
  return out;
})();
const HEIGHTS = (() => {
  const h = [0];
  for (let i = 0; i < LENGTH; i++) h.push(h[i] - GRADE[i]);
  const drop = -h[LENGTH];
  return h.map((v) => v + drop + END_HEIGHT);
})();

/** The line's height at s, between the metres. */
const heightAt = (s: number) => {
  const i = Math.max(0, Math.min(LENGTH - 1, Math.floor(s)));
  return HEIGHTS[i] + (HEIGHTS[i + 1] - HEIGHTS[i]) * (s - i);
};
// The roofs' shapes over the line as it lies under them.
for (const r of ROOFS) {
  const j = J[r.key];
  const base = heightAt(r.base ?? j.s);
  j.profile = r.pts.map(([u, y]) => [u, y === 'g' ? 0 : y - (heightAt(j.s + u) - base)]);
}

export const SNOW_JUMPS = J;
export const SNOW_MARKS = S.marks;
export const SNOW_LENGTH = LENGTH;
/** Stretches of the line and what they are, for the scenery to dress. */
export const SNOW_SPANS = {
  ridge: [ridgeFrom, ridgeTo] as [number, number],
  face: [faceFrom, faceTo] as [number, number],
  moguls: [mogulFrom, mogulTo] as [number, number],
  // (the mid-station, from its run-in to below its drop: also ?s=midstation)
  station: [stationFrom, stationTo] as [number, number],
  midstation: [stationFrom, stationTo] as [number, number],
  trees: [treeFrom, treeTo] as [number, number],
  alm: [almFrom, almTo] as [number, number],
  pipe: [pipeFrom, pipeTo] as [number, number],
  jumps: [jumpsFrom, jumpsTo] as [number, number],
  forest: [forestFrom, forestTo] as [number, number],
  roofs: [roofsFrom, roofsTo] as [number, number],
  redCross: RED_CROSS,
  blueCross: BLUE_CROSS,
  schuss: [S.marks.schuss, S.marks.runout] as [number, number],
  town: [townFrom, townTo] as [number, number],
  church: S.marks.church,
  hall: HALL,
  /** Where the start terrace's deck ends (its edge, ridden off). */
  terraceEnd: J.terrace.s + J.terrace.up + J.terrace.table,
  cat: CAT_AT,
  creek: STEG + 8,
  bridge: S.marks.bridge + 18,
};
export const SNOW_LANES = { pro: FACE_PRO, main: FACE_MAIN, flow: FACE_FLOW };
/** The groomer parked on the Face: m out from the line (+ left). */
export const SNOW_CAT_D = CAT_D;
/** The turns, by name: where each starts, how long it is and how far it turns (+ left). */
export const SNOW_TURNS = S.turns;
/** Jibs (drawn by the scene, not as snow blocks): none on this map. */
export const SNOW_JIBS: { jump: Jump; kind: 'box' | 'rail' }[] = [];
/** The village's houses ridden over: their jump, where along it the front wall, the ridge and the eave stand. */
export const SNOW_ROOFS = ROOFS.map((r) => ({ jump: J[r.key], front: r.front, ridge: r.ridge, eave: r.eave }));
export const SNOW_STAIRS = STAIRS;
export const SNOW_LEDGES = LEDGES.map((k) => J[k]);


export const SNOW_ZONES: CourseZone[] = [
  { key: 'terrace', s: 0, speed: 6 },
  { key: 'ridge', s: S.marks.ridge + 2, speed: 13 },
  { key: 'face', s: S.marks.face + 2, speed: 12 },
  { key: 'trap', s: J.trap.s, speed: 20 },
  { key: 'carousel', s: S.marks.carousel, speed: 19 },
  { key: 'redGap', s: J.redGap.s - 8, speed: 16 },
  { key: 'station', s: stationFrom, speed: 14 },
  { key: 'moguls', s: S.marks.moguls, speed: 12 },
  { key: 'trees', s: S.marks.trees, speed: 12 },
  { key: 'steg', s: STEG, speed: 11 },
  { key: 'jumps', s: J.line1.s - 30, speed: 14 },
  { key: 'forest', s: forestFrom, speed: 12 },
  { key: 'blueGap', s: J.blueGap.s - 6, speed: 15 },
  { key: 'town', s: townFrom, speed: 13 },
  { key: 'stairs', s: STAIRS[0].s, speed: 7 },

  { key: 'ziel', s: J.ziel.s, speed: 14 },
];

/** Best m/s into each feature and corner. Tuned by simulation (scripts/sim-snow-run.ts and sim-snow-jump.ts). */
export const SNOW_FLOW: { s: number; speed: number; lane?: [number, number] }[] = [
  // (down the Face in the deep snow, steady: a rider holds it back on the steep rolls)
  ...[30, 70, 110, 150, 190, 230].map((u) => ({ s: S.marks.face + u, speed: u < 200 ? 13 : 15 })),
  { s: J.trap.s, speed: 20 },
  { s: T('carousel1').at, speed: 19 },
  { s: J.redGap.s, speed: 18 },
  { s: T('carousel2').at, speed: 17 },
  { s: stationFrom, speed: 14 },
  { s: S.marks.moguls, speed: 11 },
  { s: T('tree1').at, speed: 12 },
  { s: T('tree2').at, speed: 12 },
  { s: T('tree3').at, speed: 12 },
  { s: T('tree4').at, speed: 12 },
  { s: T('tree6').at, speed: 12 },
  { s: STEG, speed: 11 },
  { s: T('tree7').at, speed: 12 },
  { s: T('tree5').at, speed: 13 },
  { s: T('almTurn').at, speed: 14 },
  { s: T('lineTurn').at, speed: 13 },
  // (the middles of their clean-landing windows: 14–18, 16–20, 19–23 m/s, sim-snow2-jump)
  { s: J.line1.s, speed: 16 },
  { s: J.line2.s, speed: 18 },
  { s: J.line3.s, speed: 21 },
  { s: J.edge.s, speed: 15 },
  ...FOREST.map((_, k) => ({ s: T(\`forest\${k + 1}\`).at, speed: 12 })),
  { s: J.blueGap.s, speed: 16 },
  { s: T('town1').at, speed: 11 },
  { s: J.dorfTable.s, speed: 12 },
  { s: T('town2').at, speed: 10 },
  { s: STAIRS[0].s, speed: 6 },
  { s: T('town3').at, speed: 10 },
  { s: J.gasse.s, speed: 12 },
  { s: T('town4').at, speed: 10 },
  { s: J.ziel.s, speed: 13 },
].sort((a, b) => a.s - b.s);

const SIGNS: CourseSign[] = [
  { s: J.trap.s - 18, text: 'TRAPDOOR', bg: '#d62828', fg: '#ffffff', side: 1 },
  { s: S.marks.moguls - 6, text: 'MOGULS', bg: '#0d1b4c', fg: '#ffffff', side: -1 },
  { s: treeFrom - 6, text: 'TREE RUN', bg: '#2f5a40', fg: '#ffffff', side: 1 },
  { s: J.edge.s - 14, text: 'THE EDGE', bg: '#ffd84a', fg: '#0d1b4c', side: 1 },
];

export const buildPhysicsTrack = (): CourseData => {
  const n = LENGTH + 1;
  // Heading per metre from the turns, then smoothed so the corners ease in and out.
  const raw = new Float64Array(n);
  let theta = 0;
  let ti = 0;
  for (let i = 0; i < n; i++) {
    while (ti < S.turns.length && i >= S.turns[ti].at + S.turns[ti].len) {
      theta += (S.turns[ti].deg * Math.PI) / 180;
      ti++;
    }
    const t = S.turns[ti];
    raw[i] = t && i >= t.at ? theta + ((t.deg * (i - t.at + 0.5)) / t.len) * (Math.PI / 180) : theta;
  }
  const head = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let c = 0;
    for (let j = Math.max(0, i - 5); j <= Math.min(n - 1, i + 5); j++) {
      sum += raw[j];
      c++;
    }
    head[i] = sum / c;
  }
  const x: number[] = [0];
  const z: number[] = [0];
  for (let i = 1; i < n; i++) {
    const a = (head[i - 1] + head[i]) / 2;
    x.push(x[i - 1] + Math.sin(a));
    z.push(z[i - 1] + Math.cos(a));
  }
  // Berms bank into the turn as it tightens; an off-camber stretch tips the other way, falling away to the outside.
  const bank = new Float64Array(n);
  for (const t of S.turns) {
    if (t.kind === 'flat') continue;
    const sign = Math.sign(t.deg) * (t.kind === 'off' ? -1 : 1);
    for (let i = Math.max(0, t.at - 8); i <= Math.min(n - 1, t.at + t.len + 8); i++) {
      if (t.kind === 'off') {
        bank[i] = sign * t.bank * Math.min(smoothstep(t.at - 8, t.at + 6, i), 1 - smoothstep(t.at + t.len - 6, t.at + t.len + 8, i));
        continue;
      }
      const a = Math.max(0, i - 3);
      const b = Math.min(n - 1, i + 3);
      const rate = Math.abs(head[b] - head[a]) / (b - a);
      bank[i] = sign * t.bank * smoothstep(0.008, 0.035, rate);
    }
  }
  return {
    name: 'Alps Downhill',
    park: 'MudRider Alps Downhill',
    trailId: '',
    length: LENGTH,
    topElevation: HEIGHTS[0],
    x,
    z,
    h: HEIGHTS,
    bank: Array.from(bank),
    t: x.map((_, i) => i / 12),
    splits: [],
    jumps: Object.values(J).sort((a, b) => a.s - b.s),
    // A race piste is wide: the whole line is groomed out to the nets but the ridge, the tree run and the village streets.
    widths: [{ from: S.marks.dropIn + 30, to: LENGTH, half: 5.5, ease: 20 }, { from: J.trap.s - 6, to: J.trap.s + 60, half: 8, ease: 20 }, ...S.widths],
    narrows: S.narrows,
    surfaces: S.surfaces,
    surface: 'piste',
    pipes: PIPES,
    // (the boulders are the scenery's to place: see snow.ts)
    // The start is the summit station's terrace (a timber deck of the course's own), not the usual start ramp.
    noStartDeck: true,
    // The railing across the end of the Alm's balcony: fly it off the snow kicker, or be stopped by it.
    obstacles: [
    ].sort((a, b) => a.s - b.s),
    stairs: STAIRS,
    // Nets only where a race has them: below the mid-station's drop, along the jump line,
    // down the schuss and through the village (the Trapdoor and the Carousel are open, poled). Elsewhere the piste is open, its edges marked with poles (see
    // whiteRidge2Scene.ts); the Face's are boundary ropes.
    // (the forest descent's cliff, on its left: ride off that edge and you go over)
    // (a lip of snow 2.2 m past the trail's edge, then over: see the drop in the terrain, 6.5 m out from the line)
    drops: [[forestFrom + 10, forestTo - 14, 1, 10.4]],
    // Down the village's streets the house fronts stand a metre past the shoulder: they are the edges (see the scene).
    // (and through the mid-station's hall, its timber wall on the left; on the right the platform is open: ride onto it
    // and the cabins are there, solid, see Track.solidAt)
    walls: [[HALL[0], HALL[1], 1], [townFrom + 22, townTo - 44]],
    netted: [
      [HALL[1], mogulFrom],
      // (from the halfpipe's end down its run-out and the jump line's run-in, through the jump line: user 2026-10-18)
      [pipeTo, jumpsTo],
    ],
    scenery: {
      nets: [-10, -10],
      pineForest: [treeFrom - 40, treeTo + 20],
      broadleafForest: [-10, -10],
      cabin: 20,
      planks: LENGTH - 9,
      signs: SIGNS,
      roads: [],
      grassRuns: [],
    },
  };
};

const noise = (x: number, z: number) =>
  Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.009 - 0.7) + 0.5 * Math.sin(x * 0.027 - z * 0.019 + 2.1) + 0.25 * Math.cos(x * 0.061 + z * 0.047);

/** A lattice hash, 0..1. */
const hash = (i: number, j: number) => {
  let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Gradient noise, about -1..1, one feature per unit: no grid lines and no repeats, unlike sums of sines. */
const gnoise = (x: number, y: number) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const g = (a: number, b: number) => {
    const t = hash(i + a, j + b) * Math.PI * 2;
    return Math.cos(t) * (fx - a) + Math.sin(t) * (fy - b);
  };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = g(0, 0);
  const b = g(1, 0);
  const c = g(0, 1);
  const d = g(1, 1);
  return 1.4 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
};

/**
 * Ridged multifractal, 0..1 (Musgrave): sharp crests at every scale from \`wave\` m down, each octave's ridges only where
 * the one above it is high, so the fine ridges ride on the big ones and the valleys between stay smooth.
 */
const ridged = (x: number, z: number, wave: number, octaves: number) => {
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let f = 1 / wave;
  let w = 1;
  for (let k = 0; k < octaves; k++) {
    let r = 1 - Math.abs(gnoise(x * f + k * 31.7, z * f - k * 17.3));
    r *= r;
    r *= w;
    w = Math.min(1, r * 1.8);
    sum += r * amp;
    norm += amp;
    amp *= 0.52;
    f *= 2.07;
  }
  return sum / norm;
};

/** Rolling noise, 0..1: soft hills. */
const fbm = (x: number, z: number, wave: number, octaves: number) => {
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let f = 1 / wave;
  for (let k = 0; k < octaves; k++) {
    sum += amp * gnoise(x * f + k * 13.1, z * f - k * 7.7);
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return 0.5 + 0.5 * (sum / norm);
};

/** 1 inside [a, b], easing at both ends over \`e\` m. */
const within = (i: number, a: number, b: number, e = 14) => smoothstep(a - e, a, i) * (1 - smoothstep(b, b + e, i));

/** How far past a plain trail the groomed snow reaches at i, for the ground beside it to stay clear of. */
const wideAt = (i: number) => {
  let w = 0;
  for (const f of S.widths) {
    const e = f.ease ?? 24;
    w = Math.max(w, (f.half - 3) * Math.min(smoothstep(f.from - e, f.from, i), 1 - smoothstep(f.to, f.to + e, i)));
  }
  return Math.max(w, 2.5 * within(i, S.marks.dropIn + 30, LENGTH, 20));
};

/**
 * The valley the course looks down into: inside the L the line makes (left of the riders down the long first leg, then
 * north of them along the second, the forest's cliff falling to it), a glacier valley from the basin at its head, where
 * the lake lies, on down past the village to the great peak that closes it. Its axis, as [x, z, floor height, floor half width]. (White Ridge's own axis ran under
 * this line's second leg: its side cut the mountain on the right into a wall.)
 */
const VALLEY_BASE: [number, number, number, number][] = [
  [1314, 274, 1213, 175],
  [1800, 320, 1213, 175],
  [2600, 30, 1213, 175],
  [3500, -120, 1170, 190],
  [4500, -640, 1110, 200],
  [5500, -760, 1040, 210],
];
/** The lake on the valley floor: along the axis from here to here (m from the head), its ice at this height. */
// (about 750 m: from the basin's head, below the forest's cliff, to just past the village, which stands on its shore)
const LAKE_FROM = 40;
const LAKE_TO = 790;
/**
 * The valley, the lake and their heights were laid out round the finish at (1861, 539), 1240 m: they move with it, so
 * a change of the line's length keeps the village on the lake's shore (see anchorValley).
 */
const VALLEY_FINISH = [1861, 539, 1240];
let VALLEY = VALLEY_BASE;
let LAKE_LEVEL = 1210;
const anchorValley = (track: CourseData) => {
  const n = track.x.length;
  const dx = track.x[n - 1] - VALLEY_FINISH[0];
  const dz = track.z[n - 1] - VALLEY_FINISH[1];
  const dh = track.h[n - 1] - VALLEY_FINISH[2];
  VALLEY = VALLEY_BASE.map(([x, z, f, w]) => [x + dx, z + dz, f + dh, w] as [number, number, number, number]);
  LAKE_LEVEL = 1210 + dh;
  LAKE.level = LAKE_LEVEL;
  // Where the line passes the valley's axis, for the lake to keep clear of it.
  LINE_NEAR_AXIS = null;
  const near = new Float32Array(Math.ceil(LAKE_TO / 10) + 10).fill(Infinity);
  for (let i = 0; i < n; i += 3) {
    const v = valleyFrame(track.x[i], track.z[i]);
    const k = Math.round(v.t / 10);
    // (the higher the line stands over the ice, the farther off the shore keeps: no slope down to it over ~32°)
    const a = v.a - 1.6 * Math.max(0, track.h[i] - LAKE_LEVEL);
    if (k >= 0 && k < near.length) near[k] = Math.min(near[k], a);
  }
  LINE_NEAR_AXIS = near;
};
/** Distance along the valley's axis from its head (m), and out from the axis, at (x, z). */
const valleyFrame = (x: number, z: number) => {
  let best = Infinity;
  let t = 0;
  let w = 0;
  let floor = 0;
  let past = 0;
  let acc = 0;
  for (let k = 0; k < VALLEY.length - 1; k++) {
    const [ax, az, af, aw] = VALLEY[k];
    const [bx, bz, bf, bw] = VALLEY[k + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz);
    const f0 = ((x - ax) * dx + (z - az) * dz) / (l * l);
    const f = Math.max(0, Math.min(1, f0));
    const d = Math.hypot(x - ax - dx * f, z - az - dz * f);
    if (d < best) {
      best = d;
      // (how far beyond the valley's last point, along its way: the valley ends there, it does not cut on round)
      past = k === VALLEY.length - 2 ? Math.max(0, (f0 - 1) * l) : 0;
      t = acc + f * l;
      w = aw + (bw - aw) * f;
      // (the floor eases from one height to the next: no kink at the axis's corners)
      floor = af + (bf - af) * smoothstep(0, 1, f);
    }
    acc += l;
  }
  return { a: best, t, w, floor, past };
};
/** The lake's half width at t along the axis: broad and wandering, rounded off at both ends. */
/**
 * How close the line comes to the valley's axis (m out from it), every 10 m along the axis (see anchorValley): the
 * lake never reaches nearer the line than LAKE_CLEAR, whatever way the line runs past it.
 */
let LINE_NEAR_AXIS: Float32Array | null = null;
const LAKE_CLEAR = 45;
const lakeHalf = (t: number) => {
  if (t < LAKE_FROM || t > LAKE_TO) return 0;
  const e = Math.min(t - LAKE_FROM, LAKE_TO - t);
  let half = (150 + 38 * gnoise(t / 230 + 3.1, 0.7)) * Math.sqrt(Math.min(1, e / 160));
  if (LINE_NEAR_AXIS) {
    const k = Math.round(t / 10);
    let a = Infinity;
    for (let q = k - 3; q <= k + 3; q++) if (q >= 0 && q < LINE_NEAR_AXIS.length) a = Math.min(a, LINE_NEAR_AXIS[q]);
    half = Math.min(half, Math.max(0, a - LAKE_CLEAR));
  }
  return half;
};
/**
 * The great mountains round the valley, as [x, z, height, size, summit faces, the way its ridge runs]. Each is a massif,
 * not a pyramid on the plain: a long ridge through the summit, highest at the middle with lesser tops along it, its
 * flanks concave (steep under the crest, easing out into long feet), cut by spurs and gullies; and on the crest the
 * summit itself, a rock pyramid of three to five faces, the only part steep enough to stand bare. As the Aiguilles stand
 * on the Mont Blanc massif.
 */
const HORNS: [number, number, number, number, number, number][] = [
  [6900, -1250, 2300, 2900, 4, 0.35],
  [1300, -1900, 1100, 1450, 3, 0.9],
  [3500, -2700, 1500, 1900, 4, 0.1],
  [4700, -2700, 2100, 2600, 3, 1.7],
  [1900, 2300, 1550, 1900, 4, 0.6],
  [3800, 1500, 1650, 2050, 3, 2.4],
  [-1300, -250, 1250, 1550, 4, 1.2],
  [-700, 1950, 1450, 1800, 3, 0.2],
  [400, 3100, 1700, 2100, 4, 1.0],
  [-2600, 900, 1500, 1850, 3, 2.9],
];
const hornAt = (x: number, z: number) => {
  let h = 0;
  for (const [cx, cz, H, R, F, turn] of HORNS) {
    const dx = x - cx;
    const dz = z - cz;
    const ux = Math.cos(turn);
    const uz = Math.sin(turn);
    const along = dx * ux + dz * uz;
    const across = -dx * uz + dz * ux;
    const L = 1.6 * R;
    const W = 1.5 * R;
    if (Math.abs(along) > L + W * 1.3 || Math.abs(across) > W * 1.3) continue;
    // The ridge: its crest falling away from the summit along it, with lesser tops and cols.
    const t = Math.max(-1, Math.min(1, along / L));
    const crest = 0.68 * H * (0.6 + 0.4 * (1 - t * t)) * (1 + 0.12 * gnoise(along / 650 + cx * 0.001, 3.3 + cz * 0.001));
    // The flanks: concave, and ribbed (the distance to the ridge stretched and shrunk: spurs out, gullies in).
    const d = Math.hypot(along - t * L, across) * (1 + 0.3 * gnoise(x / 520 + 7.1, z / 520 - 2.3));
    const s = Math.max(0, 1 - d / W);
    let m = crest * s ** 1.7;
    // The summit pyramid on the crest.
    const r = 0.32 * R;
    let pd = -Infinity;
    for (let k = 0; k < F; k++) {
      const a = turn + 0.4 + (k / F) * Math.PI * 2;
      pd = Math.max(pd, dx * Math.cos(a) + dz * Math.sin(a));
    }
    const sp = 1 - pd / (r * Math.cos(Math.PI / F));
    if (sp > 0) m += 0.32 * H * sp ** 1.1;
    h = Math.max(h, m);
  }
  return h;
};

/**
 * How the ground falls or rises beside the line, \`dist\` m out from it: Natural Selection's flank, as is. A bench as
 * wide as the piste, then the slope; \`k\` runs -1 (a long fall) to 1 (the hill rising beside it); far out the country
 * rises again to the ranges.
 */
const flank = (dist: number, k: number, top: number, hv: number, field: number) => {
  let w: number;
  if (k < 0) {
    const m = -k;
    w = -m * (30 * hv * smoothstep(top, top + 62, dist) + 90 * smoothstep(top + 50, top + 190, dist));
  } else {
    w = k * (22 * hv * smoothstep(top + 3, top + 64, dist) + 26 * smoothstep(top + 50, top + 140, dist) + 30 * smoothstep(top + 120, top + 280, dist));
  }
  w += field * smoothstep(top + 8, top + 40, dist);
  return w + 120 * smoothstep(260, 520, dist) ** 1.3;
};

/** Ridged noise, 0..1: long crests with valleys between, for spurs and foothills (Natural Selection's). */
const crests = (x: number, z: number, f: number) => {
  const a = Math.sin(x * f * 0.9 + 1.7 + Math.sin(z * f * 0.6) * 1.6) * Math.cos(z * f * 1.1 - 0.4 + Math.sin(x * f * 0.7) * 1.4);
  return 1 - Math.abs(a);
};
/** Spurs, knolls, gullies and terraces between the line and the far ranges, nothing within ~120 m of the line (Natural Selection's). */
const midHills = (x: number, z: number, dist: number, detail = 1) => {
  const reach = smoothstep(110, 400, dist);
  if (reach <= 0) return 0;
  const spurs = 80 * Math.max(0, crests(x, z, 0.0034) - 0.25) ** 1.8;
  const knolls = 38 * Math.max(0, crests(x + 640, z - 310, 0.0075) - 0.35) ** 1.6;
  const gullies = -10 * Math.max(0, crests(x - 200, z + 90, 0.016) - 0.55);
  const terraces = 7 * Math.sin((x * 0.6 + z * 0.8) * 0.045) * smoothstep(0, 1, noise(x * 0.4, z * 0.4));
  return reach * (spurs + knolls + (gullies + terraces) * detail);
};

/**
 * The creek through the tree run: where it crosses the line (under the footbridge), the way it runs (across the line,
 * turned down the hill), its depth under the bank and how far it is drawn either side.
 */
export const creekLine = (track: CourseData) => {
  const i = Math.round(SNOW_SPANS.creek);
  const tx = track.x[i + 1] - track.x[i - 1];
  const tz = track.z[i + 1] - track.z[i - 1];
  const l = Math.hypot(tx, tz) || 1;
  // Across the line, swung 40° down the hill (the line's own heading is downhill here).
  const a = Math.atan2(tz / l, tx / l) + Math.PI / 2 - 0.7;
  return { x: track.x[i], z: track.z[i], ux: Math.cos(a), uz: Math.sin(a), depth: 3.8, reach: 150 };
};

/**
 * Natural Selection's terrain, line for line, in snow: an 8 m grid 340 m round the line (and the lake), the ground at
 * every point the line's own height plus its flank, weighted by nearness, with the spurs and knolls of midHills out
 * past 120 m; round it a 40 m ring whose ground is the same function plus a rise, rolling foothills and then the
 * ranges, so the fine grid hands over to the coarse one with no step. White Ridge's own: the ranges' crests sharpened
 * (ridged noise: arêtes and horns, not domes), the superpipe's shelf, the creek, the lake and the woods.
 */
const buildTerrain = (track: CourseData): DemData => {
  const cell = 8;
  const pad = 340;
  const n = track.x.length;
  const step = 3;
  const m = Math.floor((n - 1) / step) + 1;
  // The fine grid takes in the lake and its shores (its ice is drawn over 8 m ground, not 40 m).
  const outline = lakeOutline();
  const lakeX = outline.map((p) => p[0]).flatMap((x) => [x - 120, x + 120]);
  const lakeZ = outline.map((p) => p[1]).flatMap((z) => [z - 120, z + 120]);
  const minX = Math.floor(Math.min(Math.min(...track.x) - pad, ...lakeX) / cell) * cell;
  const maxX = Math.ceil(Math.max(Math.max(...track.x) + pad, ...lakeX) / cell) * cell;
  const minZ = Math.floor(Math.min(Math.min(...track.z) - pad, ...lakeZ) / cell) * cell;
  const maxZ = Math.ceil(Math.max(Math.max(...track.z) + pad, ...lakeZ) / cell) * cell;
  const nx = (maxX - minX) / cell + 1;
  const nz = (maxZ - minZ) / cell + 1;
  const tx0 = track.x[1] - track.x[0];
  const tz0 = track.z[1] - track.z[0];
  const sx = new Float64Array(m);
  const sz = new Float64Array(m);
  const sh = new Float64Array(m);
  const stx = new Float64Array(m);
  const stz = new Float64Array(m);
  const kL = new Float64Array(m);
  const kR = new Float64Array(m);
  const top = new Float64Array(m);
  const wide = new Float64Array(m);
  const cliff = new Float64Array(m);
  const drop = new Float64Array(m);
  /** The line's grade at each sample (m/m), over a few metres: for each to say what height it gives a point beside it. */
  const sg = new Float64Array(m);
  const { trees, town, jumps, forest: forestSpan } = SNOW_SPANS;
  /** Rise (+1) or fall (-1) of the ground on one side: Natural Selection's swell, White Ridge's sections. */
  const kAt = (i: number, side: number) => {
    let k = (side > 0 ? 0.5 : -0.6) + 0.3 * Math.sin(i * 0.011 + (side > 0 ? 0.4 : 2.1));
    // The ridge: a long fall either side.
    k += (-1 - k) * within(i, ridgeFrom - 30, ridgeTo - 10, 24);
    // The Face: the open slope carries on level with the line either side, one broad face of the mountain.
    k += (0.05 - k) * within(i, faceFrom, faceTo, 30);
    // The wood climbs gently either side of the tree run.
    k += (0.3 - k) * within(i, trees[0], trees[1], 30);
    // The parks are shaped out of a broad, level shelf.
    k += (0.05 - k) * within(i, jumps[0], jumps[1], 30);
    // The village: level streets, level ground either side; past the finish a gentle fall to the lake.
    k += (0.0 - k) * within(i, town[0] - 30, LENGTH - 80, 40);
    k += (-0.15 - k) * within(i, LENGTH - 40, LENGTH + 200, 30);
    // The valley lies on the left down the lower traverse and the schuss: the ground falls away to it.
    if (side > 0) k += (-0.55 - k) * within(i, jumps[0] - 40, town[0] - 20, 40);
    // The forest descent is a ledge along a cliff: on the right the mountainside climbs steeply, wooded; on the left,
    // past the foot of the cliff (see \`drop\`), the slope runs on down toward the lake.
    k += ((side > 0 ? -0.6 : 0.9) - k) * within(i, forestSpan[0] - 10, forestSpan[1] + 10, 30);
    return Math.max(-1, Math.min(1, k));
  };
  const topAt = (i: number) => {
    let t = 12 + 5 * Math.sin(i * 0.013);
    t += (2.5 - t) * within(i, ridgeFrom, ridgeTo, 24);
    t += (16 - t) * within(i, jumps[0], jumps[1], 20);
    // (the ledge: the firs along it, then the drop on the one hand and the foot of the wall on the other)
    t += (7 - t) * within(i, forestSpan[0], forestSpan[1], 20);
    t += (26 - t) * within(i, town[0], LENGTH + 40, 30);
    return t;
  };
  for (let q = 0; q < m; q++) {
    const i = Math.min(n - 1, q * step);
    const i1 = Math.min(n - 1, i + 1);
    const i0 = Math.max(0, i1 - 1);
    sx[q] = track.x[i];
    sz[q] = track.z[i];
    sh[q] = track.h[i];
    const tl = Math.hypot(track.x[i1] - track.x[i0], track.z[i1] - track.z[i0]) || 1;
    stx[q] = (track.x[i1] - track.x[i0]) / tl;
    stz[q] = (track.z[i1] - track.z[i0]) / tl;
    kL[q] = kAt(i, 1);
    kR[q] = kAt(i, -1);
    top[q] = topAt(i) + wideAt(i);
    wide[q] = wideAt(i);
    {
      const a = Math.max(0, i - 3);
      const b = Math.min(n - 1, i + 3);
      sg[q] = (track.h[b] - track.h[a]) / Math.max(1, Math.hypot(track.x[b] - track.x[a], track.z[b] - track.z[a]));
    }
    // Down the schuss a rock wall stands on the right, the mountain's flank cut sheer above the run.
    // The mountainside over the forest descent, on its right: steep, with bands of rock in it.
    cliff[q] = 60 * within(i, forestSpan[0] + 10, forestSpan[1] - 20, 40);
    // The cliff under it, on its left: sheer from a few metres off the line, 75 m down.
    drop[q] = 75 * within(i, forestSpan[0] + 8, forestSpan[1] - 12, 30);
  }
  const end = track.h[n - 1];
  const creek = creekLine(track);
  /** How far (m) a point lies outside the lake's shore. */
  const rim = lakeOutline();
  const rimBox = rim.reduce((b, [x, z]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)], [Infinity, -Infinity, Infinity, -Infinity]);
  const lakeOut = (px: number, pz: number) => {
    if (rim.length < 3 || px < rimBox[0] - 400 || px > rimBox[1] + 400 || pz < rimBox[2] - 400 || pz > rimBox[3] + 400) return Infinity;
    let best = Infinity;
    for (let k = 0; k < rim.length; k++) {
      const [ax, az] = rim[k];
      const [bx, bz] = rim[(k + 1) % rim.length];
      const dx = bx - ax;
      const dz = bz - az;
      const f = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, (px - ax - dx * f) ** 2 + (pz - az - dz * f) ** 2);
    }
    return Math.sqrt(best);
  };
  /** Natural Selection's heightAt: every sample of the line gives its own height plus its flank, weighted 1/distance³. */
  const lineGround = (px: number, pz: number) => {
    let sum = 0;
    let wsum = 0;
    let hsum = 0;
    let dsum = 0;
    let lsum = 0;
    let dmin2 = Infinity;
    const hv = 1 + 0.3 * noise(px * 0.5 - 11, pz * 0.5 + 5);
    const t = noise(px * 3.6 + 40, pz * 3.6 - 17) * 0.5 + noise(px * 1.9 - 8, pz * 1.9 + 31) * 0.5;
    // The small stuff (drifts, gullies, terraces) fades out over the fine grid's last 200 m: the 40 m ring round it
    // cannot carry it, and on white snow in a low sun a field of bumps ending at a straight line shows as a seam.
    const detail = smoothstep(20, 220, Math.min(px - minX, maxX - px, pz - minZ, maxZ - pz));
    const field = detail * (3 * Math.max(0, (t - 0.5) / 0.9) ** 1.4 + 0.3 * noise(px * 1.3, pz * 1.3));
    let qmin = 0;
    for (let q = 0; q < m; q++) {
      const d2 = (px - sx[q]) ** 2 + (pz - sz[q]) ** 2;
      if (d2 < dmin2) {
        dmin2 = d2;
        qmin = q;
      }
    }
    const reach2 = 34 * (dmin2 + 1600);
    // (the farther the point, the sparser the samples it needs: at a kilometre or two off, 3 m between them or 48 m
    // gives the same weighted mean to well under a centimetre, and the far ring is most of the cells)
    const stride = dmin2 > 40000 ? 4 : dmin2 > 3600 ? 2 : 1;
    for (let q = 0; q < m; q += stride) {
      const dx = px - sx[q];
      const dz = pz - sz[q];
      const d2 = dx * dx + dz * dz;
      if (d2 > reach2) continue;
      const r2 = d2 + 1600;
      const w = 1 / (r2 * Math.sqrt(r2));
      const d = Math.sqrt(d2);
      // (each sample gives the height the line has level with the point, its own carried on at its grade, and the flank
      // by how far the point is out to the side of it: not its own height and its flank by plain distance, which on a
      // ridge falling both ways, and at the line's ends, sank the ground under the line itself well below it)
      const along = dx * stx[q] + dz * stz[q];
      const lat = dx * stz[q] - dz * stx[q];
      // (out to the side for the samples beside the point; for those far along the line, the plain distance, which is
      // what they are from it: so the ground does not jump where the far ones drop out of reach)
      const side = Math.abs(lat) + (d - Math.abs(lat)) * smoothstep(15, 70, Math.abs(along));
      const away = smoothstep(7 + wide[q], 30 + wide[q], side);
      let hh = sh[q] + Math.max(-120, Math.min(120, along)) * sg[q];
      if (away > 0) {
        const u = (lat / (18 + Math.abs(lat))) * (1 - smoothstep(30, 150, Math.abs(along)));
        const k = (kL[q] + kR[q]) / 2 + ((kL[q] - kR[q]) / 2) * u;
        hh += flank(side, k, top[q], hv, field) * away;
        if (cliff[q] > 0 && u < 0) {
          // (steep, not sheer: a mountainside rising over ~130 m, ribbed by the noise of the flank)
          const steps = smoothstep(top[q] + 12, top[q] + 140, side);
          // (a band: over its top the mountain lies back again, a shoulder easing off over a few hundred metres, not a
          // plateau running on for ever)
          const back = 1 - 0.75 * smoothstep(top[q] + 70, top[q] + 380, side);
          hh += cliff[q] * -u * (0.75 + 0.25 * hv) * steps * back * away;
        }
      }
      // The halfpipe is dug into the Alm: the ground beside it stands at the height of its copings.
      hh += PIPE_WALL * within(q * step, pipeFrom + 4, pipeTo - 4, 12);
      if (q === 0) {
        // The start hut stands on a shoulder below the summit: the ground behind it climbs to the peak.
        const behind = -((px - sx[0]) * tx0 + (pz - sz[0]) * tz0);
        hh += 30 * smoothstep(14, 60, behind);
      }
      sum += w * hh;
      wsum += w;
      hsum += w * sh[q];
      dsum += w * drop[q];
      lsum += w * drop[q] * lat;
    }
    let h = sum / wsum;
    // Behind the start the ground is the summit's shoulder: never below the start (its average over the line, all
    // downhill from there, would sink it).
    const behind = -((px - sx[0]) * tx0 + (pz - sz[0]) * tz0);
    // (only round the summit: a half-plane reaching on behind the start would lift the far end of the course too)
    const fromStart = Math.hypot(px - sx[0], pz - sz[0]);
    if (behind > 0) h += Math.max(0, sh[0] + 4 - h) * smoothstep(0, 180, behind) * (1 - smoothstep(250, 650, fromStart));
    // (below the forest descent's cliff the hillside runs on down to the lake: no hills standing up out of it)
    const latN = (px - sx[qmin]) * stz[qmin] - (pz - sz[qmin]) * stx[qmin];
    // The cliff on the left of the forest descent: sheer from just past the trail's shoulder (by the nearest bit of
    // the line only: the samples farther along, where it bends, would cut it into the ground before and after).
    // (its height the line's weighted average round the point, so where the cliff ends it eases off instead of
    // stopping at a straight wall where the nearest bit of the line changes)
    const dropHere = dsum / wsum;
    if (dropHere > 0.5) {
      // (out past ~100 m, how far the point lies out from the cliff's own stretch of the line on the whole, not from
      // whichever bit of the line is nearest: where that changes, the cliff stopped at a straight wall; and it fades out
      // a few hundred metres off, into the hillside running down to the lake)
      const latC = latN + (lsum / dsum - latN) * smoothstep(40, 120, Math.sqrt(dmin2));
      // (its lip rounded over, then steep)
      h -= dropHere * smoothstep(11.5, 30, latC) * (1 - smoothstep(320, 700, latC));
    }
    const underCliff = within(qmin * step, forestFrom, forestTo, 40) * smoothstep(0, 20, latN);
    return { h: h + midHills(px, pz, Math.sqrt(dmin2), detail) * (1 - 0.9 * underCliff), dmin: Math.sqrt(dmin2), hLine: hsum / wsum, cliffSide: (dropHere / 75) * smoothstep(0, 30, latN) * (1 - smoothstep(90, 150, Math.sqrt(dmin2))) };
  };
  /**
   * The valley cut into the ground (a smooth minimum with it: the valley takes the ground down only where its own
   * surface is lower), never within ~60 m of the line; then the lake's bed and the creek's gully.
   */
  const carve = (px: number, pz: number, h: number, dmin: number, hLine: number) => {
    const v = valleyFrame(px, pz);
    // U-shaped: a level floor, then sides steepening up to the ridges, ribbed with spurs and gullies.
    const x = Math.max(0, v.a - v.w) * (1 + 0.16 * gnoise(px / 170 + 2.3, pz / 170 - 1.1) + 0.3 * gnoise(px / 650 - 4.2, pz / 650 + 1.7));
    // (its sides ribbed: spurs standing out and couloirs cut in, the more the higher up, not one plane)
    const ribs = Math.min(70, 0.1 * x) * (ridged(px + 310, pz - 170, 420, 2) - 0.45);
    const wall = v.floor + 18 * fbm(px, pz, 500, 2) + 0.55 * x + 0.00024 * x * x + ribs;
    const k = 36;
    const hk = Math.max(0, Math.min(1, 0.5 + (0.5 * (wall - h)) / k));
    const low = wall + (h - wall) * hk - k * hk * (1 - hk);
    // (only the valley itself: not the mountains a couple of kilometres off its axis, nor past its end, where the
    // great peak stands)
    const reach = (1 - smoothstep(1000, 1800, x)) * (1 - smoothstep(0, 1600, v.past));
    // (and not near the line: the higher the line stands over the valley here, the farther out the valley's side
    // begins, so the hillside falls from the line to it at no more than ~32°, not a cliff at the line's feet; where
    // that still leaves a wall, the slope pass below lays it back)
    const clear = 40 + 1.6 * Math.max(0, hLine - low);
    h += (Math.min(h, low) - h) * smoothstep(clear, clear + 70, dmin) * reach;
    // The lake: its bed under the ice, and the shore coming down to it, the higher the ground the farther out it begins
    // (no more than ~35°: a plain carve 14 m wide left sheer banks)
    const half = lakeHalf(v.t);
    const dl = half > 0 && v.a < half ? v.a - half : lakeOut(px, pz);
    if (dl < 400) {
      const shore = 10 + 1.4 * Math.max(0, h - LAKE_LEVEL);
      h += (LAKE_LEVEL - 1.4 - h) * (1 - smoothstep(-8, shore, dl));
    }
    const cx = px - creek.x;
    const cz = pz - creek.z;
    const along = cx * creek.ux + cz * creek.uz;
    const lat = cx * -creek.uz + cz * creek.ux;
    h -= creek.depth * Math.exp(-((lat / 4.2) ** 2)) * (1 - smoothstep(creek.reach - 40, creek.reach + 20, Math.abs(along)));
    return h;
  };
  /**
   * The summit restaurant's site: the top of the mountain levelled a couple of metres under its terrace, where the house,
   * the terrace, the heli pad and the gondola's top station stand (see WhiteRidge2Scene.buildSummit), falling away at its edges. Not past the
   * terrace's end, where the start drops off its edge.
   */
  const tl0 = Math.hypot(tx0, tz0) || 1;
  const site = (px: number, pz: number, h: number) => {
    const dx = px - sx[0];
    const dz = pz - sz[0];
    const u = (dx * tx0 + dz * tz0) / tl0;
    const v = (dx * tz0 - dz * tx0) / tl0;
    // (back to the gondola's top station behind the house)
    // (on the line it ends before the terrace's edge, the drop ridden off it; beside the line it runs on under the house
    // and the terrace to their ends)
    const reach = 6 + 14 * smoothstep(6, 14, Math.abs(v));
    const inU = smoothstep(-66, -54, u) * (1 - smoothstep(reach, reach + 10, u));
    const inV = smoothstep(-34, -24, v) * (1 - smoothstep(44, 54, v));
    // (two metres under the terrace: the world lifts the ground beside the line to meet it, and the terrace, the house
    // and the pad stand on posts and a plinth above what is left)
    return h + (sh[0] - 2.2 - h) * inU * inV;
  };
  const heightAt = (px: number, pz: number, extra = 0) => {
    const g = lineGround(px, pz);
    return carve(px, pz, site(px, pz, g.h) + extra, g.dmin, g.hLine);
  };
  const finish = { x: track.x[n - 1], z: track.z[n - 1] };
  // The tree run's own line, to wrap the forest round it.
  const runX: number[] = [];
  const runZ: number[] = [];
  for (let i = Math.round(trees[0]); i <= trees[1]; i += 8) {
    runX.push(track.x[i]);
    runZ.push(track.z[i]);
  }
  /**
   * Fir woods, 0..1, as the forest lies on a real mountain: one continuous forest on the valley's sides from the floor up
   * to a treeline (about 560 m above the finish, wandering), its upper edge clean; none on slopes too steep to hold
   * trees (over ~35°: the rock bands and gullies stand bare), a few broad clearings, the meadows round the village and
   * the lake's shore open; and all round the tree run, so it runs through the forest, not past a copse.
   */
  const woods = (px: number, pz: number, hh: number, slope: number) => {
    const v = valleyFrame(px, pz);
    const half = lakeHalf(v.t);
    if (half > 0 && v.a < half + 18) return 0;
    const line = end + 560 + 90 * gnoise(px / 1800 + 7, pz / 1800 - 3);
    // (thinning out over the last 200 m below the line: the forest breaks up into clumps, the clumps into a few)
    const alt = 1 - smoothstep(line - 180, line + 50, hh);
    const steep = 1 - smoothstep(0.62, 0.8, slope);
    const clearings = smoothstep(0.2, 0.36, fbm(px + 900, pz - 400, 900, 3));
    const meadows = 1 - (1 - smoothstep(160, 420, Math.hypot(px - finish.x, pz - finish.z)));
    let run = Infinity;
    for (let k = 0; k < runX.length; k++) run = Math.min(run, (px - runX[k]) ** 2 + (pz - runZ[k]) ** 2);
    const wrap = 1 - smoothstep(140, 260, Math.sqrt(run));
    const raw = Math.max(alt * clearings, wrap) * steep * meadows;
    // (the cover is how thick the clumps are: the scene plants trees in clumps by it, see WhiteRidge2Scene.plantWoods)
    return smoothstep(0.15, 0.7, raw);
  };
  // (\`near\`: each cell's share of the woods by its distance from the line; the woods stand only within WOODS_REACH
  // of it, and where no tree stands the snow must not be painted the woods' shaded floor: it showed as grey patches)
  const coverOf = (hs: number[], w: number, d: number, ox: number, oz: number, c: number, near: (k: number) => number) => {
    const out: number[] = [];
    for (let j = 0; j < d; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        const gx = (hs[k + (i < w - 1 ? 1 : 0)] - hs[k - (i > 0 ? 1 : 0)]) / (2 * c);
        const gz = (hs[k + (j < d - 1 ? w : 0)] - hs[k - (j > 0 ? w : 0)]) / (2 * c);
        out.push(Math.round(9 * woods(ox + i * c, oz + j * c, hs[k], Math.hypot(gx, gz)) * near(k)));
      }
    }
    return out;
  };
  const hm: number[] = [];
  /** How steep (rise per metre) the ground may stand at each cell; 0 where it is held as built. */
  const talus = new Float32Array(nx * nz);
  /** How much each cell may be smoothed after (0 near the line and on what is held, 1 well away). */
  const soften = new Float32Array(nx * nz);
  /** Each cell's distance (m) from the line. */
  const fromLine = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const px = minX + i * cell;
      const pz = minZ + j * cell;
      const g = lineGround(px, pz);
      hm.push(carve(px, pz, site(px, pz, g.h), g.dmin, g.hLine));
      // (held: the line and the ground it was laid out on, the houses beside it, the lake's bed, and the grid's edge,
      // where the 40 m ring meets it; under the forest descent's cliff it may stand sheer, elsewhere at no more than
      // 35° between neighbours: past that, snow and scree slide off a wall until it lies back. (Not ~50°: that is just
      // where the bright look turns a facet from snow to rock, and a triangle across a cell's diagonal stands up to
      // 1.4 times steeper than its neighbours' slope: the slopes came out flecked with dark rock facets.)
      const edge = Math.min(i, j, nx - 1 - i, nz - 1 - j);
      const held = g.dmin < 48 || edge < 3 || onLake(px, pz) > 0;
      talus[j * nx + i] = held ? 0 : g.cliffSide > 0.5 ? 3.2 : 0.7;
      // (the cliff's own face stands within 50 m of the line: past it the hillside under it is smoothed like the rest)
      soften[j * nx + i] = held ? 0 : smoothstep(50, 110, g.dmin);
      fromLine[j * nx + i] = g.dmin;
    }
  }
  // The slope pass (thermal erosion): wherever the ground stands steeper than its limit, the top sheds onto the foot,
  // a quarter of the excess a pass, until no wall is left: the walls where one shape of the ground meets another (the
  // valley's side cut into the hillside, the cliff's ends) become slopes of scree, the rest is untouched.
  {
    const H = Float64Array.from(hm);
    const dH = new Float64Array(nx * nz);
    const nbr = [1, -1, nx, -nx];
    // (each pass looks only at the cells a pass before moved and their neighbours: elsewhere nothing changed, so nothing
    // stands steeper than it did, and the result is the same as looking at every cell every pass)
    let look = new Uint8Array(nx * nz).fill(1);
    let next = new Uint8Array(nx * nz);
    for (let pass = 0; pass < 600; pass++) {
      dH.fill(0);
      let moved = 0;
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i;
          if (!look[k]) continue;
          for (const o of nbr) {
            const q = k + o;
            const lim = Math.min(talus[k] || Infinity, talus[q] || Infinity);
            if (!Number.isFinite(lim)) continue;
            const ex = H[k] - H[q] - lim * cell;
            if (ex <= 0) continue;
            const mv = ex * 0.22;
            if (talus[k]) dH[k] -= mv;
            if (talus[q]) dH[q] += mv;
            moved += mv;
          }
        }
      }
      next.fill(0);
      for (let k = 0; k < H.length; k++) {
        if (!dH[k]) continue;
        H[k] += dH[k];
        next[k] = 1;
        for (const o of nbr) if (k + o >= 0 && k + o < next.length) next[k + o] = 1;
      }
      [look, next] = [next, look];
      if (moved < 0.5) break;
    }
    for (let k = 0; k < H.length; k++) hm[k] = H[k];
  }
  // The smoothing pass: away from the line, each cell eased toward its neighbours' mean, a few rounds. The 8 m grid
  // carried the ribs, the field's bumps and the slope pass's scree as a scatter of small facets turned every way (on a
  // white mountainside in the sun, dark flecks of 'rock' and grey patches); smoothed, the mountainside reads as slopes.
  // The ground by the line, the cliff and the lake's bed are left as they are.
  {
    const H = Float64Array.from(hm);
    const N = new Float64Array(nx * nz);
    for (let pass = 0; pass < 12; pass++) {
      N.set(H);
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i;
          if (!soften[k]) continue;
          const mean = (N[k - 1] + N[k + 1] + N[k - nx] + N[k + nx]) / 4;
          H[k] += (mean - N[k]) * 0.6 * soften[k];
        }
      }
    }
    for (let k = 0; k < H.length; k++) hm[k] = H[k];
  }
  const h = hm.map((v) => Math.round(v * 10));
  const forest = coverOf(hm, nx, nz, minX, minZ, cell, (k) => 1 - smoothstep(WOODS_REACH - 40, WOODS_REACH, fromLine[k]));
  // Natural Selection's ring: 40 m cells round the fine grid, as far past it on every side as there (about 1.6 km;
  // the ranges stand up from 420 m out and are full height by 1.5 km).
  const outerCell = 40;
  const outerN = Math.ceil((Math.max(maxX - minX, maxZ - minZ) + 9600) / outerCell);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const ox = Math.round(cx - (outerN * outerCell) / 2);
  const oz = Math.round(cz - (outerN * outerCell) / 2);
  const outer: number[] = [];
  for (let j = 0; j < outerN; j++) {
    for (let i = 0; i < outerN; i++) {
      const px = ox + i * outerCell;
      const pz = oz + j * outerCell;
      const out = Math.max(minX - px, px - maxX, minZ - pz, pz - maxZ, 0);
      // Out past the fine ground: ranges of ridged gradient noise (no sums of sines, which lay the whole ring out in
      // diagonal rows), their ridges wandering on a slow warp, rising with distance; the great peaks standing up out of
      // them, joined to them by a smooth maximum so each peak's ridges run down into the range.
      const wx = px + 500 * gnoise(px / 1700 + 11.3, pz / 1700 - 4.1);
      const wz = pz + 500 * gnoise(px / 1700 - 7.7, pz / 1700 + 9.2);
      const reach = smoothstep(600, 2600, out);
      const range = reach * (200 + 380 * fbm(px - 700, pz + 300, 3000, 2)) * ridged(wx, wz, 2600, 2) ** 1.3;
      const horn = hornAt(px, pz) * smoothstep(0, 900, out);
      const kk = 160;
      const hk = Math.max(0, Math.min(1, 0.5 + (0.5 * (horn - range)) / kk));
      // (the smooth maximum's round-off only where both stand up: at the fine ground's edge both are 0 and so is this)
      const peaks = Math.max(range, horn) + kk * hk * (1 - hk) * smoothstep(0, 200, Math.min(range, horn));
      const ridge = 0.08 * Math.max(0, out - 100) + peaks;
      outer.push(Math.round(heightAt(px, pz, ridge)));
    }
  }
  // (the ring lies past the fine ground, farther from the line than the woods reach: no woods there)
  const outerForest = coverOf(outer, outerN, outerN, ox, oz, outerCell, () => 0);
  return {
    originX: minX,
    originZ: minZ,
    cell,
    nx,
    nz,
    h,
    forest,
    outer: { originX: ox, originZ: oz, cell: outerCell, n: outerN, h: outer, forest: outerForest },
  };
};

/**
 * The gondola from the village up to the summit, its rope running straight through the mid-station's hall over the
 * piste, and the chairlift up beside the parks. The towers stand every 150 m along a lift (see World.addLift); the
 * gondola's path is nudged until none of them stands on the piste or in the hall.
 */
const buildLifts = (track: CourseData): GondolaData => {
  const n = track.x.length;
  const at = (s: number, d: number) => {
    const i = Math.max(1, Math.min(n - 2, Math.round(s)));
    const tx = track.x[i + 1] - track.x[i - 1];
    const tz = track.z[i + 1] - track.z[i - 1];
    const l = Math.hypot(tx, tz) || 1;
    return [track.x[i] + (tz / l) * d, track.z[i] - (tx / l) * d];
  };
  // (the chairlift up beside the jump line, from below its last landing to above the Alm)
  const parkLift = [at(SNOW_SPANS.jumps[1] + 30, -60), at(SNOW_SPANS.jumps[0] - 10, -62), at(S.marks.alm - 10, -90)];
  // The hall's platform, right of the line: the rope's axis through it, from its lower end up to its upper end, and
  // straight on either way out of it.
  const lo = at(HALL[1], -HALL_ROPE);
  const hi = at(HALL[0], -HALL_ROPE);
  const ax = (hi[0] - lo[0]) / Math.hypot(hi[0] - lo[0], hi[1] - lo[1]);
  const az = (hi[1] - lo[1]) / Math.hypot(hi[0] - lo[0], hi[1] - lo[1]);
  const along = (p: number[], k: number) => [p[0] + ax * k, p[1] + az * k];
  // Where World puts the towers along a path: every 150 m, at the nearest 16 m sample.
  const towersOf = (pts: number[][]) => {
    const smp: { x: number; z: number; s: number }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      const m = Math.max(1, Math.round(len / 16));
      for (let k = 0; k < m; k++) {
        const x = pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * k) / m;
        const z = pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * k) / m;
        const prev = smp[smp.length - 1];
        smp.push({ x, z, s: prev ? prev.s + Math.hypot(x - prev.x, z - prev.z) : 0 });
      }
    }
    const total = smp[smp.length - 1].s;
    const out: { x: number; z: number }[] = [];
    for (let acc = 150; acc < total - 40; acc += 150) out.push(smp.reduce((a, b) => (Math.abs(b.s - acc) < Math.abs(a.s - acc) ? b : a)));
    return out;
  };
  const clearOfLine = (p: { x: number; z: number }) => {
    for (let i = 0; i < n; i += 3) if ((track.x[i] - p.x) ** 2 + (track.z[i] - p.z) ** 2 < 18 * 18) return false;
    return true;
  };
  // The mid-station is an angle station: out of either end of its hall the rope turns away from the piste, and turns
  // again at an angle tower (drawn by the scene) toward the valley or the summit.
  const side = (p: number[], k: number) => [p[0] + az * k, p[1] - ax * k];
  // Past the summit beside the restaurant (clear of the heli pad) and on up the mountain behind it out of sight: no
  // top station drawn (the line's \`topStation: false\`).
  const hl = Math.hypot(track.x[1] - track.x[0], track.z[1] - track.z[0]) || 1;
  const hx = (track.x[1] - track.x[0]) / hl;
  const hz = (track.z[1] - track.z[0]) / hl;
  const summit = [track.x[0] - hx * 42 + hz * 36, track.z[0] - hz * 42 - hx * 36];
  const beyond = [track.x[0] - hx * 950 + hz * 120, track.z[0] - hz * 950 - hx * 120];
  // The first tower out of either end of the hall, where the rope turns: straight on along the hall's axis, as near
  // HALL_STRAIGHT m out as stands clear of the piste (9 m off the line), else a few metres more to the platform's side.
  const offLine = (p: number[]) => {
    let m = Infinity;
    for (let i = 0; i < n; i += 2) m = Math.min(m, Math.hypot(track.x[i] - p[0], track.z[i] - p[1]));
    return m;
  };
  const outOf = (end: number[], dir: number) => {
    for (const k of [0, -6, 6, -12, 12, -18, 18]) {
      const p = along(end, dir * (HALL_STRAIGHT + k));
      if (offLine(p) > 9) return p;
    }
    for (let e = 2; e < 12; e += 2) {
      const p = side(along(end, dir * HALL_STRAIGHT), e);
      if (offLine(p) > 9) return p;
    }
    return side(along(end, dir * HALL_STRAIGHT), 12);
  };
  let gondola: number[][] = [];
  let found = false;
  for (let k = 0; k < 400 && !found; k++) {
    const r = (q: number) => hash(k, q);
    // (the rope runs straight on out of either end of the hall, HALL_STRAIGHT m, before it turns for an angle tower)
    const below = side(along(lo, -(HALL_STRAIGHT + 60 + r(1) * 80)), (r(2) < 0.5 ? -1 : 1) * (60 + r(3) * 120));
    const above = side(along(hi, HALL_STRAIGHT + 60 + r(4) * 80), (r(5) < 0.5 ? -1 : 1) * (60 + r(6) * 120));
    // (the valley station inside the ski area, not in the village: on the open snow at the top of the Meadow Drop,
    // right of the line, the village below it; nothing of the lift reaches down over the houses)
    // (above the mid-station it runs up close beside the line, past the Face and along the ridge to the summit: the
    // cabins going over the riders all the way down the top of the course)
    gondola = [at(S.marks.meadow + 6, -(60 + r(7) * 40)), below, outOf(lo, -1), lo, hi, outOf(hi, 1), above, at(faceTo - 30, 48), at(ridgeFrom + 60, 42), summit, beyond];
    found = onLake(gondola[0][0], gondola[0][1]) === 0 && towersOf(gondola).every((p) => clearOfLine(p) && onLake(p.x, p.z) === 0);
  }
  ANGLE_TOWERS = [gondola[1], gondola[6]];
  return {
    lifts: [
      // (through the mid-station at its platform: the cabins come round on the floor, \`hold\`)
      { name: 'G1', liftType: 'gondola', points: gondola, topStation: false, holds: [{ from: 3, to: 4, y: track.h[HALL[0]] + HALL_CABIN }] },
      { name: 'C1', liftType: 'gondola', points: parkLift },
    ],
  } as unknown as GondolaData;
};


/** Where the gondola's rope turns, either side of the mid-station: [x, z] of each angle tower. */
export let ANGLE_TOWERS: number[][] = [];
/**
 * The frozen lake: its centre, the fall line's direction (its u axis; v runs across), its half extents along u and v,
 * and the ice's level. \`onLake(x, z)\` is 1 at its middle, 0 at the shore.
 */
/** The lake's shore, a closed loop of [x, z]: along one bank and back along the other. */
export const lakeOutline = () => {
  const L: number[][] = [];
  const R: number[][] = [];
  let acc = 0;
  for (let k = 0; k < VALLEY.length - 1; k++) {
    const [ax, az] = VALLEY[k];
    const [bx, bz] = VALLEY[k + 1];
    const l = Math.hypot(bx - ax, bz - az);
    for (let f = 0; f < l; f += 20) {
      const t = acc + f;
      const half = lakeHalf(t);
      if (half <= 0) continue;
      // (pulled in a little at the corners of the axis, so the banks never cross)
      const x = ax + ((bx - ax) * f) / l;
      const z = az + ((bz - az) * f) / l;
      const nx = -(bz - az) / l;
      const nz = (bx - ax) / l;
      L.push([x + nx * half, z + nz * half]);
      R.push([x - nx * half, z - nz * half]);
    }
    acc += l;
  }
  return [...L, ...R.reverse()];
};
/** The frozen lake: its ice's height and a point in its middle; \`onLake(x, z)\` is 1 on the ice, 0 off it. */
export const LAKE = { level: 1210 };

export const onLake = (x: number, z: number) => {
  const v = valleyFrame(x, z);
  const half = lakeHalf(v.t);
  return half > 0 ? 1 - smoothstep(half - 10, half, v.a) : 0;
};


/** The race furniture and the buildings round the line (see snow.ts); the course's own scenery is whiteRidge2Scene.ts. */
const buildSnow = (): SnowSpec => ({
  // (no boulders on the Face: it is all snow)
  boulders: [],
  avoid: (x, z) => onLake(x, z) > 0,
  face: [faceFrom, faceTo],
  outcrops: false,
  bridge: SNOW_SPANS.bridge,
  ramps: Object.entries(J)
    .filter(([k, j]) => j.built && !SNOW_JIBS.some((x) => x.jump === J[k]) && !ROOFS.some((r) => r.key === k))
    .map(([, j]) => ({ jump: j, kind: 'snow' as const })),
  terrace: J.terrace,
  // Down the steps the walls are the edges.
  // Down the steps the walls are the edges; in the superpipe its copings are.
  // (and over the roofs: the houses are the edges)
  // (and through the mid-station's hall: its wall and the platform's railing)
  unnetted: (s) => (s >= STAIRS[0].s - 1 && s <= STAIRS[0].s + STAIRS[0].steps * STAIRS[0].tread + 1) || (s >= HALL[0] - 0.5 && s <= HALL[1] + 0.5),
  // (no B-nets: the red race nets only)
  bnets: [],
});

let cached: { track: CourseData; terrain: DemData; lifts: GondolaData; snow: SnowSpec } | null = null;

/** The terrain baked ahead (whiteRidge2Baked.ts), to use in place of building it while it is for this line. */
let baked: { track: string; dem: DemData } | null = null;
export const setBakedTerrain = (b: { track: string; dem: DemData }) => {
  baked = b;
};

export const whiteRidgeCourse = () => {
  if (!cached) {
    const track = buildPhysicsTrack();
    // (the valley and the lake are laid out by the line, for the terrain and for the scene alike: baked or not)
    anchorValley(track);
    const terrain = baked && baked.track === trackKey(track) ? baked.dem : buildTerrain(track);
    cached = { track, terrain, lifts: buildLifts(track), snow: buildSnow() };
  }
  return cached;
};

/** The terrain worked out afresh, not baked: for the bake script. */
export const buildWhiteRidgeTerrain = () => buildTerrain(whiteRidgeCourse().track);
`;export{e as default};
