import { useState } from 'react';
import { BREADS, Shell } from './Shell';

const DAYS = ['수 18', '목 19', '금 20', '토 21', '일 22'];

export function Book() {
  const [day, setDay] = useState(1);
  const [count, setCount] = useState<Record<string, number>>({ 소금빵: 2 });
  const total = BREADS.reduce((sum, b) => sum + b.price * (count[b.name] ?? 0), 0);
  return (
    <Shell>
      <section className="px-6 py-12 sm:px-10">
        <h1 className="text-3xl font-bold tracking-tight">예약</h1>
        <p className="mt-2 text-[#6b5b4b]">받으실 날 전날 오후 8시에 마감합니다.</p>
        <h2 className="mt-10 text-sm font-semibold text-[#6b5b4b]">받으실 날</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {DAYS.map((d, i) => (
            <button key={d} type="button" onClick={() => setDay(i)} className={`border px-4 py-2 text-sm ${i === day ? 'border-[#2b2118] bg-[#2b2118] text-[#faf6ef]' : 'border-[#d6c9b4]'}`}>
              {d}
            </button>
          ))}
        </div>
        <h2 className="mt-10 text-sm font-semibold text-[#6b5b4b]">빵</h2>
        <ul className="mt-3 divide-y divide-[#e6dccb] border-y border-[#e6dccb]">
          {BREADS.map((b) => (
            <li key={b.name} className="flex items-center justify-between py-4">
              <div>
                <b>{b.name}</b>
                <span className="ml-3 tabular-nums text-sm text-[#6b5b4b]">{b.price.toLocaleString()}원</span>
              </div>
              <div className="flex items-center gap-3">
                <button type="button" aria-label={`${b.name} 하나 빼기`} className="size-8 border border-[#d6c9b4]" onClick={() => setCount({ ...count, [b.name]: Math.max(0, (count[b.name] ?? 0) - 1) })}>
                  −
                </button>
                <span className="w-5 text-center tabular-nums">{count[b.name] ?? 0}</span>
                <button type="button" aria-label={`${b.name} 하나 더`} className="size-8 border border-[#d6c9b4]" onClick={() => setCount({ ...count, [b.name]: (count[b.name] ?? 0) + 1 })}>
                  +
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex items-center justify-between">
          <span className="text-[#6b5b4b]">합계</span>
          <b className="text-2xl tabular-nums" data-total>
            {total.toLocaleString()}원
          </b>
        </div>
        <button type="button" className="mt-6 w-full bg-[#b4541a] py-4 text-base font-semibold text-white">
          {DAYS[day]}일에 받기로 예약
        </button>
      </section>
    </Shell>
  );
}
