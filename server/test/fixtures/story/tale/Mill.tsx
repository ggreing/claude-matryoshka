import { useRef } from 'react';
import { move, Shadow, useTick, view } from '../story';

/** A windmill halfway. Its sails turn with the way the camera has come, so they hold still while the page does. */
export function Mill() {
  const sails = useRef<SVGGElement>(null);
  useTick(() => {
    move(sails.current, { rotate: view.x * 0.05, origin: [0, -330] });
  });
  return (
    <g aria-label="방앗간">
      <Shadow wide={220} />
      <path className="ink" d="M-70 0L-44 -330H44L70 0Z" fill="#fbf8f1" />
      <g ref={sails} aria-label="날개">
        {[0, 90, 180, 270].map((turn) => (
          <path key={turn} className="ink" d="M-13 -340l-11 -190h48l-11 190Z" fill="#ff6b2c" transform={`rotate(${turn} 0 -330)`} />
        ))}
        <circle className="ink" cx="0" cy="-330" r="15" fill="#161615" />
      </g>
    </g>
  );
}
