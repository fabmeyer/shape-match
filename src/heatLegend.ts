// Heatmap legend: explains the colours of fs_heat (surface.wgsl) next to the 3D view.
// The heatmap maps a distance d to t = log(d / cold) / log(hot / cold), clamped to 0 … 1:
//   t = 0   the surface colour (within the Tolerance τ, "fits")
//   t = 0.5 yellow
//   t = 1   red (the 1★ limit and beyond)
// The legend bar uses the same t, so a mark at the 2★ limit sits where that distance turns its colour.
// Pure functions first (tested in heatLegend.test.ts), then the small DOM part.

// the Learner's surface colour: violet, so it stands apart from the blue z arrow and the orange Target
// (main.ts uses it for the surface and the Hand-in burst; the heatmap's "fits" colour is the same)
export const LEARNER_COLOUR: [number, number, number] = [0.58, 0.47, 0.78];

// the colours of heatColor() in surface.wgsl, unlit (the 3D view adds lighting on top)
export const HEAT_COLOURS = {
  fits: LEARNER_COLOUR,
  yellow: [0.98, 0.82, 0.25],
  red: [0.92, 0.22, 0.18],
} as const;

// the heatmap scale in world units (grader.ts, Measurement['heat'])
export interface HeatScale {
  cold: number;    // τ: up to here the surface keeps its colour
  twoStar: number; // the 2★ limit
  hot: number;     // the 1★ limit: full red from here on
}

// where a distance sits on the legend bar, 0 … 1 (the same log scale as fs_heat)
export function heatPosition(d: number, scale: HeatScale): number {
  if (!(scale.hot > scale.cold) || !(scale.cold > 0)) return 0;
  const t = Math.log(Math.max(d, scale.cold) / scale.cold) / Math.log(scale.hot / scale.cold);
  return Math.min(1, Math.max(0, t));
}

// a distance as a percentage of the Target's size (its bounding-box diagonal), as the grader reports it
export function percentOfSize(d: number, diagonal: number): string {
  const p = (100 * d) / diagonal;
  return `${p < 1 ? p.toFixed(2) : p.toFixed(1)} %`;
}

export interface LegendLabels {
  fits: string;                                 // "within 0.20 %"
  marks: { position: number; text: string }[]; // ticks under the bar: where 2★ and 1★ end (short, so they never overlap)
  limits: string;                               // the same limits in numbers: "★★ up to 0.60 %, ★ up to 2.0 %"
}

export function legendLabels(scale: HeatScale, diagonal: number): LegendLabels {
  return {
    fits: `within ${percentOfSize(scale.cold, diagonal)}`,
    marks: [
      { position: heatPosition(scale.twoStar, scale), text: '★★' },
      { position: 1, text: '★' },
    ],
    limits: `★★ up to ${percentOfSize(scale.twoStar, diagonal)}, ★ up to ${percentOfSize(scale.hot, diagonal)}`,
  };
}

const css = (c: readonly number[]) => `rgb(${c.map((x) => Math.round(255 * x)).join(', ')})`;

// ---------------------------------------------------------
// DOM: fills #heatLegend (index.html) and decides when it is visible
// ---------------------------------------------------------

export class HeatLegend {
  private root: HTMLElement;
  private fits: HTMLElement;
  private marks: HTMLElement;
  private limits: HTMLElement;
  private heatmapOn = true;
  private legendOn = true;
  private scaleKnown = false;
  private last = '';
  private legendHeight = 130; // measured while shown; used to decide whether it fits above the tutorial box
  private info: HTMLButtonElement;
  private explain: HTMLElement;
  onClose?: () => void; // the close button: main.ts switches the legend off in the Show menu

  constructor(root: HTMLElement) {
    this.root = root;
    this.fits = root.querySelector('.heat-legend-fits-text')!;
    this.marks = root.querySelector('.heat-legend-marks')!;
    this.limits = root.querySelector('.heat-legend-limits')!;
    root.querySelector<HTMLElement>('.heat-legend-swatch')!.style.background = css(HEAT_COLOURS.fits);
    root.querySelector<HTMLElement>('.heat-legend-bar')!.style.background =
      `linear-gradient(to right, ${css(HEAT_COLOURS.fits)}, ${css(HEAT_COLOURS.yellow)} 50%, ${css(HEAT_COLOURS.red)})`;
    root.querySelector('.heat-legend-close')!.addEventListener('click', () => this.onClose?.());

    // the (i) button: a short explanation of the distance, beside the legend
    this.info = root.querySelector<HTMLButtonElement>('.heat-legend-info')!;
    this.explain = root.querySelector<HTMLElement>('.heat-legend-explain')!;
    this.info.addEventListener('click', () => this.setExplain(this.info.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.setExplain(false); });
    // a click anywhere else closes it (the 3D view keeps working: the click still goes through)
    document.addEventListener('pointerdown', (e) => {
      if (!this.explain.hidden && !root.contains(e.target as Node)) this.setExplain(false);
    });
    this.update();
  }

  // a new scale with every measurement (it changes only with the Level or the grid, so the DOM rarely changes)
  setScale(scale: HeatScale | undefined, diagonal: number): void {
    this.scaleKnown = scale !== undefined;
    if (scale) {
      const labels = legendLabels(scale, diagonal);
      const key = JSON.stringify(labels);
      if (key !== this.last) {
        this.last = key;
        this.fits.textContent = labels.fits;
        this.limits.textContent = labels.limits;
        this.marks.replaceChildren(...labels.marks.map((m) => {
          const span = document.createElement('span');
          span.textContent = m.text;
          span.style.left = `${100 * m.position}%`;
          if (m.position === 1) span.classList.add('last');
          return span;
        }));
      }
    }
    this.update();
  }

  // Placement: the legend sits in the lower left of the 3D view. Boxes that also live down there (the tutorial,
  // the account bar; looked up by id, so they may appear later) push it up: its bottom goes above the highest of
  // them. Its explanation opens to the right with the same bottom, so it stays above them too. If the legend no
  // longer fits between them and the toolbar, it is hidden (.crowded) until there is room again.
  keepClear(ids: string[], toolbar: HTMLElement): void {
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; this.place(ids, toolbar); });
    };
    const resize = new ResizeObserver(schedule);
    const watched = new Set<Element>();
    const watch = () => {
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && !watched.has(el)) { watched.add(el); resize.observe(el); }
      }
    };
    // a box appears, disappears or is shown or hidden: place again
    new MutationObserver(() => { watch(); schedule(); })
      .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    resize.observe(toolbar);
    window.addEventListener('resize', schedule);
    watch();
    schedule();
  }

  private place(ids: string[], toolbar: HTMLElement): void {
    const margin = 12;
    let bottom = 16;
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el || el.hidden || el.getClientRects().length === 0) continue;
      bottom = Math.max(bottom, window.innerHeight - el.getBoundingClientRect().top + margin);
    }
    const room = window.innerHeight - bottom - toolbar.getBoundingClientRect().bottom - margin;
    this.root.style.setProperty('--legend-bottom', `${Math.round(bottom)}px`);
    this.root.style.setProperty('--legend-room', `${Math.max(0, Math.floor(room))}px`);
    if (!this.root.hidden && !this.root.classList.contains('crowded')) this.legendHeight = this.root.offsetHeight;
    const crowded = room < this.legendHeight;
    this.root.classList.toggle('crowded', crowded);
    if (crowded) this.setExplain(false);
  }

  set heatmap(on: boolean) { this.heatmapOn = on; this.update(); }
  set enabled(on: boolean) { this.legendOn = on; this.update(); }

  private setExplain(open: boolean): void {
    this.explain.hidden = !open;
    this.info.setAttribute('aria-expanded', String(open));
  }

  private update(): void {
    this.root.hidden = !(this.heatmapOn && this.legendOn && this.scaleKnown);
    // switched off: close the explanation too. While a Level calibrates (scale unknown for a moment),
    // the legend hides but the explanation stays open for when it comes back
    if (!(this.heatmapOn && this.legendOn)) this.setExplain(false);
  }
}
