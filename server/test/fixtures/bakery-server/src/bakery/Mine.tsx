import { useEffect, useState } from 'react';
import { cancelBooking, listBookings } from '../api/client';
import type { Booking } from '../api/contract';
import { Shell } from './Shell';

export function Mine() {
  const [list, setList] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const load = () => listBookings().then(setList, (e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  return (
    <Shell>
      <section className="px-6 py-12 sm:px-10">
        <h1 className="text-3xl font-bold tracking-tight">내 예약</h1>
        {error && <p className="mt-6 text-sm font-medium text-[#a1301b]" role="alert">{error}</p>}
        {list && list.length === 0 && <p className="mt-6 text-[#6b5b4b]">아직 예약이 없습니다.</p>}
        <ul className="mt-6 divide-y divide-[#e6dccb] border-y border-[#e6dccb]">
          {(list ?? []).map((b) => (
            <li key={b.id} className="flex items-center justify-between py-4">
              <div>
                <b>{b.day}</b>
                <span className="ml-3 text-sm text-[#6b5b4b]">
                  {b.name} · {Object.entries(b.items).map(([k, n]) => `${k} ${n}`).join(' · ')}
                </span>
              </div>
              <button type="button" className="border border-[#d6c9b4] px-3 py-1.5 text-sm" onClick={() => cancelBooking(b.id).then(load, (e: Error) => setError(e.message))}>
                취소
              </button>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
