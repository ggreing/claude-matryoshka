import { type CSSProperties, type HTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react';
import { addChapter, between, chapterNames, current, shown, useTick, viewOf } from './clock';

/**
 * The page that lies over the picture is made of these. They carry what is easy to get wrong:
 * a chapter takes its length and the side of its words from the story's table, its words stay
 * in the window while it is read and are out of the way while the camera travels, they sit
 * below the picture on a phone, and a link to a chapter leads to the very place of its view.
 * Colours, type and what is inside are the app's own.
 */

export interface ChapterProps extends Omit<HTMLAttributes<HTMLElement>, 'id'> {
  children?: ReactNode;
  /** The chapter's name: the story's table has a view for it, and links (#id) lead to it. */
  id: string;
  /**
   * Without the panel: the words are written straight on the sky. For a chapter whose words
   * are a large title; the picture behind them must be empty there.
   */
  plain?: boolean;
}

/**
 * One chapter of the story: a stretch of the page, and the few words that are read while the
 * camera rests at its view. The words stand on a panel, on the side the table names; on a
 * phone they are below the picture. Keep them short: a heading, two or three sentences, at
 * most one button. A chapter with nothing inside is a stretch of the way with no words.
 *
 *   <Chapter id="making">
 *     <Reveal><h2>How one is made</h2></Reveal>
 *     <Reveal delay={90}><p>...</p></Reveal>
 *   </Chapter>
 */
export function Chapter({ children, id, plain = false, className, ...rest }: ChapterProps) {
  const ref = useRef<HTMLElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const was = useRef({ side: '', length: 0, seen: -1, shift: 2, on: null as boolean | null });
  useEffect(() => {
    const el = ref.current;
    return el ? addChapter(id, el) : undefined;
  }, [id]);
  useTick(() => {
    const el = ref.current;
    const w = was.current;
    if (!el) return;
    const v = viewOf(id);
    const side = v?.words ?? 'left';
    if (side !== w.side) {
      w.side = side;
      el.setAttribute('data-words', side);
    }
    const length = Math.max(1, v?.length ?? 1.5);
    if (length !== w.length) {
      w.length = length;
      el.style.setProperty('--story-length', String(length));
    }
    const box = words.current;
    if (!box || box.hasAttribute('data-empty')) return;
    const s = shown(id);
    const seen = Math.round(s.seen * 200) / 200;
    const shift = Math.round(s.shift * 200) / 200;
    if (seen !== w.seen || shift !== w.shift) {
      w.seen = seen;
      w.shift = shift;
      box.style.setProperty('--seen', String(seen));
      box.style.setProperty('--shift', String(shift));
      box.style.visibility = seen <= 0 ? 'hidden' : '';
    }
    // What is inside arrives once the words are mostly there, and is put back when they are gone.
    const on = w.on ? seen > 0 : seen >= 0.6;
    if (on !== w.on) {
      w.on = on;
      box.toggleAttribute('data-on', on);
    }
  }, -800);
  // With nothing inside, the words' place is kept, unseen: the chapter is there from the start,
  // and whoever writes its words is shown where they will stand.
  const empty = children === undefined || children === null || children === false;
  return (
    <section ref={ref} className="story-chapter" data-chapter={id} data-words="left">
      <span id={id} className="story-anchor" />
      <div className="story-pin">
        <div ref={words} className={`story-words${className ? ` ${className}` : ''}`} data-plain={plain ? '' : undefined} data-empty={empty ? '' : undefined} {...rest}>
          {children}
        </div>
      </div>
    </section>
  );
}

/** The bar fixed to the top of the window: the name on the left, the links on the right. Put both inside. Its words are written on the sky: they take `--story-over`, ink by day and paper by night. */
export function Bar({ children, className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <header className={`story-bar${className ? ` ${className}` : ''}`} {...rest}>
      {children}
    </header>
  );
}

/**
 * What is inside arrives with its chapter's words, rising a little as it comes. One around
 * each block of a chapter (its heading, its text, its button), each with a slightly later
 * `delay`, reads as the chapter being set down. It holds still for readers who asked for
 * less motion.
 */
export function Reveal({ children, delay = 0, className, style, ...rest }: { delay?: number } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`story-reveal${className ? ` ${className}` : ''}`} style={{ ...style, '--delay': `${delay}ms` } as CSSProperties} {...rest}>
      {children}
    </div>
  );
}

/**
 * Where the reader is on the way: one mark for each chapter, the one being read filled in,
 * each a link to its chapter, and a line that fills as the page goes. Put it in the Bar, or
 * anywhere on the page.
 */
export function Way({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  const [names, setNames] = useState<string[]>([]);
  const ref = useRef<HTMLElement>(null);
  const was = useRef({ key: '', at: '', marks: -1, done: -1 });
  useTick(() => {
    const w = was.current;
    const list = chapterNames();
    const key = list.join('\n');
    if (key !== w.key) {
      w.key = key;
      setNames(list);
    }
    const el = ref.current;
    if (!el) return;
    // The marks stand at even steps, so the line goes by chapters, not by the page's pixels.
    const b = between();
    const done = b.count < 2 ? 0 : Math.round(((b.from + b.part) / (b.count - 1)) * 1000) / 1000;
    if (done !== w.done) {
      w.done = done;
      el.style.setProperty('--done', String(done));
    }
    const at = current();
    // Said again when the marks themselves were drawn anew.
    if (at !== w.at || el.childElementCount !== w.marks) {
      w.at = at;
      w.marks = el.childElementCount;
      for (const a of el.querySelectorAll('a')) {
        if (a.getAttribute('data-chapter') === at) a.setAttribute('aria-current', 'step');
        else a.removeAttribute('aria-current');
      }
    }
  }, -700);
  return (
    <nav ref={ref} className={`story-way${className ? ` ${className}` : ''}`} aria-label="Chapters" {...rest}>
      {names.map((name) => {
        const label = viewOf(name)?.label ?? name;
        return <a key={name} href={`#${name}`} data-chapter={name} aria-label={label} title={label} />;
      })}
    </nav>
  );
}
