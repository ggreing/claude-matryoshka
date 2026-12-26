import type { Screen } from './router';
import { Home } from './tale/Home';

export const screens: Screen[] = [{ name: '홈', path: '/', element: <Home /> }];
