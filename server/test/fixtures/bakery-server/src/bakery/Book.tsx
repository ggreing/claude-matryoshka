import { useEffect, useState } from 'react';
import { createBooking, listBreads } from '../api/client';
import type { Bread } from '../api/contract';
import { navigate } from '../router';
import { Shell } from './Shell';

const DAYS = ['수 18', '목 19', '금 20', '토 21', '일 22'];

export function Book() {
  const [breads, setBreads] = useState<Bread[]>([]);
  const [day, setDay] = useState(1);
  const [count, setCount] = useState<Record<string, number>>({ 소금빵: 2 });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    listBreads().then(setBreads, (e: Error) => setError(e.message));
  }, []);
  const total = breads.reduce((sum, b) => sum + b.price * (count[b.name] ?? 0), 0);
  const book = async () => {
    setSending(true);
    setError('');
    try {
      await createBooking({ name, phone, day: DAYS[day]!, items: count });
      navigate('/mine');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };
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
          {breads.map((b) => (
            <li key={b.id} className="flex items-center justify-between py-4">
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
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <input aria-label="이름" placeholder="이름" value={name} onChange={(e) => setName(e.target.value)} className="border border-[#d6c9b4] bg-white px-4 py-3" />
          <input aria-label="전화번호" placeholder="010-0000-0000" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="border border-[#d6c9b4] bg-white px-4 py-3" />
        </div>
        <div className="mt-8 flex items-center justify-between">
          <span className="text-[#6b5b4b]">합계</span>
          <b className="text-2xl tabular-nums" data-total>
            {total.toLocaleString()}원
          </b>
        </div>
        {error && <p className="mt-4 text-sm font-medium text-[#a1301b]" role="alert">{error}</p>}
        <button type="button" disabled={sending} onClick={book} className="mt-6 w-full bg-[#b4541a] py-4 text-base font-semibold text-white disabled:opacity-60">
          {DAYS[day]}일에 받기로 예약
        </button>
      </section>
    </Shell>
  );
}
