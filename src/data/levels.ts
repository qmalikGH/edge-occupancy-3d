/** "Level 3", "Levels 3 and 7", "Levels 3, 7 and 12". No imports, so tools/ can use it, too. */
export function levelList(levels: readonly number[]): string {
  if (levels.length === 0) return 'no floor';
  if (levels.length === 1) return `Level ${levels[0]}`;
  return `Levels ${levels.slice(0, -1).join(', ')} and ${levels[levels.length - 1]}`;
}
