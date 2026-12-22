export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type PhotoTransform = Point & { scale: number };
export const FIT: PhotoTransform = { x: 0, y: 0, scale: 1 };
export const MAX_ZOOM = 5;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(value, limit));

// Coordinates are relative to the center of the viewer. Keep the same point
// on the photo beneath the fingers while the pinch moves and changes scale.
export function movePhoto(view: Size, photo: Size, start: PhotoTransform, scale: number, from: Point, to: Point): PhotoTransform {
  if (!view.width || !view.height || !photo.width || !photo.height || scale <= 1) return FIT;
  const zoom = Math.min(scale, MAX_ZOOM);
  const fit = Math.min(view.width / photo.width, view.height / photo.height);
  const limitX = Math.max(0, (photo.width * fit * zoom - view.width) / 2);
  const limitY = Math.max(0, (photo.height * fit * zoom - view.height) / 2);
  return {
    scale: zoom,
    x: clamp(to.x + (start.x - from.x) * zoom / start.scale, limitX),
    y: clamp(to.y + (start.y - from.y) * zoom / start.scale, limitY),
  };
}

type Touch = { locationX: number; locationY: number };
type Gesture = { count: number; point: Point; distance: number; start: PhotoTransform };

export function trackPhotoTouches(
  view: Size, photo: Size, current: PhotoTransform, previous: Gesture | null, touches: readonly Touch[],
): { gesture: Gesture | null; transform: PhotoTransform } {
  if (!touches.length) return { gesture: null, transform: current };
  const [a, b = a] = touches;
  const point = {
    x: (a.locationX + b.locationX - view.width) / 2,
    y: (a.locationY + b.locationY - view.height) / 2,
  };
  const distance = Math.max(1, Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY));
  // Rebase when switching between two-finger zoom and one-finger pan.
  if (!previous || previous.count !== touches.length) {
    return { gesture: { count: touches.length, point, distance, start: current }, transform: current };
  }
  const scale = previous.start.scale * distance / previous.distance;
  return { gesture: previous, transform: movePhoto(view, photo, previous.start, scale, previous.point, point) };
}
