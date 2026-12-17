// the Tutorial (GLOSSARY): the guided Level 1, in large lessons (a modal box over the Workbench) and hands-on
// steps (a small box beside the 3D view). A new player must finish it, a Hand-in of Level 1 that Passed, before
// the Board opens (game.ts); players who already solved a Level are only offered it and may skip it
import { setTextWithSubscripts } from './mathText.ts';
import { basisFuns, findSpan } from './nurbs.ts';
import { PartitionView } from './partition.ts';
import type { ProgressStorage } from './progress.ts';

export type TutorialAction = 'rotate' | 'select' | 'move' | 'select-several' | 'uv' | 'explain' | 'hand-in';
type Visual = 'weight' | 'basis' | 'crease';
type Tab = 'task' | 'shape' | 'explore';

export interface TutorialStep {
  title: string;
  text: string;
  lesson?: boolean;  // a theory lesson: large and modal; the others are done on the Workbench
  action?: TutorialAction;
  visual?: Visual;
  formula?: string;  // MathML, shown below the text (FORMULAS)
  tab?: Tab;         // the side panel tab the step talks about
}

// the lessons' formulas in MathML, written like the Formulas panel (index.html), so Chrome typesets them
const mo = (op: string) => `<mo>${op}</mo>`;
const idx = (...names: string[]) => `<mrow>${names.map((n) => `<mi>${n}</mi>`).join('<mo>,</mo>')}</mrow>`;
const sub = (base: string, ...names: string[]) => `<msub><mi>${base}</mi>${idx(...names)}</msub>`;
const args = (...names: string[]) => `<mo stretchy="false">(</mo>${names.map((n) => `<mi>${n}</mi>`).join('<mo>,</mo>')}<mo stretchy="false">)</mo>`;
const sum = (...names: string[]) => `<munder><mo>∑</mo>${idx(...names)}</munder>`;
const gap = '<mspace width="0.2em"></mspace>';
const math = (body: string) => `<math display="block">${body}</math>`;

export const FORMULAS = {
  surface: math(`<mi>S</mi>${args('u', 'v')}${mo('=')}${sum('i', 'j')}${sub('R', 'i', 'j')}${args('u', 'v')}${gap}${sub('P', 'i', 'j')}`
    + `<mo separator="true">,</mo><mspace width="1.5em"></mspace><mtext>with</mtext><mspace width="0.6em"></mspace>`
    + `${sum('i', 'j')}${sub('R', 'i', 'j')}${args('u', 'v')}${mo('=')}<mn>1</mn>`),
  share: math(`${sub('R', 'i', 'j')}${args('u', 'v')}${mo('=')}<mfrac>`
    + `<mrow>${sub('N', 'i')}${args('u')}${gap}${sub('N', 'j')}${args('v')}${gap}${sub('w', 'i', 'j')}</mrow>`
    + `<mrow>${sum('k', 'l')}${sub('N', 'k')}${args('u')}${gap}${sub('N', 'l')}${args('v')}${gap}${sub('w', 'k', 'l')}</mrow>`
    + '</mfrac>'),
};

export const STEPS: TutorialStep[] = [
  { lesson: true, title: 'Welcome to Shape Match', text: 'Your job: shape the violet surface until it matches the orange target. This guided Level 1 teaches you the controls and the maths behind them, step by step. It is a real Level, so your edits count. Finish it with a hand-in that earns at least one Star, and the Board with all the other Levels opens.' },
  { title: 'Rotate the view', text: 'Drag on an empty spot of the 3D view to see both surfaces from another angle. Right-drag or Ctrl+drag moves the view, scrolling zooms.', action: 'rotate' },
  { title: 'Select a control point', text: 'Click one of the small points around the violet surface. A click on an empty spot clears the selection again.', action: 'select' },
  { title: 'Move a point', text: 'Drag one of the coloured arrows at the selected point (red x, green y, blue z). The surface follows, but only near the point.', action: 'move' },
  { title: 'Select several points', text: 'Hold Shift and click more points, or hold Shift and drag a rectangle around them. The arrows then move the whole group. Points on top of each other are picked together with a rectangle.', action: 'select-several' },
  {
    lesson: true, title: 'A surface from a square', formula: FORMULAS.surface,
    text: 'A NURBS surface (non-uniform rational B-spline) is a map from a square of parameters (u, v), each from 0 to 1, to points in space. Every surface point S(u, v) is a weighted average of the control points P_ij: each point gets a share R_ij(u, v), and the shares always add up to 1. That is why the surface stays close to its control points, and why moving one point pulls the surface towards it.',
  },
  {
    lesson: true, visual: 'basis', title: 'Basis functions and partition of unity', formula: FORMULAS.share,
    text: 'The shares come from basis functions: one curve N_i(u) per column of control points, one N_j(v) per row. These are the 6 cubic basis functions of Level 1 in u. Drag in the plot: at every u only 4 of them (the degree + 1) are not 0, and their values add up to exactly 1. This is the partition of unity. Outside its few knot spans a basis function is 0, so its control point has no influence there: local support.',
  },
  { tab: 'explore', title: 'Try it: what makes up S(u, v)', text: 'This is the Explore tab. Drag the pink dot in the Parameter space: the pink dot on your surface follows. The list "What makes up S(u, v)" shows the control points that reach it and their shares R; they always add up to 1.', action: 'uv' },
  { tab: 'shape', title: 'Local support', text: 'Select one control point. The cyan region on your surface (Show → Influence) is where it acts, strongest where it pulls hardest; outside it nothing changes when you move the point. The Shape tab gives its region in (u, v).', action: 'select' },
  { lesson: true, visual: 'weight', title: 'Weights', text: 'Every control point also has a weight w (1 by default). A larger weight gives the point a larger share, so the surface is pulled towards it; a smaller one lets the surface pull away. Only with weights can a NURBS be exactly round, like a circle or a ball. Try it on this curve; it does not change your Level.' },
  { lesson: true, title: 'Degree and knots', text: 'The degree says how many control points are blended at once (degree + 1 in each direction) and how smooth the surface is: degree 1 gives straight pieces with corners, degree 3 is smooth. The knots split the parameter square into spans; where the knots are, one span ends and the next begins. The lines in the Parameter space are the knots.' },
  { lesson: true, visual: 'crease', title: 'Knot insertion and creases', text: 'Inserting a knot splits a span: you get one more control point (a row or column on a surface), and the shape stays exactly the same. Insert the same knot again, up to the degree, and the curve passes through a control point there. Move that point and you get a sharp crease. Try it: insert the knot up to three times, then move the point.' },
  { lesson: true, title: 'How your shape is measured', text: 'At the hand-in, both surfaces are sampled densely. First your surface is turned and moved, never scaled, to fit the target best (the best fit). Then, for each sample, the distance to the nearest point of the other surface is measured, in both directions. Their RMS, divided by the target\'s size, is the shape distance. Within the Level\'s tolerance you get 3 Stars, within 3 times it 2 Stars, within 10 times it 1 Star: a Pass. The Match shows the same as a percentage, 100 % at the tolerance.' },
  { tab: 'task', title: 'Read the Match', text: 'The Match meter and the Stars in the Task tab update while you edit. The heatmap colours your surface by its distance to the target: your colour where it fits, yellow to red where it is further off.' },
  { tab: 'task', title: 'Ask for an explanation', text: 'Press "💡 Explain the next step". It finds the one change to a control point that lowers the shape distance most, shows it on your surface and explains why it helps. It never costs Stars. Then make the change yourself.', action: 'explain' },
  { tab: 'task', title: 'Hand in', text: 'Keep shaping until the Match meter reaches at least one Star, then press Hand in. A Pass finishes the tutorial and opens the Board.', action: 'hand-in' },
];

export class TutorialFlow {
  index = 0;
  private completed = new Set<number>();

  get step(): TutorialStep { return STEPS[this.index]; }
  get count(): number { return STEPS.length; }
  get canNext(): boolean { return !this.step.action || this.completed.has(this.index); }

  next(): void {
    if (this.canNext && this.index < STEPS.length - 1) this.index++;
  }

  back(): void {
    if (this.index > 0) this.index--;
  }

  // the Hand-in step only ends with a Hand-in that Passed (Tutorial.handedIn)
  action(action: TutorialAction): boolean {
    if (this.step.action !== action) return false;
    this.completed.add(this.index);
    if (action !== 'hand-in') this.next();
    return true;
  }
}

// v2: the longer, mandatory tutorial; everyone is offered it once more (v1 was 'shape-match/tutorial/v1' = 'seen')
export const TUTORIAL_STORAGE_KEY = 'shape-match/tutorial/v2';
export const TUTORIAL_DONE = 'done';

// the cubic basis of Level 1 in u (6 control points), for the basis lesson
const BASIS = { count: 6, degree: 3, knots: [0, 0, 0, 0, 1 / 3, 2 / 3, 1, 1, 1, 1] };

// the crease lesson: a cubic curve with one interior knot at 0.5, in the coordinates of its SVG (200 × 130)
export interface Curve { degree: number; knots: number[]; points: [number, number][] }
export const CREASE_START: Curve = {
  degree: 3, knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1],
  points: [[15, 110], [50, 30], [100, 70], [150, 30], [185, 110]],
};

export function curvePoint(c: Curve, t: number): [number, number] {
  const span = findSpan(c.points.length - 1, c.degree, t, c.knots);
  const N = basisFuns(span, t, c.degree, c.knots);
  let x = 0, y = 0;
  for (let k = 0; k <= c.degree; k++) {
    const [px, py] = c.points[span - c.degree + k];
    x += N[k] * px;
    y += N[k] * py;
  }
  return [x, y];
}

// Boehm's knot insertion for a curve: one more control point, the same shape
export function insertCurveKnot(c: Curve, t: number): Curve {
  const p = c.degree, U = c.knots;
  const span = findSpan(c.points.length - 1, p, t, U);
  const points: [number, number][] = [];
  for (let i = 0; i <= c.points.length; i++) {
    if (i <= span - p) points.push(c.points[i]);
    else if (i > span) points.push(c.points[i - 1]);
    else {
      const a = (t - U[i]) / (U[i + p] - U[i]);
      const [x0, y0] = c.points[i - 1], [x1, y1] = c.points[i];
      points.push([(1 - a) * x0 + a * x1, (1 - a) * y0 + a * y1]);
    }
  }
  return { degree: p, knots: [...U.slice(0, span + 1), t, ...U.slice(span + 1)], points };
}

// the control point that pulls hardest at t (with the knot repeated up to the degree, the one on the curve)
export function strongestPoint(c: Curve, t: number): number {
  const span = findSpan(c.points.length - 1, c.degree, t, c.knots);
  const N = basisFuns(span, t, c.degree, c.knots);
  return span - c.degree + N.indexOf(Math.max(...N));
}

const MAX_INSERTIONS = 2; // the knot 0.5 is in the curve once; twice more makes it as often as the degree

export class Tutorial {
  private flow = new TutorialFlow();
  private done = false;
  private active = false;
  private paused = false;
  private required = false;
  private note = '';
  private weightHigh = false;
  private crease: Curve = CREASE_START;
  private creaseMoved = false;
  private basis?: PartitionView;
  private root = document.getElementById('tutorial') as HTMLElement;
  private backdrop = document.getElementById('tutorialBackdrop');
  private progress = document.getElementById('tutorialProgress') as HTMLElement;
  private title = document.getElementById('tutorialTitle') as HTMLElement;
  private text = document.getElementById('tutorialText') as HTMLElement;
  private formula = document.getElementById('tutorialFormula');
  private noteText = document.getElementById('tutorialNote');
  private weight = document.getElementById('tutorialWeight') as HTMLElement;
  private curve = document.querySelector<SVGPathElement>('#tutorialCurve')!;
  private weightButton = document.getElementById('tutorialWeightButton') as HTMLButtonElement;
  private basisBox = document.getElementById('tutorialBasis');
  private creaseBox = document.getElementById('tutorialCrease');
  private backButton = document.getElementById('tutorialBack') as HTMLButtonElement;
  private nextButton = document.getElementById('tutorialNext') as HTMLButtonElement;
  private skipButton = document.getElementById('tutorialSkip') as HTMLButtonElement;

  constructor(
    private storage: ProgressStorage | null,
    private onStorageError: () => void,
    private onStep: (step: TutorialStep) => void = () => {},
  ) {
    this.done = this.read();
    this.backButton.addEventListener('click', () => { this.flow.back(); this.render(); });
    this.nextButton.addEventListener('click', () => { this.flow.next(); this.render(); });
    this.skipButton.addEventListener('click', () => { if (!this.required) this.finish(); });
    this.weightButton.addEventListener('click', () => {
      this.weightHigh = !this.weightHigh;
      this.renderWeight();
    });
    document.getElementById('tutorialInsert')?.addEventListener('click', () => {
      if (this.crease.points.length - CREASE_START.points.length < MAX_INSERTIONS) this.crease = insertCurveKnot(this.crease, 0.5);
      this.renderCrease();
    });
    document.getElementById('tutorialMovePoint')?.addEventListener('click', () => {
      this.creaseMoved = !this.creaseMoved;
      this.renderCrease();
    });
    document.getElementById('tutorialCreaseReset')?.addEventListener('click', () => {
      this.crease = CREASE_START;
      this.creaseMoved = false;
      this.renderCrease();
    });
  }

  private read(): boolean {
    if (!this.storage) {
      this.onStorageError();
      return false;
    }
    try {
      return this.storage.getItem(TUTORIAL_STORAGE_KEY) === TUTORIAL_DONE;
    } catch {
      this.onStorageError();
      return false;
    }
  }

  // finished once: a Hand-in of the tutorial that Passed, or skipped by a player who had already solved a Level
  get finished(): boolean { return this.done; }
  get running(): boolean { return this.active; }

  reloadProgress(): void {
    this.done = this.done || this.read();
  }

  // required: a new player, who cannot skip it
  start(required: boolean): void {
    this.flow = new TutorialFlow();
    this.active = true;
    this.paused = false;
    this.required = required;
    this.note = '';
    this.weightHigh = false;
    this.crease = CREASE_START;
    this.creaseMoved = false;
    this.render();
  }

  // a game screen is in front: the tutorial waits behind it, at the same step
  pause(): void {
    this.paused = true;
    this.hide();
  }

  resume(): void {
    if (!this.active) return;
    this.paused = false;
    this.render();
  }

  // the tutorial's Level was left for another one
  stop(): void {
    this.active = false;
    this.hide();
  }

  action(action: TutorialAction): void {
    if (!this.active || this.paused || !this.flow.action(action)) return;
    this.note = '';
    this.render();
  }

  // a Hand-in of the tutorial's Level: a Pass finishes it, otherwise it waits for the next one
  handedIn(passed: boolean): void {
    if (!this.active) return;
    if (passed) {
      this.finish();
      return;
    }
    while (this.flow.step.action !== 'hand-in' && this.flow.canNext) this.flow.next();
    this.note = 'Not passed yet: the Match needs at least one Star. Press Explain for the most useful next change, then hand in again.';
  }

  // the Board was asked for while the tutorial is still required
  boardLocked(): void {
    this.note = 'Finish the tutorial first: a hand-in of this Level with at least one Star opens the Board.';
    this.render();
  }

  private finish(): void {
    this.done = true;
    if (this.storage) {
      try {
        this.storage.setItem(TUTORIAL_STORAGE_KEY, TUTORIAL_DONE);
      } catch {
        this.onStorageError();
      }
    } else {
      this.onStorageError();
    }
    this.stop();
  }

  private hide(): void {
    this.root.hidden = true;
    if (this.backdrop) this.backdrop.hidden = true;
  }

  private render(): void {
    if (!this.active || this.paused) return;
    const step = this.flow.step;
    this.root.hidden = false;
    this.root.classList.toggle('lesson', !!step.lesson);
    this.root.setAttribute('aria-modal', String(!!step.lesson));
    this.root.setAttribute('role', step.lesson ? 'dialog' : 'region');
    if (this.backdrop) this.backdrop.hidden = !step.lesson;
    this.progress.textContent = `Tutorial ${this.flow.index + 1} / ${this.flow.count}${step.lesson ? ' · Lesson' : ' · Your turn'}`;
    this.title.textContent = step.title;
    setTextWithSubscripts(this.text, step.text);
    if (this.formula) {
      this.formula.hidden = !step.formula;
      this.formula.innerHTML = step.formula ?? ''; // fixed MathML from FORMULAS, never user input
    }
    if (this.noteText) {
      this.noteText.hidden = !this.note;
      this.noteText.textContent = this.note;
    }
    this.weight.hidden = step.visual !== 'weight';
    if (this.basisBox) this.basisBox.hidden = step.visual !== 'basis';
    if (this.creaseBox) this.creaseBox.hidden = step.visual !== 'crease';
    this.backButton.disabled = this.flow.index === 0;
    this.nextButton.disabled = !this.flow.canNext;
    this.nextButton.hidden = step.action === 'hand-in';
    this.skipButton.hidden = this.required;
    if (step.visual === 'weight') this.renderWeight();
    if (step.visual === 'basis') this.renderBasis();
    if (step.visual === 'crease') this.renderCrease();
    this.onStep(step);
    if (step.lesson) this.nextButton.focus({ preventScroll: true });
  }

  private renderWeight(): void {
    const w = this.weightHigh ? 3 : 1;
    const points: string[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = (1 - t) ** 2, b = 2 * t * (1 - t) * w, c = t ** 2;
      const denominator = a + b + c;
      const x = (20 * a + 100 * b + 180 * c) / denominator;
      const y = (110 * a + 20 * b + 110 * c) / denominator;
      points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    this.curve.setAttribute('d', points.join(' '));
    this.weightButton.textContent = this.weightHigh ? 'Restore weight' : 'Increase weight';
  }

  // the Explore tab's partition plot, reused for Level 1's basis in u
  private renderBasis(): void {
    const canvas = document.getElementById('tutorialBasisPlot') as HTMLCanvasElement | null;
    const readout = document.getElementById('tutorialBasisSum');
    if (!canvas) return;
    const update = (t: number) => {
      const span = findSpan(BASIS.count - 1, BASIS.degree, t, BASIS.knots);
      const N = basisFuns(span, t, BASIS.degree, BASIS.knots);
      const terms = N.map((n, k) => `N${span - BASIS.degree + k} = ${n.toFixed(2)}`).join(', ');
      if (readout) readout.textContent = `u = ${t.toFixed(2)}: ${terms}; sum = ${N.reduce((s, n) => s + n, 0).toFixed(3)}`;
      this.basis?.draw();
    };
    this.basis ??= new PartitionView(canvas, 'u', BASIS.count, BASIS.degree, BASIS.knots, update);
    update(this.basis.t);
  }

  private renderCrease(): void {
    const path = document.getElementById('tutorialCreaseCurve');
    const polygon = document.getElementById('tutorialCreasePolygon');
    const dots = document.getElementById('tutorialCreasePoints');
    const status = document.getElementById('tutorialCreaseStatus');
    if (!path || !polygon || !dots) return;
    let c = this.crease;
    const moved = this.creaseMoved ? strongestPoint(c, 0.5) : -1;
    if (moved >= 0) c = { ...c, points: c.points.map(([x, y], k): [number, number] => (k === moved ? [x, y - 45] : [x, y])) };
    const samples: string[] = [];
    for (let i = 0; i <= 120; i++) {
      const [x, y] = curvePoint(c, i / 120);
      samples.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    path.setAttribute('d', samples.join(' '));
    polygon.setAttribute('points', c.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
    dots.replaceChildren(...c.points.map(([x, y], k) => {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', x.toFixed(1));
      dot.setAttribute('cy', y.toFixed(1));
      dot.setAttribute('r', k === moved ? '5' : '3.5');
      dot.setAttribute('fill', k === moved ? '#f2a62e' : '#fff');
      return dot;
    }));
    const times = this.crease.knots.filter((k) => k === 0.5).length;
    const insert = document.getElementById('tutorialInsert') as HTMLButtonElement | null;
    if (insert) insert.disabled = times >= this.crease.degree;
    const move = document.getElementById('tutorialMovePoint');
    if (move) move.textContent = this.creaseMoved ? 'Put the point back' : 'Move the point at u = 0.5';
    if (status) {
      status.textContent = `Knot 0.5 ${times === 1 ? 'once' : `${times} times`}, ${this.crease.points.length} control points. `
        + (times >= this.crease.degree
          ? (this.creaseMoved ? 'A sharp crease: the curve has a corner at the point.' : 'The curve passes through a control point; the shape is still the same.')
          : (this.creaseMoved ? 'A smooth bump: the knot is not repeated often enough for a corner.' : 'The shape stays the same with every insertion.'));
    }
  }
}
