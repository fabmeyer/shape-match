import { describe, expect, it } from 'vitest';
import { allShapes, CAR_WHEELS } from './shapes.ts';
import { carWheelError, checkLayout, checkShape, CHECK_RES, CHECK_TOL, roundness, sampleGrid } from './shapeChecks.ts';
import { evaluate } from './nurbs.ts';

const shapes = allShapes();

describe('shape library', () => {
  it('has 11 Targets in difficulty order', () => {
    expect(shapes.map((s) => s.difficulty)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  describe.each(shapes)('$id', (shape) => {
    it('has a valid Layout', () => {
      expect(checkLayout(shape.net)).toEqual([]);
    });

    it('passes every check that applies (seam, caps, roundness)', () => {
      expect(checkShape(shape)).toEqual([]);
    });
  });

  it.each(shapes.filter((s) => s.construction.startsWith('revolution')))('$id is round to 1e-5', (shape) => {
    expect(roundness(sampleGrid(shape.net, CHECK_RES))).toBeLessThan(CHECK_TOL);
  });

  it('has round car wheels to 1e-5', () => {
    expect(carWheelError(shapes.find((s) => s.id === 'car')!.net)).toBeLessThan(CHECK_TOL);
  });
});

describe('tent', () => {
  const tent = shapes.find((s) => s.id === 'tent')!.net;

  it('fills both triangular ends while keeping their outline', () => {
    for (const [v, y] of [[1 / 6, -0.8], [5 / 6, 0.8]]) {
      const [x, actualY, z] = evaluate(tent, 1 / 6, v).point;
      expect(x).toBeCloseTo(0, 6);
      expect(actualY).toBeCloseTo(y, 6);
      expect(z).toBeGreaterThan(0);
      expect(z).toBeLessThan(1.1);
    }
    expect(evaluate(tent, 1 / 3, 0.5).point[0]).toBeCloseTo(0.9, 6);
    expect(evaluate(tent, 2 / 3, 0.5).point[2]).toBeCloseTo(1.1, 6);
  });
});

describe('cup', () => {
  const cup = shapes.find((s) => s.id === 'cup')!.net;

  it('uses fewer control points while retaining a hollow interior and rounded rim', () => {
    expect(cup.countU * cup.countV).toBeLessThan(63);
    const outside = evaluate(cup, 0, 0.3).point;
    const inside = evaluate(cup, 0, 0.7).point;
    const rim = evaluate(cup, 0, 0.5).point;
    const bottom = evaluate(cup, 0, 1).point;
    expect(outside[0] - inside[0]).toBeGreaterThan(0.1);
    expect(rim[2]).toBeGreaterThan(outside[2]);
    expect(rim[2]).toBeGreaterThan(inside[2]);
    expect(bottom[0]).toBe(0);
    expect(bottom[2]).toBeGreaterThan(0);
  });
});

describe('boat', () => {
  const boat = shapes.find((s) => s.id === 'boat')!.net;

  it('uses fewer control points while retaining a hull, cabin, stem and closed transom', () => {
    expect(boat.countU * boat.countV).toBeLessThanOrEqual(77);
    const bow = evaluate(boat, 0.3, 0).point;
    const hull = evaluate(boat, 0.3, 0.5).point;
    const cabin = evaluate(boat, 0, 0.5).point;
    const deck = evaluate(boat, 0, 0.3).point;
    expect(bow[0]).toBeCloseTo(0, 6);
    expect(hull[0]).toBeGreaterThan(0.5);
    expect(cabin[2]).toBeGreaterThan(deck[2] + 0.2);
    const stern = evaluate(boat, 0, 1).point;
    for (const u of [0.25, 0.5, 0.75, 1]) {
      evaluate(boat, u, 1).point.forEach((value, i) => expect(value).toBeCloseTo(stern[i], 6));
    }
  });
});

describe('car', () => {
  const car = shapes.find((s) => s.id === 'car')!.net;

  it('uses fewer control points while retaining two wheels and a raised cabin', () => {
    expect(car.countU * car.countV).toBeLessThanOrEqual(92);
    const outline = Array.from({ length: 1101 }, (_, i) => evaluate(car, i / 1100, 0.5).point);
    for (const centre of CAR_WHEELS.centres) {
      expect(Math.min(...outline.map(([, y, z]) => Math.hypot(y - centre, z - (CAR_WHEELS.axle - CAR_WHEELS.radius))))).toBeLessThan(0.01);
    }
    expect(Math.max(...outline.map(([, , z]) => z))).toBeGreaterThan(1);
  });
});

describe('leaf', () => {
  const leaf = shapes.find((s) => s.id === 'leaf')!;
  const { countU, countV } = leaf.net;
  const z = (k: number) => leaf.net.points[k * 4 + 2] / leaf.net.points[k * 4 + 3];

  it('has every outer control point in the plane z = 0', () => {
    for (let j = 0; j < countV; j++) {
      for (let i = 0; i < countU; i++) {
        if (i === 0 || j === 0 || i === countU - 1 || j === countV - 1) expect(z(j * countU + i)).toBe(0);
      }
    }
  });

  describe('vase', () => {
    const vase = shapes.find((s) => s.id === 'vase')!.net;

    it('uses fewer control points while retaining a rounded body, neck and open rim', () => {
      expect(vase.countU * vase.countV).toBeLessThan(63);
      const body = evaluate(vase, 0, 0.4).point;
      const neck = evaluate(vase, 0, 0.85).point;
      const rim = evaluate(vase, 0, 1).point;
      expect(body[0]).toBeGreaterThan(neck[0] * 2);
      expect(rim[0]).toBeGreaterThan(neck[0]);
      expect(rim[2]).toBeGreaterThan(neck[2]);
      expect(evaluate(vase, 0, 0).point).toEqual([0, 0, 0]);
    });
  });

  it('starts flat, with only the 3 vein points to lower', () => {
    const start = leaf.start!;
    let different = 0;
    for (let k = 0; k < countU * countV; k++) {
      expect(start.points[k * 4 + 2]).toBe(0);
      if (z(k) !== 0) {
        expect(z(k)).toBeLessThan(0); // a groove on the upper side, not a ridge
        different++;
      }
    }
    expect(different).toBe(3);
  });
});
