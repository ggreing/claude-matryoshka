import { Bar, Chapter, Follow, Ground, Reveal, Spot, Story, type View, Way } from '../story';
import { Cart } from './Cart';
import { Lamp } from './Lamp';
import { Mill } from './Mill';
import { Shed } from './Shed';

const VIEWS: View[] = [
  { chapter: 'start', x: 0, wide: 700, tall: 520, words: 'left', sky: '#f6efe1', label: '출발' },
  { chapter: 'mill', x: 1800, wide: 900, tall: 640, words: 'right', sky: '#d6ecf3', label: '방앗간' },
  { chapter: 'lamp', x: 3600, wide: 600, tall: 520, follow: -180, words: 'left', sky: '#2b3158', label: '도착' },
];

export function Home() {
  return (
    <main>
      <Story views={VIEWS} label="수레가 헛간에서 방앗간을 지나 가로등까지 갑니다.">
        <Ground />
        <Spot x={0}>
          <Shed />
        </Spot>
        <Spot x={1800}>
          <Mill />
        </Spot>
        <Spot x={3600}>
          <Lamp />
        </Spot>
        <Follow dx={-290} from={-320} to={3500} until="lamp" lag={0}>
          <Cart />
        </Follow>
      </Story>
      <Bar>
        <a href="#start">수레 이야기</a>
        <Way />
      </Bar>
      <Chapter id="start">
        <Reveal>
          <h1>헛간을 나섭니다</h1>
        </Reveal>
      </Chapter>
      <Chapter id="mill">
        <Reveal>
          <h2>방앗간을 지납니다</h2>
        </Reveal>
      </Chapter>
      <Chapter id="lamp">
        <Reveal>
          <h2>불이 켜집니다</h2>
        </Reveal>
      </Chapter>
    </main>
  );
}
