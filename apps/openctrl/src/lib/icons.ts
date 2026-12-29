// The interface icons, drawn like everything else on the site: one character is one square.

const BITMAPS = {
  copy: ['####....', '#..#....', '#.######', '#.#....#', '###....#', '..#....#', '..#....#', '..######'],
  search: ['.####...', '#....#..', '#....#..', '#....#..', '#....#..', '.#####..', '.....##.', '......##'],
  sun: ['....#....', '.#.....#.', '...###...', '..#####..', '#.#####.#', '..#####..', '...###...', '.#.....#.', '....#....'],
  moon: ['..###...', '.##.....', '##......', '##......', '##.....#', '###...##', '.######.', '..####..'],
  arrow: ['...#...', '...##..', '######.', '#######', '######.', '...##..', '...#...'],
  pause: ['##..##', '##..##', '##..##', '##..##', '##..##', '##..##'],
  play: ['##....', '####..', '######', '######', '####..', '##....'],
} as const;

export type IconName = keyof typeof BITMAPS;

/** An icon as SVG, two CSS pixels a square, in the colour of the text around it. */
export function iconSvg(name: IconName, className = ''): string {
  const rows: readonly string[] = BITMAPS[name];
  const width = rows[0].length;
  const path = rows
    .flatMap((row, y) => [...row.matchAll(/#+/g)].map((run) => `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`))
    .join('');
  return (
    `<svg${className ? ` class="${className}"` : ''} viewBox="0 0 ${width} ${rows.length}" width="${width * 2}" height="${rows.length * 2}"` +
    ` fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><path d="${path}"/></svg>`
  );
}
