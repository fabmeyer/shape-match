import type { ControlNet } from './controlNet.ts';
import { findSpan } from './nurbs.ts';

const MARGIN = 30; // space around the square for the labels, in CSS pixels
const PINK_PX = 8;  // a press this close to the pink dot drags it
const DOT_PX = 7;   // a click this close to a control point's dot selects it

// where control point i sits in the parameter space: the Greville abscissa, the average of the inner knots of its
// basis function N_i,p (for degree 0 the middle of its knot span)
export function greville(knots: number[], degree: number, i: number): number {
  if (degree === 0) return (knots[i] + knots[i + 1]) / 2;
  let sum = 0;
  for (let k = i + 1; k <= i + degree; k++) sum += knots[k];
  return sum / degree;
}

// every control point P(i, j) at (ξ_i, η_j): the same grid as the control net; index = j * countU + i
export function controlDots(net: ControlNet): { index: number; u: number; v: number }[] {
  const us = Array.from({ length: net.countU }, (_, i) => greville(net.knotsU, net.p, i));
  const vs = Array.from({ length: net.countV }, (_, j) => greville(net.knotsV, net.q, j));
  const dots: { index: number; u: number; v: number }[] = [];
  for (let j = 0; j < net.countV; j++) for (let i = 0; i < net.countU; i++) dots.push({ index: j * net.countU + i, u: us[i], v: vs[j] });
  return dots;
}

// the dot nearest to (u, v) within radius (in parameter units), or undefined
export function pickDot(dots: { index: number; u: number; v: number }[], u: number, v: number, radius: number): number | undefined {
  let best: number | undefined, bestDistance = radius;
  for (const dot of dots) {
    const d = Math.hypot(dot.u - u, dot.v - v);
    if (d <= bestDistance) { best = dot.index; bestDistance = d; }
  }
  return best;
}

/**
 * 2D view of the parameter square [0, 1] x [0, 1]: knots as lines, the knot span
 * that contains the current (u, v) highlighted, and (u, v) as a draggable dot.
 * The control points are small dots at their Greville abscissae; a click on one selects it.
 * u runs to the right, v runs up
 */
export class ParamSpaceView {
  u = 0.5;
  v = 0.5;

  private canvas: HTMLCanvasElement;
  net: ControlNet; // replaced when a Level loads or the Layout changes
  marks: { u: number; v: number }[] = []; // the Surface points of Explore
  selected: Set<number> = new Set();      // selected control points (filled)
  highlight: number | undefined;          // the control point of the Explanation (yellow ring)
  region: { u0: number; u1: number; v0: number; v1: number } | undefined; // its region (outlined)
  onPick: (index: number, shift: boolean) => void = () => {};
  private onChange: () => void;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement, net: ControlNet, onChange: () => void) {
    this.canvas = canvas;
    this.net = net;
    this.onChange = onChange;

    canvas.addEventListener('pointerdown', (e) => {
      const { u, v } = this.mouseUV(e);
      const side = this.side();
      const nearPink = Math.hypot(u - this.u, v - this.v) * side <= PINK_PX;
      const dot = nearPink ? undefined : pickDot(controlDots(this.net), u, v, DOT_PX / side);
      if (dot !== undefined) {
        this.onPick(dot, e.shiftKey);
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.setFromMouse(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) this.setFromMouse(e);
    });
    const stop = () => { this.dragging = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  // side length of the square in CSS pixels
  private side(): number {
    return Math.min(this.canvas.clientWidth, this.canvas.clientHeight) - 2 * MARGIN;
  }

  private mouseUV(e: PointerEvent): { u: number; v: number } {
    const r = this.canvas.getBoundingClientRect();
    const side = this.side();
    return { u: (e.clientX - r.left - MARGIN) / side, v: 1 - (e.clientY - r.top - MARGIN) / side }; // canvas y runs down
  }

  private setFromMouse(e: PointerEvent) {
    const { u, v } = this.mouseUV(e);
    this.u = Math.min(1, Math.max(0, u));
    this.v = Math.min(1, Math.max(0, v));
    this.draw();
    this.onChange();
  }

  draw(): void {
    const canvas = this.canvas;
    if (canvas.clientWidth === 0) return; // panel is hidden
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    const { net } = this;
    const side = this.side();
    const x = (u: number) => MARGIN + u * side;
    const y = (v: number) => MARGIN + (1 - v) * side;

    // the knot span that contains (u, v)
    const spanU = findSpan(net.countU - 1, net.p, this.u, net.knotsU);
    const spanV = findSpan(net.countV - 1, net.q, this.v, net.knotsV);
    const u0 = net.knotsU[spanU], u1 = net.knotsU[spanU + 1];
    const v0 = net.knotsV[spanV], v1 = net.knotsV[spanV + 1];
    ctx.fillStyle = 'rgba(77, 230, 255, 0.18)';
    ctx.fillRect(x(u0), y(v1), x(u1) - x(u0), y(v0) - y(v1));

    // knot lines: a knot that appears several times is drawn thicker
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#9aa0aa';
    ctx.strokeStyle = '#6b7280';
    const label = (t: number) => (Number.isInteger(t) ? String(t) : t.toFixed(2));
    for (const [knot, count] of multiplicities(net.knotsU)) {
      ctx.lineWidth = Math.min(count, 4) * 0.75;
      ctx.beginPath();
      ctx.moveTo(x(knot), y(0));
      ctx.lineTo(x(knot), y(1));
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(label(knot), x(knot), y(0) + 14);
    }
    for (const [knot, count] of multiplicities(net.knotsV)) {
      ctx.lineWidth = Math.min(count, 4) * 0.75;
      ctx.beginPath();
      ctx.moveTo(x(0), y(knot));
      ctx.lineTo(x(1), y(knot));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(label(knot), x(0) - 6, y(knot) + 4);
    }
    ctx.fillStyle = '#e6e8ec';
    ctx.textAlign = 'center';
    ctx.fillText('u', x(0.5), y(0) + 27);
    ctx.fillText('v', x(0) - 22, y(0.5) + 4);

    // the region of the Explanation's control point, outlined like its hatching on the surface
    if (this.region) {
      const r = this.region;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#f2c94c';
      ctx.strokeRect(x(r.u0), y(r.v1), x(r.u1) - x(r.u0), y(r.v0) - y(r.v1));
      ctx.setLineDash([]);
    }

    // the control points: filled when selected, a cyan ring when they influence S(u, v), yellow for the Explanation
    const awakeU = spanU - net.p, awakeV = spanV - net.q;
    for (const dot of controlDots(net)) {
      const i = dot.index % net.countU, j = Math.floor(dot.index / net.countU);
      const selected = this.selected.has(dot.index);
      ctx.beginPath();
      ctx.arc(x(dot.u), y(dot.v), selected ? 3.5 : 2.5, 0, 2 * Math.PI);
      ctx.fillStyle = selected ? '#ffffff' : '#9aa0aa';
      ctx.fill();
      if (i >= awakeU && i <= spanU && j >= awakeV && j <= spanV) {
        ctx.beginPath();
        ctx.arc(x(dot.u), y(dot.v), 5, 0, 2 * Math.PI);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = '#4de6ff';
        ctx.stroke();
      }
      if (dot.index === this.highlight) {
        ctx.beginPath();
        ctx.arc(x(dot.u), y(dot.v), 7.5, 0, 2 * Math.PI);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#f2c94c';
        ctx.stroke();
      }
    }

    // the Surface points, same look as on the surface
    for (const m of this.marks) {
      ctx.beginPath();
      ctx.arc(x(m.u), y(m.v), 4, 0, 2 * Math.PI);
      ctx.fillStyle = '#f2f2ff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ff40bf';
      ctx.stroke();
    }

    // the current (u, v), same colour as the marker on the surface
    ctx.beginPath();
    ctx.arc(x(this.u), y(this.v), 6, 0, 2 * Math.PI);
    ctx.fillStyle = '#ff40bf';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
}

// distinct knot values with how often each appears
function multiplicities(knots: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const knot of knots) counts.set(knot, (counts.get(knot) ?? 0) + 1);
  return counts;
}
