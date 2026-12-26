import { useRef } from 'react';
import { move, usePlace, useTick } from '../story';

/** What travels: a cart whose wheels turn by the way it has come. */
export function Cart() {
  const here = usePlace();
  const wheel = useRef<SVGGElement>(null);
  useTick(() => {
    move(wheel.current, { rotate: here.x * 1.2, origin: [0, -30] });
  });
  return (
    <g aria-label="수레">
      <rect className="ink" x="-70" y="-110" width="140" height="70" rx="10" fill="#5aa9e6" />
      <g ref={wheel}>
        <circle className="ink" cx="0" cy="-30" r="30" fill="#fbf8f1" />
        <path className="ink-thin" d="M0 -60V0M-30 -30H30" fill="none" />
      </g>
    </g>
  );
}
