import type { ProgressStorage } from './progress.ts';

type TutorialAction = 'rotate' | 'select' | 'move' | 'select-several' | 'hand-in';

const STEPS: { title: string; text: string; action?: TutorialAction; weight?: boolean }[] = [
  { title: 'Welcome to Shape Match', text: 'Shape the violet Learner surface to match the orange Target. This guided Level is a real Level: your edits and Hand-in count.' },
  { title: 'Rotate the view', text: 'Drag on an empty spot of the 3D view to see both surfaces from another angle. Drag with the right mouse button to move the view, and scroll to zoom.', action: 'rotate' },
  { title: 'Select a control point', text: 'Click one of the points around the violet surface. A click on an empty spot clears the selection again.', action: 'select' },
  { title: 'Move a point', text: 'Drag one of the coloured arrows at the selected point. Moving a control point changes the nearby surface.', action: 'move' },
  { title: 'Select several points', text: 'Hold Shift and click more points, or hold Shift and drag a rectangle around them. The arrows then move the whole group. Points that lie on top of each other, like the tip of a leaf or a corner seen from Top, Front or Side, are picked together with a rectangle.', action: 'select-several' },
  { title: 'Read the Match', text: 'The Match meter and Stars update as you edit. A higher Match means the surface is closer to the Target.' },
  { title: 'What is a NURBS surface?', text: 'NURBS stands for non-uniform rational B-spline. Control points guide a smooth surface; each point usually influences only a local region.' },
  { title: 'Weights', text: 'A larger weight pulls the surface toward its control point. Try it on this separate curve illustration; it does not change your Level.', weight: true },
  { title: 'Knots and degree', text: 'Knots divide the surface into regions, and degree determines how its control points are blended. Together they affect the shape and smoothness.' },
  { title: 'Hand in', text: 'Keep shaping, then choose Hand in to check your surface. You can hand in even before it earns a Star.', action: 'hand-in' },
];

export class TutorialFlow {
  index = 0;
  private completed = new Set<number>();

  get step(): (typeof STEPS)[number] { return STEPS[this.index]; }
  get count(): number { return STEPS.length; }
  get canNext(): boolean { return !this.step.action || this.completed.has(this.index); }

  next(): void {
    if (this.canNext && this.index < STEPS.length - 1) this.index++;
  }

  back(): void {
    if (this.index > 0) this.index--;
  }

  action(action: TutorialAction): boolean {
    if (this.step.action !== action) return false;
    this.completed.add(this.index);
    if (action !== 'hand-in') this.next();
    return true;
  }
}

export const TUTORIAL_STORAGE_KEY = 'shape-match/tutorial/v1';

export class Tutorial {
  private flow = new TutorialFlow();
  private seen = false;
  private active = false;
  private weightHigh = false;
  private root = document.getElementById('tutorial') as HTMLElement;
  private progress = document.getElementById('tutorialProgress') as HTMLElement;
  private title = document.getElementById('tutorialTitle') as HTMLElement;
  private text = document.getElementById('tutorialText') as HTMLElement;
  private weight = document.getElementById('tutorialWeight') as HTMLElement;
  private curve = document.querySelector<SVGPathElement>('#tutorialCurve')!;
  private weightButton = document.getElementById('tutorialWeightButton') as HTMLButtonElement;
  private backButton = document.getElementById('tutorialBack') as HTMLButtonElement;
  private nextButton = document.getElementById('tutorialNext') as HTMLButtonElement;

  constructor(private storage: ProgressStorage | null, private onStorageError: () => void) {
    if (storage) {
      try {
        this.seen = storage.getItem(TUTORIAL_STORAGE_KEY) === 'seen';
      } catch {
        this.onStorageError();
      }
    } else {
      this.onStorageError();
    }
    this.backButton.addEventListener('click', () => { this.flow.back(); this.render(); });
    this.nextButton.addEventListener('click', () => { this.flow.next(); this.render(); });
    document.getElementById('tutorialSkip')!.addEventListener('click', () => this.finish());
    this.weightButton.addEventListener('click', () => {
      this.weightHigh = !this.weightHigh;
      this.renderWeight();
    });
  }

  shouldOffer(): boolean { return !this.seen; }

  reloadProgress(): void {
    try { this.seen = this.seen || this.storage?.getItem(TUTORIAL_STORAGE_KEY) === 'seen'; }
    catch { this.onStorageError(); }
  }

  start(): void {
    this.flow = new TutorialFlow();
    this.active = true;
    this.weightHigh = false;
    this.root.hidden = false;
    this.render();
  }

  dismiss(): void {
    this.active = false;
    this.root.hidden = true;
  }

  action(action: TutorialAction): void {
    if (!this.active || !this.flow.action(action)) return;
    if (action === 'hand-in') this.finish();
    else this.render();
  }

  private finish(): void {
    this.seen = true;
    if (this.storage) {
      try {
        this.storage.setItem(TUTORIAL_STORAGE_KEY, 'seen');
      } catch {
        this.onStorageError();
      }
    } else {
      this.onStorageError();
    }
    this.dismiss();
  }

  private render(): void {
    const step = this.flow.step;
    this.progress.textContent = `Tutorial ${this.flow.index + 1} / ${this.flow.count}`;
    this.title.textContent = step.title;
    this.text.textContent = step.text;
    this.weight.hidden = !step.weight;
    this.backButton.disabled = this.flow.index === 0;
    this.nextButton.disabled = !this.flow.canNext;
    this.nextButton.hidden = step.action === 'hand-in';
    if (step.weight) this.renderWeight();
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
}
