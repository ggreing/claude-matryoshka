import { BREADS, Shell } from './Shell';

const ORDERS = [
  ['08:10', '김*연', '소금빵 2 · 단팥빵 4'],
  ['08:30', '박*호', '통밀 식빵 1'],
  ['09:00', '이*진', '버터 크루아상 6'],
  ['10:20', '최*아', '무화과 캄파뉴 1 · 소금빵 3'],
];

export function Admin() {
  return (
    <Shell>
      <section className="px-6 py-12 sm:px-10">
        <h1 className="text-3xl font-bold tracking-tight">오늘 예약</h1>
        <table className="mt-8 w-full text-left text-sm">
          <thead className="text-[#6b5b4b]">
            <tr className="border-b border-[#d6c9b4]">
              <th className="py-2 font-medium">시간</th>
              <th className="py-2 font-medium">이름</th>
              <th className="py-2 font-medium">빵</th>
            </tr>
          </thead>
          <tbody>
            {ORDERS.map(([time, name, what]) => (
              <tr key={time} className="border-b border-[#e6dccb]">
                <td className="py-3 tabular-nums">{time}</td>
                <td className="py-3">{name}</td>
                <td className="py-3">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 className="mt-12 text-xl font-bold tracking-tight">품절 처리</h2>
        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          {BREADS.map((b) => (
            <li key={b.name} className="flex items-center justify-between border border-[#d6c9b4] px-4 py-3">
              <span>{b.name}</span>
              <span className="text-sm text-[#6b5b4b]">판매 중</span>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
