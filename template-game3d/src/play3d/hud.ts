export type Corner = 'top-left' | 'top' | 'top-right' | 'left' | 'middle' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export interface WordsOptions { size?: number; color?: string; weight?: number; font?: string; shadow?: boolean }

/**
 * The words and numbers over the game: the score, the hearts, a hint, the banner at the end.
 * They are elements of the page, laid over the picture in nine places, so they stay sharp at
 * any size and take the page's fonts. Sizes are in thousandths of the picture's height.
 */
export class Hud {
  private places = new Map<Corner, HTMLElement>();
  constructor(readonly layer: HTMLElement, private mark: (el: HTMLElement) => void) {}
  private place(at: Corner): HTMLElement {
    let el = this.places.get(at);
    if (el) return el;
    el = document.createElement('div');
    const v = at.startsWith('top') ? 'top:3%' : at.startsWith('bottom') ? 'bottom:3%' : 'top:50%', h = at.endsWith('left') ? 'left:2.5%' : at.endsWith('right') ? 'right:2.5%' : 'left:50%';
    const shift = `translate(${at.endsWith('left') || at.endsWith('right') ? '0' : '-50%'}, ${at.startsWith('top') || at.startsWith('bottom') ? '0' : '-50%'})`;
    const align = at.endsWith('left') ? 'flex-start' : at.endsWith('right') ? 'flex-end' : 'center';
    el.style.cssText = `position:absolute;${v};${h};transform:${shift};display:flex;flex-direction:column;gap:0.6cqh;align-items:${align};text-align:${at.endsWith('left') ? 'left' : at.endsWith('right') ? 'right' : 'center'};pointer-events:none;`;
    this.layer.appendChild(el); this.places.set(at, el);
    return el;
  }
  /** A line of words in one of the nine places. Returns what sets it anew: `const score = hud.words('top-left', '0'); score('120')`. */
  words(at: Corner, text: string, o: WordsOptions = {}): ((text: string) => void) & { el: HTMLElement } {
    const el = document.createElement('div');
    el.style.cssText = `font-weight:${o.weight ?? 700};font-size:${(o.size ?? 34) / 10}cqh;font-family:${o.font ?? 'inherit'};color:${o.color ?? '#ffffff'};white-space:pre-line;line-height:1.15;${o.shadow === false ? '' : 'text-shadow:0 0.25cqh 0 rgba(0,0,0,0.45);'}transition:transform 120ms ease-out;`;
    el.textContent = text; this.mark(el); this.place(at).appendChild(el);
    const set = ((next: string) => { if (el.textContent !== next) el.textContent = next; }) as ((text: string) => void) & { el: HTMLElement };
    set.el = el; return set;
  }
  /** A bar that fills: health, a timer, a charge. Returns what sets it, from 0 to 1. */
  bar(at: Corner, o: { width?: number; color?: string; back?: string } = {}): (share: number) => void {
    const el = document.createElement('div'), fill = document.createElement('div');
    el.style.cssText = `width:${(o.width ?? 240) / 10}cqh;height:1.8cqh;background:${o.back ?? 'rgba(0,0,0,0.45)'};border-radius:1cqh;overflow:hidden;`;
    fill.style.cssText = `height:100%;width:100%;background:${o.color ?? '#ffffff'};transform-origin:left;transition:transform 140ms ease-out;`;
    el.appendChild(fill); this.mark(el); this.place(at).appendChild(el);
    return (share) => { fill.style.transform = `scaleX(${Math.max(0, Math.min(1, share))})`; };
  }
  /** Make an element jump for a moment: the number that just changed. */
  bump(el: HTMLElement, by = 1.3): void { el.style.transform = `scale(${by})`; setTimeout(() => { el.style.transform = ''; }, 130); }
  /** The large words in the middle: the title, "You win", with a smaller line under them. Returns what takes it away. */
  banner(title: string, under = '', o: { color?: string; back?: string } = {}): () => void {
    const el = document.createElement('div');
    el.style.cssText = `display:flex;flex-direction:column;gap:1.6cqh;align-items:center;padding:3cqh 5cqh;background:${o.back ?? 'rgba(10,10,16,0.55)'};color:${o.color ?? '#ffffff'};animation:mx-banner 420ms cubic-bezier(.2,1.4,.4,1) both;`;
    const a = document.createElement('div'); a.style.cssText = 'font-weight:800;font-size:9cqh;letter-spacing:-0.02em;line-height:1;'; a.textContent = title; el.appendChild(a);
    if (under) { const b = document.createElement('div'); b.style.cssText = 'font-weight:600;font-size:3cqh;opacity:0.86;white-space:pre-line;text-align:center;'; b.textContent = under; el.appendChild(b); }
    this.mark(el); this.place('middle').appendChild(el);
    return () => el.remove();
  }
  clear(): void { for (const el of this.places.values()) el.remove(); this.places.clear(); }
}
