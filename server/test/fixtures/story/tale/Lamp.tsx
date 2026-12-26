import { useRef } from 'react';
import { arrive, move, useTick } from '../story';

/** The lamp at the end of the way: it comes on as the camera arrives. */
export function Lamp() {
  const glow = useRef<SVGCircleElement>(null);
  useTick(() => {
    move(glow.current, { opacity: arrive('lamp', 0.6, 0.95), origin: 'center' });
  });
  return (
    <g aria-label="가로등">
      <rect className="ink" x="-9" y="-300" width="18" height="300" fill="#161615" />
      <circle ref={glow} cx="0" cy="-330" r="70" fill="#ffc93c" opacity="0.4" />
      <circle className="ink" cx="0" cy="-330" r="34" fill="#fbf8f1" />
    </g>
  );
}
