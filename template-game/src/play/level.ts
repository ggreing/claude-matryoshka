/** A level as rows of letters, one letter a tile. The parts read it; none of them owns it. */
export class Grid {
  readonly rows: string[][];
  readonly cols: number;
  constructor(rows: string[], readonly tile: number, readonly solids: string, readonly top = 0) {
    this.cols = Math.max(...rows.map((r) => r.length));
    this.rows = rows.map((r) => [...r.padEnd(this.cols, '.')]);
  }
  get width(): number { return this.cols * this.tile; }
  get height(): number { return this.top + this.rows.length * this.tile; }
  at(col: number, row: number): string { return this.rows[row]?.[col] ?? '.'; }
  /** Is the tile something to stand on or walk into? */
  solid(col: number, row: number): boolean { const c = this.at(col, row); return c !== '.' && this.solids.includes(c); }
  /** The tile a point of the world is in. */
  cell(x: number, y: number): { col: number; row: number } { return { col: Math.floor(x / this.tile), row: Math.floor((y - this.top) / this.tile) }; }
  /** The middle of a tile, in the world. */
  center(col: number, row: number): { x: number; y: number } { return { x: col * this.tile + this.tile / 2, y: this.top + row * this.tile + this.tile / 2 }; }
  /** Every tile that is not empty, with its letter and its middle. */
  each(fn: (letter: string, x: number, y: number, col: number, row: number) => void): void {
    this.rows.forEach((r, row) => r.forEach((letter, col) => { if (letter !== '.') { const p = this.center(col, row); fn(letter, p.x, p.y, col, row); } }));
  }
  /** Is there ground to walk on one step ahead, and nothing in the way? For things that patrol. */
  canWalk(x: number, y: number, dir: number, reach = this.tile * 0.55): boolean {
    const { col, row } = this.cell(x + dir * reach, y);
    return this.solid(col, row + 1) && !this.solid(col, row);
  }
}

/** Builds rows of letters from short calls, for a level too long to type as rows. */
export class Rows {
  private g: string[][];
  constructor(readonly cols: number, readonly rowCount: number) { this.g = Array.from({ length: rowCount }, () => Array<string>(cols).fill('.')); }
  put(letter: string, col: number, row: number): this { if (this.g[row] && col >= 0 && col < this.cols) this.g[row][col] = letter; return this; }
  /** A run of one letter along a row. */
  run(letter: string, from: number, to: number, row: number): this { for (let c = from; c <= to; c++) this.put(letter, c, row); return this; }
  /** A filled block from `top` down to the bottom row. */
  fill(letter: string, from: number, to: number, top: number): this { for (let r = top; r < this.rowCount; r++) this.run(letter, from, to, r); return this; }
  rows(): string[] { return this.g.map((r) => r.join('')); }
}
