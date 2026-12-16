import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import { isMoveGesture, type ArcballCamera } from './arcball.ts';
import { getPoint, setPoint, type ControlNet, type Point3 } from './controlNet.ts';

export const PICK_RADIUS_PX = 12;   // how close the mouse must be to a point to pick it
const ARROW_RADIUS_PX = 14;  // how close the mouse must be to an arrow to grab it (generous: a miss rotates the view)
export const CLICK_PX = 3;          // a press that moves less than this is a click, not a drag
export const ARROW_LENGTH = 0.16;   // arrow length as a fraction of the distance to the camera (constant size on screen)
export const POINT_LIMIT = 3; // points stay inside [-POINT_LIMIT, POINT_LIMIT]
const AXES: Point3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export interface Gizmo {
  origin: Point3;  // centre of the selection
  length: number;  // arrow length in world units
  axis: number;    // arrow that is dragged or under the mouse (0 = x, 1 = y, 2 = z), -1 = none
}

// another tool on the same canvas (Surface points in Explore): its markers and arrows come before Shift and the
// camera, and a click on empty space that it uses keeps the selection
export interface OtherTool {
  claims(e: PointerEvent): boolean;
  claimsArrow(e: PointerEvent): boolean; // its arrows come before the control points (not before their arrows)
  usesClick(e: PointerEvent): boolean;
}

export interface DragCallbacks {
  onSelect(): void;     // the selection changed
  onBeginEdit(): void;  // points are about to move (take the undo snapshot here)
  onEdit(): void;       // points moved
}

/**
 * selecting control points and moving the selection along one axis by dragging one of three arrows (x, y, z).
 * There are no modes: the left button does what is under the mouse.
 *   arrow of the selection   drag: move the selected points along that axis
 *   control point            click: select it; Shift+click: add it or take it out again
 *   empty space + Shift      drag: select the points in a rectangle (Ctrl+Shift: add them)
 *   empty space              click: clear the selection; drag: belongs to the camera (claims() is false)
 * picking happens on the CPU: points and arrows are projected to the screen
 */
export class PointDragger {
  enabled = false;
  selected = new Set<number>(); // indices j * countU + i
  allowMove = true;             // false: points can be selected (for weights) but not moved
  net: ControlNet;              // replaced when a Level loads or the Layout changes
  other: OtherTool | null = null;

  private canvas: HTMLCanvasElement;
  private camera: ArcballCamera;
  private callbacks: DragCallbacks;

  private hoverAxis = -1;
  // a press on empty space without Shift: the camera rotates; if the mouse hardly moves, it was a click that clears
  private emptyPress: { x: number; y: number; moved: boolean } | null = null;
  // drag of an arrow: s0 = position of the mouse along the axis at the start
  // pointUnder = control point under the mouse at the start (an arrow can lie over other points)
  private axisDrag: { axis: number; origin: Point3; s0: number; start: Map<number, Point3>; moved: boolean; pointUnder: number } | null = null;
  // drag of a selection rectangle, in client pixels
  private box: { x0: number; y0: number; x1: number; y1: number; add: boolean } | null = null;
  private boxElement: HTMLDivElement;

  constructor(canvas: HTMLCanvasElement, camera: ArcballCamera, net: ControlNet, callbacks: DragCallbacks) {
    this.canvas = canvas;
    this.camera = camera;
    this.net = net;
    this.callbacks = callbacks;

    this.boxElement = document.createElement('div');
    this.boxElement.style.cssText = 'position:fixed;border:1px dashed #fff;background:rgba(255,255,255,0.08);pointer-events:none;display:none';
    document.body.appendChild(this.boxElement);

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
  }

  // the three arrows, or null if there is nothing to show
  gizmo(): Gizmo | null {
    if (!this.enabled || !this.allowMove || this.selected.size === 0) return null;
    const origin = this.centre();
    return { origin, length: this.arrowLength(origin), axis: this.axisDrag ? this.axisDrag.axis : this.hoverAxis };
  }

  // whether a press of the left button belongs to the dragger (an arrow, a point, or Shift for a rectangle);
  // the camera asks this first and leaves such a press alone
  claims(e: PointerEvent): boolean {
    if (!this.enabled || e.button !== 0) return false;
    return this.claimsOwn(e) || (e.shiftKey && !this.other?.claims(e));
  }

  // whether one of the arrows, or a control point not covered by the other tool's arrows, is under the mouse
  claimsOwn(e: PointerEvent): boolean {
    if (!this.enabled || e.button !== 0) return false;
    return this.pickAxis(e) >= 0 || (this.pickPoint(e) >= 0 && !this.other?.claimsArrow(e));
  }

  // the centre of the selection in client pixels (for the context bar), or null if nothing is selected,
  // the dragger is off or the centre is behind the camera
  screenCentre(): [number, number] | null {
    if (!this.enabled || this.selected.size === 0) return null;
    const s = this.toScreen(this.centre());
    if (!s) return null;
    const r = this.canvas.getBoundingClientRect();
    return [s[0] + r.left, s[1] + r.top];
  }

  clear(): void {
    if (this.selected.size === 0) return;
    this.selected.clear();
    this.callbacks.onSelect();
  }

  // ---------------------------------------------------------
  // Pointer events
  // ---------------------------------------------------------

  private down(e: PointerEvent) {
    if (!this.enabled || isMoveGesture(e)) return;
    if (!this.claims(e)) {
      if (this.other?.claims(e)) return; // a Surface point or its arrows
      this.emptyPress = { x: e.clientX, y: e.clientY, moved: false }; // the camera rotates meanwhile
      return;
    }
    this.canvas.setPointerCapture(e.pointerId);

    const k = this.pickPoint(e);

    // 1. an arrow of the current selection (with Shift the click is meant for a point)
    const axis = e.shiftKey && k >= 0 ? -1 : this.pickAxis(e);
    if (axis >= 0) {
      const origin = this.centre();
      const s0 = this.alongAxis(e, origin, axis);
      if (s0 !== null) {
        const start = new Map<number, Point3>();
        for (const k of this.selected) start.set(k, getPoint(this.net, k));
        this.axisDrag = { axis, origin, s0, start, moved: false, pointUnder: k };
      }
      return;
    }

    // 2. a control point
    if (k >= 0) {
      if (e.shiftKey) {
        if (!this.selected.delete(k)) this.selected.add(k); // toggle
      } else {
        this.selected.clear();
        this.selected.add(k);
      }
      this.callbacks.onSelect();
      return;
    }

    // 3. empty space with Shift: start a selection rectangle (with Ctrl too: add to the selection)
    this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.ctrlKey || e.metaKey };
  }

  private move(e: PointerEvent) {
    if (!this.enabled) return;
    if (this.emptyPress && Math.hypot(e.clientX - this.emptyPress.x, e.clientY - this.emptyPress.y) >= CLICK_PX) {
      this.emptyPress.moved = true;
    }

    if (this.axisDrag) {
      const drag = this.axisDrag;
      const s = this.alongAxis(e, drag.origin, drag.axis);
      if (s === null) return; // arrow points at the camera: position along it is undefined
      // keep every selected point inside the limits, without changing the shape of the group
      let delta = s - drag.s0;
      for (const p of drag.start.values()) {
        delta = Math.min(POINT_LIMIT - p[drag.axis], Math.max(-POINT_LIMIT - p[drag.axis], delta));
      }
      if (!drag.moved) {
        if (delta === 0) return;
        drag.moved = true;
        this.callbacks.onBeginEdit();
      }
      for (const [k, p] of drag.start) {
        const moved: Point3 = [p[0], p[1], p[2]];
        moved[drag.axis] += delta;
        setPoint(this.net, k, moved);
      }
      this.callbacks.onEdit();
      return;
    }

    if (this.box) {
      this.box.x1 = e.clientX;
      this.box.y1 = e.clientY;
      const b = this.box;
      const s = this.boxElement.style;
      s.display = 'block';
      s.left = `${Math.min(b.x0, b.x1)}px`;
      s.top = `${Math.min(b.y0, b.y1)}px`;
      s.width = `${Math.abs(b.x1 - b.x0)}px`;
      s.height = `${Math.abs(b.y1 - b.y0)}px`;
      return;
    }

    if (this.emptyPress) return; // the camera is rotating
    this.hoverAxis = this.pickAxis(e); // highlight the arrow under the mouse
    // the cursor says what a press would do here (index.html: #gpuCanvas[data-hover])
    this.canvas.dataset.hover = this.hoverAxis >= 0 ? 'arrow' : this.pickPoint(e) >= 0 ? 'point' : '';
  }

  // true while the arrows are being dragged and the points really move
  get dragging(): boolean {
    return !!this.axisDrag?.moved;
  }

  private up(e: PointerEvent) {
    if (this.emptyPress) {
      const { moved } = this.emptyPress;
      this.emptyPress = null;
      if (!moved && !this.other?.usesClick(e)) this.clear(); // a click on empty space; a drag only turned the view and keeps the selection
      return;
    }
    if (this.axisDrag) {
      // a click on an arrow without moving it, with a control point underneath: select that point
      const { moved, pointUnder } = this.axisDrag;
      this.axisDrag = null;
      if (!moved && pointUnder >= 0) {
        this.selected.clear();
        this.selected.add(pointUnder);
        this.callbacks.onSelect();
      }
      return;
    }
    if (!this.box) return;

    const b = this.box;
    this.box = null;
    this.boxElement.style.display = 'none';
    const isClick = Math.abs(b.x1 - b.x0) < CLICK_PX && Math.abs(b.y1 - b.y0) < CLICK_PX;
    if (isClick) return; // Shift+click on empty space: nothing to do
    if (!b.add) this.selected.clear();
    const r = this.canvas.getBoundingClientRect();
    const count = this.net.countU * this.net.countV;
    for (let k = 0; k < count; k++) {
      const s = this.toScreen(getPoint(this.net, k));
      if (!s) continue;
      const x = s[0] + r.left;
      const y = s[1] + r.top;
      if (x >= Math.min(b.x0, b.x1) && x <= Math.max(b.x0, b.x1) && y >= Math.min(b.y0, b.y1) && y <= Math.max(b.y0, b.y1)) {
        this.selected.add(k);
      }
    }
    this.callbacks.onSelect();
  }

  // ---------------------------------------------------------
  // Picking
  // ---------------------------------------------------------

  private viewProjection(): Mat4 {
    return this.camera.viewProjection(this.canvas.width / this.canvas.height);
  }

  // position on the canvas in CSS pixels and depth (0 = near), or null if the point is behind the camera
  private toScreen(p: Point3): [number, number, number] | null {
    return toScreen(this.viewProjection(), this.canvas.getBoundingClientRect(), p);
  }

  private mouse(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  // index of the control point nearest to the mouse, or -1
  private pickPoint(e: PointerEvent): number {
    const [mx, my] = this.mouse(e);
    const count = this.net.countU * this.net.countV;
    let best = -1;
    let bestDist = PICK_RADIUS_PX;
    let bestDepth = Infinity;
    for (let k = 0; k < count; k++) {
      const s = this.toScreen(getPoint(this.net, k));
      if (!s) continue;
      const d = Math.hypot(s[0] - mx, s[1] - my);
      // closer to the mouse wins; points (almost) on top of each other on screen: the front one wins
      const tie = Math.abs(d - bestDist) < 1;
      if ((d < bestDist && !tie) || (tie && d < PICK_RADIUS_PX && s[2] < bestDepth)) {
        bestDist = d;
        bestDepth = s[2];
        best = k;
      }
    }
    return best;
  }

  // arrow under the mouse (0 = x, 1 = y, 2 = z), or -1
  private pickAxis(e: PointerEvent): number {
    if (!this.allowMove || this.selected.size === 0) return -1;
    const o = this.centre();
    return pickArrow(this.mouse(e), (p) => this.toScreen(p), o, this.arrowLength(o));
  }

  // ---------------------------------------------------------
  // Geometry
  // ---------------------------------------------------------

  // centre of the selected points
  private centre(): Point3 {
    const c: Point3 = [0, 0, 0];
    for (const k of this.selected) {
      const p = getPoint(this.net, k);
      c[0] += p[0];
      c[1] += p[1];
      c[2] += p[2];
    }
    const n = Math.max(1, this.selected.size);
    return [c[0] / n, c[1] / n, c[2] / n];
  }

  // the arrows get longer with the distance to the camera, so they keep their size on screen
  private arrowLength(origin: Point3): number {
    return ARROW_LENGTH * this.camera.viewDistance(origin);
  }

  // parameter s of the point on the line origin + s * axis that is closest to the ray under the mouse
  // null if the line and the ray are nearly parallel
  private alongAxis(e: PointerEvent, origin: Point3, axis: number): number | null {
    return alongAxis(mouseRay(e, this.canvas, this.viewProjection()), origin, axis);
  }
}

// ---------------------------------------------------------
// Screen geometry, shared with the Surface points (surfacePointDrag.ts)
// ---------------------------------------------------------

// position on the canvas in CSS pixels and depth (0 = near), or null if the point is behind the camera
export function toScreen(m: Mat4, r: DOMRect, p: Point3): [number, number, number] | null {
  const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const cz = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (cw <= 0) return null;
  return [(cx / cw * 0.5 + 0.5) * r.width, (0.5 - cy / cw * 0.5) * r.height, cz / cw];
}

// the ray under the mouse: a point on the near plane and a unit direction
export function mouseRay(e: PointerEvent, canvas: HTMLCanvasElement, m: Mat4): { near: Point3; dir: Point3 } {
  const r = canvas.getBoundingClientRect();
  const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
  const ny = 1 - ((e.clientY - r.top) / r.height) * 2;
  const inv = mat4.inverse(m);
  const near = vec3.transformMat4([nx, ny, 0], inv); // depth 0 = near plane in WebGPU
  const far = vec3.transformMat4([nx, ny, 1], inv);
  return { near: [near[0], near[1], near[2]], dir: [...vec3.normalize(vec3.subtract(far, near))] as Point3 };
}

// parameter s of the point on the line origin + s * axis that is closest to the ray
// null if the line and the ray are nearly parallel
export function alongAxis(ray: { near: Point3; dir: Point3 }, origin: Point3, axis: number): number | null {
  const { near, dir } = ray;
  const a = AXES[axis];
  const b = vec3.dot(a, dir);
  const denom = 1 - b * b; // both directions have length 1
  if (denom < 1e-3) return null;
  const w = vec3.subtract(origin, near);
  return (b * vec3.dot(dir, w) - vec3.dot(a, w)) / denom;
}

// arrow at origin under the mouse (0 = x, 1 = y, 2 = z), or -1
export function pickArrow(mouse: [number, number], screen: (p: Point3) => [number, number, number] | null, o: Point3, length: number): number {
  const [mx, my] = mouse;
  let best = -1;
  let bestDist = ARROW_RADIUS_PX;
  for (let axis = 0; axis < 3; axis++) {
    const a = AXES[axis];
    // the first quarter is left out: there the three arrows meet and the point sits
    const from = screen([o[0] + a[0] * length * 0.25, o[1] + a[1] * length * 0.25, o[2] + a[2] * length * 0.25]);
    const to = screen([o[0] + a[0] * length, o[1] + a[1] * length, o[2] + a[2] * length]);
    if (!from || !to) continue;
    // distance from the mouse to the segment from-to
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((mx - from[0]) * dx + (my - from[1]) * dy) / len2)) : 0;
    const d = Math.hypot(from[0] + t * dx - mx, from[1] + t * dy - my);
    if (d < bestDist) {
      bestDist = d;
      best = axis;
    }
  }
  return best;
}
