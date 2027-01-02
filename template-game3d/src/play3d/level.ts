/**
 * A level drawn as rows of letters, seen from above: one letter is one square of the floor.
 * `new Plan(['#####', '#p.c#', '#####'], 2)` is a room five squares wide, each two metres.
 * The middle of the drawing is the middle of the world.
 */
export class Plan {
  readonly cols: number;
  readonly depth: number;
  constructor(readonly rows: string[], readonly tile = 2) { this.cols = Math.max(...rows.map((r) => r.length)); this.depth = rows.length; }
  /** The letter at a place in the world, or a space outside the drawing. */
  at(x: number, z: number): string { const [c, r] = this.cell(x, z); return this.rows[r]?.[c] ?? ' '; }
  /** Which square a place is in: [column, row]. */
  cell(x: number, z: number): [number, number] { return [Math.floor(x / this.tile + this.cols / 2), Math.floor(z / this.tile + this.depth / 2)]; }
  /** The middle of a square, in the world: [x, z]. */
  center(col: number, row: number): [number, number] { return [(col - this.cols / 2 + 0.5) * this.tile, (row - this.depth / 2 + 0.5) * this.tile]; }
  /** Every square, with its letter and the middle of it. */
  each(fn: (letter: string, x: number, z: number, col: number, row: number) => void): void {
    this.rows.forEach((line, row) => { for (let col = 0; col < this.cols; col++) { const [x, z] = this.center(col, row); fn(line[col] ?? ' ', x, z, col, row); } });
  }
  /** Where the first square with this letter is: [x, z]. */
  find(letter: string): [number, number] | null { for (let row = 0; row < this.depth; row++) { const col = this.rows[row]!.indexOf(letter); if (col >= 0) return this.center(col, row); } return null; }
  /**
   * The squares of one letter joined into as few long boxes as it takes, each [x, z, width, depth]:
   * a wall of ten squares is one box, not ten.
   */
  runs(letter: string): [number, number, number, number][] {
    const out: [number, number, number, number][] = [], used = this.rows.map((r) => Array.from({ length: this.cols }, (_, c) => r[c] !== letter));
    for (let row = 0; row < this.depth; row++) for (let col = 0; col < this.cols; col++) {
      if (used[row]![col]) continue;
      let w = 1; while (col + w < this.cols && !used[row]![col + w]) w++;
      let d = 1; while (row + d < this.depth && Array.from({ length: w }, (_, i) => used[row + d]![col + i]).every((u) => !u)) d++;
      for (let r = row; r < row + d; r++) for (let c = col; c < col + w; c++) used[r]![c] = true;
      const [x0, z0] = this.center(col, row);
      out.push([x0 + ((w - 1) * this.tile) / 2, z0 + ((d - 1) * this.tile) / 2, w * this.tile, d * this.tile]);
    }
    return out;
  }
}
