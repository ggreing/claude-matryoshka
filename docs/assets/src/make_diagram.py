"""Writes docs/assets/how-it-works.<lang>.svg, the README's "how it works" drawing, in four languages.
Run: python3 docs/assets/src/make_diagram.py (from the repository root)."""
import os
from xml.sax.saxutils import escape

T = {
 'en': dict(you='You', you_sub='"a bakery booking site"',
   worker='Worker', worker_sub='your Claude Code session', w=['writes the plan', 'splits each screen into pieces', 'starts the agents'],
   agents='Agents 1 … N', agents_sub='one file each, all at once', proxy='Proxy', proxy_sub='answers decisions in your place',
   ws='Workspace', ws_sub='in your browser', s=['the app itself, as it is built', 'a pointer for every agent', 'a timeline row per agent'],
   saves='saves', memo_short='memo', memo='memo = task, picked up in seconds', press='press anything, leave a memo',
   server='Matryoshka server · 127.0.0.1', server_sub='hands out work · knows who edits which file · runs your app and its API'),
 'ko': dict(you='나', you_sub='"동네 빵집 예약 사이트"',
   worker='작업자', worker_sub='내 Claude Code 세션', w=['기획서를 쓴다', '화면을 조각으로 나눈다', '에이전트를 띄운다'],
   agents='에이전트 1 … N', agents_sub='한 명이 파일 하나, 동시에', proxy='대리인', proxy_sub='결정을 나 대신 답한다',
   ws='작업 화면', ws_sub='내 브라우저', s=['만들어지는 앱 그 자체', '에이전트마다 포인터', '에이전트마다 타임라인'],
   saves='저장', memo_short='메모', memo='메모 = 태스크, 몇 초 안에 시작', press='아무 곳이나 눌러 메모',
   server='Matryoshka 서버 · 127.0.0.1', server_sub='일을 나눠 준다 · 누가 어느 파일을 고치는지 안다 · 앱과 API를 띄운다'),
 'ja': dict(you='あなた', you_sub='「パン屋の予約サイト」',
   worker='ワーカー', worker_sub='あなたの Claude Code セッション', w=['企画書を書く', '画面をピースに分ける', 'エージェントを起動する'],
   agents='エージェント 1 … N', agents_sub='1人1ファイル、同時に', proxy='代理人', proxy_sub='判断をあなたの代わりに答える',
   ws='ワークスペース', ws_sub='あなたのブラウザ', s=['作られていくアプリそのもの', 'エージェントごとのポインター', 'エージェントごとのタイムライン'],
   saves='保存', memo_short='メモ', memo='メモ = タスク、数秒で着手', press='どこでも押してメモ',
   server='Matryoshka サーバー · 127.0.0.1', server_sub='仕事を配る · 誰がどのファイルを編集中か把握 · アプリと API を起動'),
 'zh-CN': dict(you='你', you_sub='“面包店预约网站”',
   worker='主控', worker_sub='你的 Claude Code 会话', w=['撰写规划', '把每个页面拆成片段', '启动智能体'],
   agents='智能体 1 … N', agents_sub='每人一个文件，同时进行', proxy='代理', proxy_sub='替你回答决策',
   ws='工作台', ws_sub='在你的浏览器里', s=['正在构建的应用本身', '每个智能体一个指针', '每个智能体一行时间线'],
   saves='保存', memo_short='备注', memo='备注 = 任务，几秒内开工', press='点任意位置留备注',
   server='Matryoshka 服务器 · 127.0.0.1', server_sub='分配工作 · 知道谁在改哪个文件 · 运行应用和 API'),
}
BG, CELL, LINE, CTRL, INK, SUB, DIM, ME = '#0e0e0d', '#161615', '#292927', '#3d3d3a', '#ecebe6', '#a6a59f', '#888781', '#ff6b2c'
AG = ['#9ac1ff', '#c0b3ff', '#62d8c6', '#efb656', '#fea3b3', '#77db88']
FONT = "Pretendard, 'Apple SD Gothic Neo', 'Hiragino Sans', 'PingFang SC', 'Malgun Gothic', 'Yu Gothic', 'Microsoft YaHei', 'Noto Sans CJK KR', 'Noto Sans', system-ui, sans-serif"
MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"

def text(x, y, s, size=15, fill=INK, weight=400, anchor='start', mono=False):
    return (f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}" '
            f'font-family="{MONO if mono else FONT}">{escape(s)}</text>')
def box(x, y, w, h, stroke=CTRL, fill=CELL):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
def arrow(x1, y1, x2, y2, c=SUB, w=2):
    import math
    a = math.atan2(y2 - y1, x2 - x1); L = 10
    p1 = (x2 - L * math.cos(a - 0.45), y2 - L * math.sin(a - 0.45)); p2 = (x2 - L * math.cos(a + 0.45), y2 - L * math.sin(a + 0.45))
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{c}" stroke-width="{w}"/>'
            f'<path d="M{x2},{y2} L{p1[0]:.1f},{p1[1]:.1f} L{p2[0]:.1f},{p2[1]:.1f} Z" fill="{c}"/>')
def pointer(x, y, c, tag):
    return (f'<path d="M{x},{y} l0,15 l4,-4 l3,6 l2.4,-1.2 l-3,-5.8 l5.4,-0.4 z" fill="{c}" stroke="{BG}" stroke-width="1"/>'
            f'<rect x="{x+12}" y="{y+14}" width="24" height="15" fill="{c}"/>' + text(x + 24, y + 26, tag, 11, '#0e0e0d', 700, 'middle', True))

def draw(t):
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 600" width="1200" height="600">', f'<rect width="1200" height="600" fill="{BG}"/>']
    # You
    o += [box(40, 40, 260, 112, ME), text(60, 72, t['you'], 19, ME, 700), text(60, 100, '/matryoshka:start', 14, INK, mono=True),
          text(60, 126, t['you_sub'], 14, SUB)]
    o += [arrow(170, 152, 170, 172)]
    # Worker
    o += [box(40, 176, 260, 196), text(60, 210, t['worker'], 19, INK, 700), text(60, 234, t['worker_sub'], 14, DIM)]
    for i, s in enumerate(t['w']):
        o += [f'<rect x="60" y="{259 + i*34}" width="6" height="6" fill="{SUB}"/>', text(76, 266 + i * 34, s, 15, SUB)]
    o += [arrow(300, 274, 354, 274)]
    # Agents
    o += [box(358, 40, 300, 332), text(378, 74, t['agents'], 19, INK, 700), text(378, 98, t['agents_sub'], 14, DIM)]
    files = ['Header.tsx', 'BreadPicker.tsx', 'PickupDate.tsx', 'CustomerForm.tsx', 'SubmitBar.tsx', 'routes/bookings.ts']
    for i, f in enumerate(files):
        y = 124 + i * 38
        o += [f'<rect x="378" y="{y}" width="14" height="14" fill="{AG[i]}"/>', text(400, y + 12, f'0{i+1}', 13, SUB, 600, mono=True),
              text(428, y + 12, f, 13, INK, mono=True), f'<rect x="378" y="{y+21}" width="260" height="3" fill="{LINE}"/>',
              f'<rect x="378" y="{y+21}" width="{70 + (i * 53) % 170}" height="3" fill="{AG[i]}"/>']
    # Proxy
    o += [box(358, 392, 300, 64), text(378, 420, t['proxy'], 16, INK, 700), text(378, 443, t['proxy_sub'], 14, DIM)]
    o += [f'<line x1="508" y1="372" x2="508" y2="392" stroke="{CTRL}" stroke-width="1.5" stroke-dasharray="4 4"/>']
    # saves → workspace
    o += [arrow(658, 150, 726, 150), text(692, 138, t['saves'], 13, DIM, anchor='middle')]
    # Workspace
    o += [box(730, 40, 430, 416), text(750, 74, t['ws'], 19, INK, 700), text(750, 98, t['ws_sub'], 14, DIM)]
    o += [box(750, 116, 390, 196, LINE, '#fbf6ee')]
    o += [f'<rect x="770" y="134" width="170" height="16" fill="#e9dcc6"/>', f'<rect x="770" y="164" width="350" height="10" fill="#efe5d4"/>',
          f'<rect x="770" y="190" width="110" height="64" fill="#f3e9d8"/>', f'<rect x="890" y="190" width="110" height="64" fill="#f3e9d8"/>',
          f'<rect x="1010" y="190" width="110" height="64" fill="#f3e9d8"/>', f'<rect x="770" y="270" width="350" height="26" fill="#d07a3a"/>',
          f'<rect x="886" y="186" width="118" height="72" fill="none" stroke="{AG[1]}" stroke-width="2"/>',
          pointer(990, 236, AG[1], '02'), pointer(925, 140, AG[0], '01'), pointer(1080, 280, AG[4], '05'),
          f'<rect x="946" y="128" width="20" height="20" fill="{ME}"/>' + text(956, 143, '1', 13, '#1b0c03', 700, 'middle', True)]
    for i, s in enumerate(t['s']):
        o += [f'<rect x="750" y="{337 + i*34}" width="6" height="6" fill="{SUB}"/>', text(766, 344 + i * 34, s, 15, SUB)]
    # memo loop back to the agents
    o += [arrow(748, 290, 662, 290, ME, 2.5), text(704, 278, t['memo_short'], 13, ME, 600, 'middle')]
    o += [text(700, 476, t['press'] + '  →  ' + t['memo'], 15, ME, 600)]
    # Server
    o += [box(40, 500, 1120, 72, CTRL, '#121211'), text(60, 530, t['server'], 16, INK, 700), text(60, 554, t['server_sub'], 14, DIM)]
    for x in (170, 508, 945):
        o += [f'<line x1="{x}" y1="{456 if x != 170 else 372}" x2="{x}" y2="500" stroke="{CTRL}" stroke-width="1.5" stroke-dasharray="4 4"/>']
    o += ['</svg>']
    return '\n'.join(o) + '\n'

root = os.path.join(os.path.dirname(__file__), '..')
for lang, t in T.items():
    open(os.path.join(root, f'how-it-works.{lang}.svg'), 'w', encoding='utf-8').write(draw(t))
print('ok')
