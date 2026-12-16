import { isMoveGesture, type ArcballCamera } from './arcball.ts';
import type { ControlNet, Point3 } from './controlNet.ts';
import {
  alongAxis, ARROW_LENGTH, CLICK_PX, mouseRay, pickArrow, PICK_RADIUS_PX, toScreen, type Gizmo, type OtherTool,
} from './pointDrag.ts';
import { pickSurface, solvePositions, solveWeights, surfacePoint, type Handle, type SolveResult, type UV } from './surfacePoints.ts';

export const MAX_SURFACE_POINTS = 8;

export interface SurfaceDragCallbacks {
  onChange(): void;                          // Surface points were added, removed or (de)selected
  onBeginEdit(): void;                       // control points are about to change (take the undo snapshot here)
  onEdit(result: SolveResult, start: Float32Array, fixed: number): void; // the drag changed the control points
}

/**
 * Surface points in Explore (GLOSSARY.md), with the left button like the control points (pointDrag.ts):
 *   surface                  click: add a Surface point there (Shift+click: add it to the selection)
 *   Surface point            click: select it; Shift+click: add it or take it out again
 *   arrow of the selection   drag: move the selected Surface points; the control points (or only their weights,
 *                            with weights = true) change so they follow, the other Surface points stay fixed
 *   empty space              click: clear the selection
 * a press on the surface without a click still rotates the view; control points and their arrows come first
 */
export class SurfacePointDragger implements OtherTool {
  enabled = false;
  points: UV[] = [];
  selected = new Set<number>(); // indices into points, in the order they were selected
  weights = false;              // the Level has no "move points": dragging changes weights
  net: ControlNet;

  private canvas: HTMLCanvasElement;
  private camera: ArcballCamera;
  private callbacks: SurfaceDragCallbacks;
  private controlPoints: { enabled: boolean; claimsOwn(e: PointerEvent): boolean };
  private hoverAxis = -1;
  private press: { x: number; y: number; moved: boolean } | null = null;
  private drag: { axis: number; origin: Point3; s0: number; start: Float32Array; moved: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement, camera: ArcballCamera, net: ControlNet,
    controlPoints: { enabled: boolean; claimsOwn(e: PointerEvent): boolean }, callbacks: SurfaceDragCallbacks) {
    this.canvas = canvas;
    this.camera = camera;
    this.net = net;
    this.controlPoints = controlPoints;
    this.callbacks = callbacks;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', () => { this.press = null; this.drag = null; });
  }

  // true while the arrows are being dragged and the surface really changes
  get dragging(): boolean {
    return !!this.drag?.moved;
  }

  positions(): Point3[] {
    return this.points.map((uv) => surfacePoint(this.net, uv));
  }

  // the most recently selected Surface point: the pink dot follows it
  current(): UV | undefined {
    const last = [...this.selected].pop();
    return last === undefined ? undefined : this.points[last];
  }

  gizmo(): Gizmo | null {
    if (!this.enabled || this.selected.size === 0) return null;
    const origin = this.centre();
    return { origin, length: ARROW_LENGTH * this.camera.viewDistance(origin), axis: this.drag ? this.drag.axis : this.hoverAxis };
  }

  // a Surface point or an arrow of the selection is under the mouse
  claims(e: PointerEvent): boolean {
    if (!this.enabled || e.button !== 0 || this.controlPoints.claimsOwn(e)) return false;
    return this.pickMarker(e) >= 0 || this.pickAxis(e) >= 0;
  }

  claimsArrow(e: PointerEvent): boolean {
    return this.enabled && e.button === 0 && !e.shiftKey && this.pickAxis(e) >= 0;
  }

  // a click here adds a Surface point, or clears the selection of Surface points
  usesClick(e: PointerEvent): boolean {
    return this.enabled && (this.selected.size > 0 || this.pickUV(e) !== null);
  }

  clearSelection(): void {
    if (this.selected.size === 0) return;
    this.selected.clear();
    this.callbacks.onChange();
  }

  removeSelected(): void {
    if (this.selected.size === 0) return;
    this.points = this.points.filter((_, i) => !this.selected.has(i));
    this.selected.clear();
    this.callbacks.onChange();
  }

  removeAll(): void {
    this.points = [];
    this.selected.clear();
    this.drag = null;
    this.callbacks.onChange();
  }

  // ---------------------------------------------------------
  // Pointer events
  // ---------------------------------------------------------

  private down(e: PointerEvent) {
    this.press = null;
    if (!this.enabled || e.button !== 0 || isMoveGesture(e) || this.controlPoints.claimsOwn(e)) return;
    const marker = this.pickMarker(e);
    const axis = e.shiftKey && marker >= 0 ? -1 : this.pickAxis(e);
    if (axis >= 0) {
      const origin = this.centre();
      const s0 = alongAxis(this.ray(e), origin, axis);
      if (s0 !== null) {
        this.canvas.setPointerCapture(e.pointerId);
        this.drag = { axis, origin, s0, start: this.net.points.slice(), moved: false };
      }
      return;
    }
    if (marker >= 0) {
      if (e.shiftKey) {
        if (!this.selected.delete(marker)) this.selected.add(marker);
      } else {
        this.selected.clear();
        this.selected.add(marker);
      }
      this.callbacks.onChange();
      return;
    }
    this.press = { x: e.clientX, y: e.clientY, moved: false }; // the camera rotates or a Shift box is drawn
  }

  private move(e: PointerEvent) {
    if (!this.enabled) return;
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) >= CLICK_PX) this.press.moved = true;
    if (this.drag) {
      const drag = this.drag;
      const s = alongAxis(this.ray(e), drag.origin, drag.axis);
      if (s === null) return;
      const amount = s - drag.s0;
      if (!drag.moved) {
        if (amount === 0) return;
        drag.moved = true;
        this.callbacks.onBeginEdit();
      }
      const delta: Point3 = [0, 0, 0];
      delta[drag.axis] = amount;
      const handles: Handle[] = this.points.map((uv, i) => ({ uv, delta: this.selected.has(i) ? delta : [0, 0, 0] }));
      const result = this.weights ? solveWeights(this.net, drag.start, handles) : solvePositions(this.net, drag.start, handles);
      this.callbacks.onEdit(result, drag.start, this.points.length - this.selected.size);
      return;
    }
    if (this.press || e.buttons !== 0) return;
    this.hoverAxis = this.controlPoints.claimsOwn(e) ? -1 : this.pickAxis(e);
    if (this.hoverAxis >= 0) this.canvas.dataset.hover = 'arrow';
    else if (this.pickMarker(e) >= 0 && !this.controlPoints.claimsOwn(e)) this.canvas.dataset.hover = 'point';
    else if (!this.controlPoints.enabled) this.canvas.dataset.hover = ''; // nobody else sets it then
  }

  private up(e: PointerEvent) {
    if (this.drag) {
      this.drag = null;
      return;
    }
    const press = this.press;
    this.press = null;
    if (!this.enabled || !press || press.moved) return;
    const uv = this.pickUV(e);
    if (!uv) {
      if (!e.shiftKey) this.clearSelection();
      return;
    }
    if (!e.shiftKey) this.selected.clear();
    if (this.points.length >= MAX_SURFACE_POINTS) {
      // full: the oldest unselected Surface point makes room
      const oldest = this.points.findIndex((_, i) => !this.selected.has(i));
      if (oldest < 0) return;
      this.points.splice(oldest, 1);
      this.selected = new Set([...this.selected].map((i) => (i > oldest ? i - 1 : i)));
    }
    this.points.push(uv);
    this.selected.add(this.points.length - 1);
    this.callbacks.onChange();
  }

  // ---------------------------------------------------------
  // Picking
  // ---------------------------------------------------------

  private viewProjection() {
    return this.camera.viewProjection(this.canvas.width / this.canvas.height);
  }

  private screen(p: Point3) {
    return toScreen(this.viewProjection(), this.canvas.getBoundingClientRect(), p);
  }

  private ray(e: PointerEvent) {
    return mouseRay(e, this.canvas, this.viewProjection());
  }

  private mouse(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private pickUV(e: PointerEvent): UV | null {
    const { near, dir } = this.ray(e);
    return pickSurface(this.net, near, dir);
  }

  private pickMarker(e: PointerEvent): number {
    const [mx, my] = this.mouse(e);
    let best = -1;
    let bestDist = PICK_RADIUS_PX;
    this.positions().forEach((p, i) => {
      const s = this.screen(p);
      if (!s) return;
      const d = Math.hypot(s[0] - mx, s[1] - my);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  }

  private pickAxis(e: PointerEvent): number {
    if (this.selected.size === 0) return -1;
    const o = this.centre();
    return pickArrow(this.mouse(e), (p) => this.screen(p), o, ARROW_LENGTH * this.camera.viewDistance(o));
  }

  private centre(): Point3 {
    const c: Point3 = [0, 0, 0];
    for (const i of this.selected) {
      const p = surfacePoint(this.net, this.points[i]);
      for (let k = 0; k < 3; k++) c[k] += p[k] / this.selected.size;
    }
    return c;
  }
}
