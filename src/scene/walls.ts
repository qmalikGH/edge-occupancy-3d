/** The outer walls of a wing. Pure; tools/ runs this file directly in Node. */
export interface Wall { from: [number, number]; to: [number, number]; length: number; azimuth: number }

/**
 * The outer walls of a wing: the sides of its outline that the calculation knows as a wall, by direction and size. (An inner side can
 * face the same way: the one between the west and the south wing does.)
 */
export function outerWalls(outline: readonly [number, number][], height: number, walls: readonly { area: number; azimuth: number }[]): Wall[] {
  const doubled = outline.reduce((s, [x, y], i) => {
    const [a, b] = outline[(i + 1) % outline.length] as [number, number];
    return s + x * b - a * y;
  }, 0);
  const round = doubled > 0 ? outline : [...outline].reverse(); // anticlockwise: the outside is on the right
  return round.flatMap((from, i) => {
    const to = round[(i + 1) % round.length] as [number, number];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const azimuth = ((Math.atan2(to[1] - from[1], from[0] - to[0]) * 180) / Math.PI + 360) % 360;
    return walls.some((w) => Math.abs(w.azimuth - azimuth) < 1 && Math.abs(w.area - length * height) < 0.2) ? [{ from, to, length, azimuth }] : [];
  });
}
