// Spatial menu navigation for a standard-mapped gamepad. Pure helpers allow unit tests.
export function menuDirection(pad, threshold = .55) {
  const pressed = n => !!pad.buttons?.[n]?.pressed;
  const x = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0);
  const y = (pressed(13) ? 1 : 0) - (pressed(12) ? 1 : 0);
  const dx = x || pad.axes?.[0] || 0;
  const dy = y || pad.axes?.[1] || 0;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
}
export function nextMenuIndex(rects, current, direction) {
  if (!rects.length) return -1;
  if (current < 0 || !rects[current]) return 0;
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'left' || direction === 'up' ? -1 : 1;
  const origin = rects[current];
  const center = r => [r.left + r.width/2, r.top + r.height/2];
  const [x,y] = center(origin);
  let winner = current, best = Infinity;
  rects.forEach((r,i) => {
    if (i === current) return;
    const [cx,cy] = center(r);
    const primary = sign * (horizontal ? cx-x : cy-y);
    if (primary <= 2) return;
    const across = Math.abs(horizontal ? cy-y : cx-x);
    // Prefer aligned controls; still allow moving between staggered rows.
    const score = primary + across * 2.5;
    if (score < best) { best = score; winner = i; }
  });
  return winner;
}
export class MenuRepeat {
  constructor(delay = 350, interval = 125) {
    this.delay = delay; this.interval = interval; this.reset();
  }
  reset() { this.direction = null; this.next = 0; }
  poll(direction, now) {
    if (!direction) { this.reset(); return false; }
    if (direction !== this.direction) {
      this.direction = direction; this.next = now + this.delay; return true;
    }
    if (now < this.next) return false;
    this.next = now + this.interval; return true;
  }
}
