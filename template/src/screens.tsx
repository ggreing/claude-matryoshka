import type { Screen } from './router';

/**
 * Every screen of the app: its name, its address, and what it shows.
 * The first one is the screen the app opens on.
 *
 *   { name: 'Home', path: '/', element: <Home /> },
 *   { name: 'Booking', path: '/book', element: <Booking /> },
 */
export const screens: Screen[] = [];
