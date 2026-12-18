import { useEffect, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';

/** A small router on the address after "#": enough for an app of a few screens, and nothing to install. */
export interface Screen {
  name: string;
  /** Starts with "/". "/" is the first screen. */
  path: string;
  element: ReactNode;
}

const read = () => window.location.hash.replace(/^#/, '') || '/';
const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** The current address, such as "/book" or "/menu/3". */
export const usePath = () => useSyncExternalStore(subscribe, read);

/** Go to another screen from code: navigate('/book'). */
export function navigate(path: string): void {
  window.location.hash = path;
}

/** A link to another screen: <Link to="/book">Book</Link>. Anything else it is given goes to the <a>. */
export function Link({ to, children, ...rest }: { to: string } & Omit<ComponentProps<'a'>, 'href'>) {
  return (
    <a {...rest} href={`#${to}`}>
      {children}
    </a>
  );
}

/** The screen whose path is the address, or the longest path the address starts with ("/menu" for "/menu/3"). */
function match(screens: Screen[], path: string): Screen | undefined {
  return (
    screens.find((s) => s.path === path) ??
    screens
      .filter((s) => s.path !== '/' && path.startsWith(`${s.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0] ??
    screens[0]
  );
}

export function Screens({ screens }: { screens: Screen[] }) {
  const path = usePath();
  const current = match(screens, path);

  // Lets a tool that shows this app in a frame (the Matryoshka workspace) list the screens. Harmless otherwise.
  useEffect(() => {
    const list = screens.map(({ name, path }) => ({ name, path }));
    window.dispatchEvent(new CustomEvent('mx:screens', { detail: { screens: list, current: current?.path ?? null } }));
  }, [screens, current]);

  if (!current) {
    return (
      <main className="grid min-h-80 place-items-center p-10 text-center text-neutral-500">
        <p>No screens yet. They appear here as they are built.</p>
      </main>
    );
  }
  return <>{current.element}</>;
}
