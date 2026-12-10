import { afterEach, describe, expect, it, vi } from 'vitest';
import { vec3 } from 'wgpu-matrix';
import { ArcballCamera, isMoveGesture, straightOrientation } from './arcball.ts';
import { flatControlNet } from './controlNet.ts';
import { PointDragger } from './pointDrag.ts';

// camera space looks down -z with +y up
const look = (q: Float32Array) => [...vec3.transformQuat([0, 0, -1], q)];
const up = (q: Float32Array) => [...vec3.transformQuat([0, 1, 0], q)];
const close = (a: number[], b: number[]) => a.forEach((x, k) => expect(x).toBeCloseTo(b[k], 6));

describe('flipping a straight-on view', () => {
  it.each([
    ['top', [0, 0, -1], [0, 1, 0]],
    ['front', [0, 1, 0], [0, 0, 1]],
    ['side', [-1, 0, 0], [0, 0, 1]],
  ] as const)('%s: looks from the opposite side, up stays up', (view, direction, screenUp) => {
    const normal = straightOrientation(view, false);
    const flipped = straightOrientation(view, true);
    close(look(normal), [...direction]);
    close(look(flipped), direction.map((x) => -x));
    close(up(normal), [...screenUp]);
    close(up(flipped), [...screenUp]);
  });

  describe('camera and point gestures', () => {
    afterEach(() => vi.unstubAllGlobals());

    function setup() {
      const canvas = Object.assign(new EventTarget(), {
        width: 100,
        height: 100,
        dataset: {},
        setPointerCapture: () => {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      }) as unknown as HTMLCanvasElement;
      vi.stubGlobal('document', {
        createElement: () => ({ style: {} }),
        body: { appendChild: () => {} },
      });
      const camera = new ArcballCamera(canvas);
      const net = flatControlNet(3, 3, 2, 2, 2);
      const onSelect = vi.fn();
      const onEdit = vi.fn();
      const dragger = new PointDragger(canvas, camera, net, { onSelect, onEdit, onBeginEdit: vi.fn() });
      dragger.enabled = true;
      camera.gesture = (e) => isMoveGesture(e) ? 'move' : dragger.claims(e) ? null : 'rotate';
      const pointer = (type: string, x: number, y: number, options: { button?: number; ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
        canvas.dispatchEvent(Object.assign(new Event(type), {
          pointerId: 1, clientX: x, clientY: y, button: 0, ctrlKey: false, shiftKey: false, ...options,
        }));
      };
      return { camera, dragger, net, onSelect, onEdit, pointer };
    }

    it('moves with Ctrl-drag over a point without editing or changing selection', () => {
      const { camera, dragger, net, onSelect, onEdit, pointer } = setup();
      dragger.selected.add(0);
      const points = [...net.points];
      camera.setView('top');
      const orientation = [...camera.orientation];
      pointer('pointerdown', 50, 50, { ctrlKey: true });
      pointer('pointermove', 60, 55, { ctrlKey: true });
      pointer('pointerup', 60, 55, { ctrlKey: true });
      expect([...camera.target]).not.toEqual([0, 0, 0]);
      expect([...camera.orientation]).toEqual(orientation);
      expect(camera.view).toBe('top');
      expect([...dragger.selected]).toEqual([0]);
      expect([...net.points]).toEqual(points);
      expect(onSelect).not.toHaveBeenCalled();
      expect(onEdit).not.toHaveBeenCalled();
    });

    it('keeps Ctrl+Shift rectangle selection additive', () => {
      const { camera, dragger, pointer } = setup();
      dragger.selected.add(0);
      pointer('pointerdown', 40, 40, { ctrlKey: true, shiftKey: true });
      pointer('pointermove', 60, 60, { ctrlKey: true, shiftKey: true });
      pointer('pointerup', 60, 60, { ctrlKey: true, shiftKey: true });
      expect([...dragger.selected].sort()).toEqual([0, 4]);
      expect([...camera.target]).toEqual([0, 0, 0]);
    });

    it.each([1, 2])('still moves with button %i', (button) => {
      const { camera, pointer } = setup();
      pointer('pointerdown', 50, 50, { button });
      pointer('pointermove', 60, 55);
      pointer('pointerup', 60, 55, { button });
      expect([...camera.target]).not.toEqual([0, 0, 0]);
      expect([...camera.orientation]).toEqual([0, 0, 0, 1]);
    });

    it('still rotates on an unmodified empty-space drag', () => {
      const { camera, pointer } = setup();
      pointer('pointerdown', 5, 5);
      pointer('pointermove', 15, 10);
      pointer('pointerup', 15, 10);
      expect([...camera.target]).toEqual([0, 0, 0]);
      expect([...camera.orientation]).not.toEqual([0, 0, 0, 1]);
    });

    it('glides to a new framing and keeps the angle; a drag stops the glide', () => {
      const { camera, pointer } = setup();
      camera.frame([2, 0, 0], 10, 100, 0);
      camera.update(50);
      expect(camera.target[0]).toBeCloseTo(1);
      expect(camera.distance).toBeCloseTo(Math.sqrt(50));
      camera.update(100);
      expect([...camera.target]).toEqual([2, 0, 0]);
      expect(camera.distance).toBe(10);
      expect([...camera.orientation]).toEqual([0, 0, 0, 1]);

      camera.frame([0, 0, 0], 5, 100, 0);
      pointer('pointerdown', 50, 50, { button: 2 });
      camera.update(100);
      expect([...camera.target]).toEqual([2, 0, 0]);
    });
  });
});
