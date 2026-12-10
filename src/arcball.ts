import { mat4, quat, vec3, type Mat4, type Quat, type Vec3 } from 'wgpu-matrix';

// perspective: free arcball view; the others look straight along an axis, without perspective
export type ViewName = 'perspective' | 'top' | 'front' | 'side';

// camera orientations of the straight-on views (camera space looks down -z with +y up)
const STRAIGHT_VIEWS: Record<Exclude<ViewName, 'perspective'>, () => Quat> = {
  top: () => quat.identity(),                                 // looks down -z: x right, y up
  front: () => quat.fromAxisAngle([1, 0, 0], Math.PI / 2),    // looks along +y: x right, z up
  side: () => quat.multiply(                                  // looks along -x: y right, z up
    quat.fromAxisAngle([0, 0, 1], Math.PI / 2), quat.fromAxisAngle([1, 0, 0], Math.PI / 2)),
};

// the names of the straight-on views, and of the same view seen from the opposite side
export const VIEW_LABELS: Record<Exclude<ViewName, 'perspective'>, [string, string]> = {
  top: ['Top', 'Bottom'],
  front: ['Front', 'Back'],
  side: ['Side', 'Other side'],
};

export function isMoveGesture(e: PointerEvent): boolean {
  return e.button !== 0 || (e.ctrlKey && !e.shiftKey);
}

// the camera orientation of a straight-on view; flipped = from the opposite side: half a turn around the
// screen's up direction, so up stays up and only left and right change (one surface can hide the
// other in a straight-on view; flipping shows the one behind)
export function straightOrientation(view: Exclude<ViewName, 'perspective'>, flipped: boolean): Quat {
  const q = STRAIGHT_VIEWS[view]();
  return flipped ? quat.normalize(quat.multiply(q, quat.fromAxisAngle([0, 1, 0], Math.PI))) : q;
}

export class ArcballCamera {
  target: Vec3;
  distance: number;
  orientation: Quat;
  fovY = Math.PI / 4;
  enabled = true;
  // what a drag that starts with this pointer press does: turn the view around the target, move it (target and
  // eye together) in the view plane, or nothing (the press belongs to someone else, e.g. a control point).
  // Default: the left button rotates; Ctrl-drag and the right and middle buttons move.
  gesture: (e: PointerEvent) => 'rotate' | 'move' | null = (e) => (isMoveGesture(e) ? 'move' : 'rotate');
  view: ViewName = 'perspective';
  flipped = false; // a straight-on view seen from the opposite side (Bottom, Back, Other side)
  onViewChange: (view: ViewName) => void = () => {}; // e.g. rotating leaves a straight-on view
  onRotate: () => void = () => {};

  private dragging: 'rotate' | 'move' | null = null;
  private last: Vec3 = vec3.create();
  private lastPixel = { x: 0, y: 0 };
  private perspectiveOrientation: Quat = quat.identity(); // to come back to the last free view
  private home: { target: Vec3; orientation: Quat }; // the starting view, for reset()
  // a smooth move of the target and distance (frame()); the learner's own drag or zoom stops it
  private glide: { target: Vec3; distance: number; toTarget: Vec3; toDistance: number; start: number; ms: number } | null = null;

  constructor(canvas: HTMLCanvasElement, opts: { target?: number[]; distance?: number; orientation?: Quat } = {}) {
    this.target = vec3.fromValues(...((opts.target ?? [0, 0, 0]) as [number, number, number]));
    this.distance = opts.distance ?? 5;
    this.orientation = opts.orientation ?? quat.identity();
    this.home = { target: vec3.clone(this.target), orientation: quat.clone(this.orientation) };

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.button > 2) return;
      const kind = this.gesture(e);
      if (!kind) return;
      this.glide = null;
      canvas.setPointerCapture(e.pointerId);
      this.dragging = kind;
      this.last = this.toBall(canvas, e);
      this.lastPixel = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      if (this.dragging === 'move') {
        this.move(canvas, e.clientX - this.lastPixel.x, e.clientY - this.lastPixel.y);
        this.lastPixel = { x: e.clientX, y: e.clientY };
        return; // moving keeps a straight-on view straight
      }
      // rotating a straight-on view turns it into a free (perspective) view, starting from where it is
      if (this.view !== 'perspective') {
        this.view = 'perspective';
        this.flipped = false;
        this.onViewChange(this.view);
      }
      const next = this.toBall(canvas, e);
      if (this.rotate(this.last, next)) this.onRotate();
      this.last = next;
    });
    const stop = () => { this.dragging = null; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // the right button moves the view
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.glide = null;
      this.distance = Math.min(50, Math.max(0.5, this.distance * Math.exp(e.deltaY * 0.001)));
    }, { passive: false });
  }

  // moves the view to look at a new point from a new distance, keeping the angle; ms = 0: at once
  frame(target: ArrayLike<number>, distance: number, ms = 0, now = performance.now()): void {
    const toTarget = vec3.fromValues(target[0], target[1], target[2]);
    if (ms <= 0) {
      this.glide = null;
      this.target = toTarget;
      this.distance = distance;
      return;
    }
    this.glide = { target: vec3.clone(this.target), distance: this.distance, toTarget, toDistance: distance, start: now, ms };
  }

  // advances a smooth move started by frame(); call it once per frame
  update(now = performance.now()): void {
    const g = this.glide;
    if (!g) return;
    const t = Math.min(1, Math.max(0, (now - g.start) / g.ms));
    const s = t * t * (3 - 2 * t); // eases in and out
    this.target = vec3.lerp(g.target, g.toTarget, s);
    this.distance = g.distance * Math.pow(g.toDistance / g.distance, s); // zooming feels even on a log scale
    if (t >= 1) this.glide = null;
  }

  private toBall(canvas: HTMLCanvasElement, e: PointerEvent): Vec3 {
    const r = canvas.getBoundingClientRect();
    const s = Math.min(r.width, r.height) / 2;
    const x = (e.clientX - r.left - r.width / 2) / s;
    const y = (r.top + r.height / 2 - e.clientY) / s;
    const d2 = x * x + y * y;
    const z = d2 <= 0.5 ? Math.sqrt(1 - d2) : 0.5 / Math.sqrt(d2);
    return vec3.normalize(vec3.fromValues(x, y, z));
  }

  private rotate(a: Vec3, b: Vec3): boolean {
    const axis = vec3.cross(a, b);
    if (vec3.length(axis) < 1e-6) return false;
    const angle = Math.acos(Math.min(1, Math.max(-1, vec3.dot(a, b))));
    const delta = quat.fromAxisAngle(vec3.normalize(axis), -angle);
    this.orientation = quat.normalize(quat.multiply(this.orientation, delta));
    return true;
  }

  // moves the view by a mouse movement in CSS pixels: the surfaces follow the mouse
  // one pixel is the same distance at the target in the perspective and the straight-on views
  private move(canvas: HTMLCanvasElement, dx: number, dy: number) {
    const height = canvas.getBoundingClientRect().height || 1;
    const perPixel = (2 * this.distance * Math.tan(this.fovY / 2)) / height;
    const right = vec3.transformQuat([1, 0, 0], this.orientation);
    const up = vec3.transformQuat([0, 1, 0], this.orientation);
    this.target = vec3.add(this.target, vec3.add(vec3.scale(right, -dx * perPixel), vec3.scale(up, dy * perPixel)));
  }

  // a new view always starts from its usual side
  setView(view: ViewName): void {
    if (view === this.view) return;
    if (this.view === 'perspective') this.perspectiveOrientation = this.orientation;
    this.flipped = false;
    this.orientation = view === 'perspective' ? this.perspectiveOrientation : straightOrientation(view, false);
    this.view = view;
  }

  // a straight-on view from the opposite side, and back; the perspective view has nothing to flip
  flip(): void {
    if (this.view === 'perspective') return;
    this.flipped = !this.flipped;
    this.orientation = straightOrientation(this.view, this.flipped);
  }

  // back to the starting perspective view: its angle, at the given target and distance
  // (the caller picks them, so what should be seen fits the window as it is now)
  reset(distance: number, target: ArrayLike<number> = this.home.target): void {
    this.glide = null;
    this.target = vec3.fromValues(target[0], target[1], target[2]);
    this.orientation = quat.clone(this.home.orientation);
    this.perspectiveOrientation = quat.clone(this.home.orientation);
    this.distance = distance;
    this.flipped = false;
    if (this.view !== 'perspective') {
      this.view = 'perspective';
      this.onViewChange(this.view);
    }
  }

  // the camera for the shaders in homogeneous coordinates:
  //   perspective:  its position (x, y, z, 1), every point sees it from another direction
  //   straight-on:  a direction (x, y, z, 0), the camera is infinitely far away (orthographic),
  //                 so every point sees it from the same direction
  get eyeHomogeneous(): [number, number, number, number] {
    if (this.view === 'perspective') {
      const e = this.eye;
      return [e[0], e[1], e[2], 1];
    }
    const back = vec3.transformQuat([0, 0, 1], this.orientation);
    return [back[0], back[1], back[2], 0];
  }

  // how big something at this point appears depends on this distance: the distance to the eye in
  // perspective, the same for every point when orthographic (the ortho window matches it at the target)
  viewDistance(point: ArrayLike<number>): number {
    if (this.view !== 'perspective') return this.distance;
    const e = this.eye;
    return Math.hypot(e[0] - point[0], e[1] - point[1], e[2] - point[2]);
  }

  get eye(): Vec3 {
    const back = vec3.transformQuat([0, 0, this.distance], this.orientation);
    return vec3.add(this.target, back);
  }

  viewProjection(aspect: number): Mat4 {
    const up = vec3.transformQuat([0, 1, 0], this.orientation);
    const view = mat4.lookAt(this.eye, this.target, up);
    let proj: Mat4;
    if (this.view === 'perspective') {
      proj = mat4.perspective(this.fovY, aspect, 0.05, 100);
    } else {
      // same visible height at the target as the perspective view, so switching keeps the zoom;
      // near < 0: nothing is cut off when zoomed in close
      const h = this.distance * Math.tan(this.fovY / 2);
      proj = mat4.ortho(-h * aspect, h * aspect, -h, h, -50, 100);
    }
    return mat4.multiply(proj, view);
  }
}
