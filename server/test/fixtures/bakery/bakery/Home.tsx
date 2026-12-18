import { Link } from '../router';
import { BREADS, Shell } from './Shell';

export function Home() {
  return (
    <Shell>
      <section className="px-6 py-16 sm:px-10 sm:py-24">
        <p className="text-sm font-medium text-[#b4541a]">전날 오후 8시까지 예약</p>
        <h1 className="mt-3 max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl">내일 아침 빵을 오늘 맡아 둡니다</h1>
        <p className="mt-5 max-w-xl text-lg text-[#6b5b4b]">줄 서지 않아도 됩니다. 고른 빵은 이름을 적어 따로 둡니다.</p>
        <Link to="/book" className="mt-8 inline-block bg-[#2b2118] px-6 py-3 text-base font-semibold text-[#faf6ef]">
          빵 예약하기
        </Link>
      </section>
      <section className="border-t border-[#e6dccb] px-6 py-14 sm:px-10">
        <h2 className="text-2xl font-bold tracking-tight">오늘의 빵</h2>
        <ul className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-3">
          {BREADS.map((b, i) => (
            <li key={b.name}>
              <div className="aspect-[4/3] bg-[#e9dcc6]" data-tone={i % 3} />
              <div className="mt-3 flex items-baseline justify-between">
                <b className="text-lg">{b.name}</b>
                <span className="tabular-nums text-[#6b5b4b]">{b.price.toLocaleString()}원</span>
              </div>
              <p className="mt-1 text-sm text-[#6b5b4b]">{b.note}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-10 border-t border-[#e6dccb] px-6 py-14 sm:grid-cols-2 sm:px-10">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">가게 소개</h2>
          <p className="mt-4 leading-relaxed text-[#6b5b4b]">
            2016년부터 같은 자리에서 굽습니다. 밀가루와 물, 소금, 그리고 기다리는 시간으로 만듭니다. 그날 구운 빵은 그날만 팝니다.
          </p>
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">오시는 길</h2>
          <p className="mt-4 leading-relaxed text-[#6b5b4b]">서울 마포구 밀밭길 12, 1층. 망원역 2번 출구에서 걸어서 6분입니다.</p>
          <div className="mt-5 h-48 bg-[#e9dcc6]" />
        </div>
      </section>
    </Shell>
  );
}
