import type { Screen } from './router';
import { Admin } from './bakery/Admin';
import { Book } from './bakery/Book';
import { Home } from './bakery/Home';
import { Mine } from './bakery/Mine';

export const screens: Screen[] = [
  { name: '홈', path: '/', element: <Home /> },
  { name: '예약', path: '/book', element: <Book /> },
  { name: '내 예약', path: '/mine', element: <Mine /> },
  { name: '관리', path: '/admin', element: <Admin /> },
];
