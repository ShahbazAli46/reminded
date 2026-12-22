import { expect, test } from 'bun:test';
import { FIT, MAX_ZOOM, movePhoto, trackPhotoTouches } from '../src/utils/photoZoom';

const view = { width: 400, height: 800 };
const square = { width: 900, height: 900 };
const center = { x: 0, y: 0 };

test('pinch keeps the touched part of the image under the moving fingers', () => {
  const next = movePhoto(view, square, FIT, 3, { x: 50, y: -60 }, { x: 80, y: -70 });
  expect(next).toEqual({ scale: 3, x: -70, y: 110 });
});

test('panning stops at the actual photo edges, accounting for letterboxing', () => {
  const start = { ...FIT, scale: 1.5 };
  expect(movePhoto(view, square, start, 1.5, center, { x: 800, y: 800 })).toEqual({ scale: 1.5, x: 100, y: 0 });
  expect(movePhoto(view, { width: 200, height: 800 }, start, 1.5, center, { x: 500, y: -900 }))
    .toEqual({ scale: 1.5, x: 0, y: -200 });
});

test('a centered pinch preserves the current center, caps zoom and restores the original fit', () => {
  const start = { x: 40, y: -20, scale: 3 };
  const zoomed = movePhoto(view, square, start, 4.5, center, center);
  expect(zoomed).toEqual({ x: 60, y: -30, scale: 4.5 });
  expect(movePhoto(view, square, zoomed, 12, center, center).scale).toBe(MAX_ZOOM);
  expect(movePhoto(view, square, zoomed, 0.5, center, center)).toEqual(FIT);
});

test('spreading two fingers zooms, lifting one pans without jumping, pinching back restores fit', () => {
  let next = { gesture: null, transform: FIT };
  const touch = (...xs) => {
    next = trackPhotoTouches(view, square, next.transform, next.gesture, xs.map(locationX => ({ locationX, locationY: 400 })));
    return next.transform;
  };
  touch(150);
  touch(150, 250);
  expect(touch(100, 300).scale).toBe(2);
  expect(touch(100).x).toBe(0);
  expect(touch(130).x).toBe(30);
  touch(130, 330);
  expect(touch(190, 270)).toEqual(FIT);
  touch();
  expect(next.gesture).toBeNull();
});
