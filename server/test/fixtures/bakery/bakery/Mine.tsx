import { Shell } from './Shell';

export function Mine() {
  return (
    <Shell>
      <section className="px-6 py-12 sm:px-10">
        <h1 className="text-3xl font-bold tracking-tight">내 예약</h1>
        <p className="mt-6 text-[#6b5b4b]">아직 예약이 없습니다.</p>
      </section>
    </Shell>
  );
}
