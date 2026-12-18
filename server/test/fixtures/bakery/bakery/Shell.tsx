import type { ReactNode } from 'react';
import { Link, usePath } from '../router';

const LINKS = [
  ['/', '홈'],
  ['/book', '예약'],
  ['/mine', '내 예약'],
] as const;

export const BREADS = [
  { name: '소금빵', price: 3200, note: '아침 8시에 나옵니다' },
  { name: '통밀 식빵', price: 6500, note: '하루 스무 개' },
  { name: '무화과 캄파뉴', price: 8900, note: '주말에만' },
  { name: '버터 크루아상', price: 4200, note: '오전 10시' },
  { name: '단팥빵', price: 2800, note: '직접 쑨 팥' },
  { name: '올리브 치아바타', price: 5400, note: '오후 2시' },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePath();
  return (
    <div className="min-h-full bg-[#faf6ef] text-[#2b2118]">
      <header className="flex items-center justify-between border-b border-[#e6dccb] px-6 py-4 sm:px-10">
        <Link to="/" className="text-lg font-bold tracking-tight">
          밀밭 베이커리
        </Link>
        <nav className="flex gap-5 text-sm">
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to} className={path === to ? 'font-semibold text-[#b4541a]' : 'text-[#6b5b4b]'}>
              {label}
            </Link>
          ))}
        </nav>
      </header>
      {children}
      <footer className="border-t border-[#e6dccb] px-6 py-8 text-sm text-[#6b5b4b] sm:px-10">
        밀밭 베이커리 · 화요일부터 일요일, 오전 8시부터 오후 7시 · 02-000-0000
      </footer>
    </div>
  );
}
