import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { calm } from './motion';
import './page.css';

/**
 * The page that lies over the scene is made of these. They carry what is easy to get wrong:
 * a chapter is one window tall, its words keep to one side of the subject on a wide window and
 * sit below it, on a fade, on a phone; the words leave while the page travels to the next
 * chapter; the bar at the top keeps the chapters' words out of its links. Colours, type and what is inside are the app's own.
 */

/**
 * One chapter of the page: one window tall, with its words in a column. `side` is where the
 * words sit on a wide window: the side the subject is not at that point of the camera's path.
 * `low` puts them at the bottom instead of the middle. On a phone they are always below.
 * Give it an `id` for the menu to link to.
 *
 *   <Chapter id="making" side="right">
 *     <Reveal><h2>How one is made</h2></Reveal>
 *     <Reveal delay={120}><p>...</p></Reveal>
 *   </Chapter>
 */
export function Chapter({ children, side = 'left', low = false, id, className, ...rest }: { children: ReactNode; side?: 'left' | 'right' | 'center'; low?: boolean; id?: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  // The words are there while their chapter fills the window, and gone while the page travels
  // to the next one: the camera moves then, and the subject passes behind where they were.
  useEffect(() => {
    const el = ref.current;
    if (!el || calm()) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = el.getBoundingClientRect();
      const tall = window.innerHeight;
      const seen = Math.max(0, Math.min(box.bottom, tall) - Math.max(box.top, 0)) / Math.max(1, Math.min(box.height, tall));
      const k = Math.min(1, Math.max(0, (seen - 0.55) / 0.3));
      el.style.setProperty('--seen', String(k * k * (3 - 2 * k)));
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', soon);
      window.removeEventListener('resize', soon);
      el.style.removeProperty('--seen');
    };
  }, []);
  return (
    <section ref={ref} id={id} className={`scene-chapter${className ? ` ${className}` : ''}`} data-side={side} data-low={low ? '' : undefined} {...rest}>
      <div className="scene-words">{children}</div>
    </section>
  );
}

/** The bar fixed to the top of the window: the name on the left, the links on the right. Put both inside. */
export function Bar({ children, className, ...rest }: { children: ReactNode; className?: string }) {
  return (
    <header className={`scene-bar${className ? ` ${className}` : ''}`} {...rest}>
      {children}
    </header>
  );
}

/**
 * What is inside arrives when the reader reaches it, rising a little as it fades in. One
 * around each block of a chapter (its heading, its text, its button), each with a slightly
 * later `delay`, reads as the chapter being set down. It holds still for readers who asked
 * for less motion.
 */
export function Reveal({ children, delay = 0, className, style, ...rest }: { children: ReactNode; delay?: number; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(() => calm() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          watch.disconnect();
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [seen]);
  return (
    <div ref={ref} className={`scene-reveal${className ? ` ${className}` : ''}`} data-seen={seen} style={{ ...style, transitionDelay: `${delay}ms` }} {...rest}>
      {children}
    </div>
  );
}
