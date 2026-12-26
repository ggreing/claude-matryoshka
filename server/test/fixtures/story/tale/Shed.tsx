import { Shadow } from '../story';

/** Where the cart sets off from. */
export function Shed() {
  return (
    <g aria-label="헛간">
      <Shadow wide={420} />
      <rect className="ink" x="-190" y="-220" width="380" height="220" fill="#ffc93c" />
      <path className="ink" d="M-220 -210L0 -330L220 -210Z" fill="#ff6b2c" />
      <g aria-label="헛간 문">
        <rect className="ink" x="-50" y="-130" width="100" height="130" fill="#fbf8f1" />
        <circle cx="30" cy="-62" r="6" fill="#161615" />
      </g>
    </g>
  );
}
