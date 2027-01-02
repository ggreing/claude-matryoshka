<p align="center"><img src=".claude-plugin/icon.png" width="104" alt="Matryoshka"></p>

<h1 align="center">Matryoshka</h1>

<p align="center"><b>Claude Code로 앱을 만들 때, 다 될 때까지 기다리지 않게.</b><br>
여러 에이전트가 동시에 만들고, 그 앱이 만들어지는 모습을 브라우저에서 보다가,<br>아무 곳이나 눌러 메모를 남기면 작업이 멈추지 않은 채 그게 태스크가 됩니다.</p>

<p align="center"><a href="README.md">English</a> · <b>한국어</b> · <a href="README.ja.md">日本語</a> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
<a href="https://www.npmjs.com/package/claude-matryoshka"><img src="https://img.shields.io/npm/v/claude-matryoshka?color=ff6b2c&label=npm" alt="npm"></a>
<img src="https://img.shields.io/badge/Claude%20Code-plugin-161615" alt="Claude Code plugin">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-161615" alt="MIT"></a>
</p>

<p align="center"><img src="docs/assets/gif/build.gif" width="100%" alt="작업 화면에서 에이전트 7명이 한 화면을 동시에 만드는 모습"></p>
<p align="center"><sub>실제 Claude Code 세션, 에이전트 10명 설정. 한 화면의 조각 7개를 동시에 만듭니다. 저장할 때마다 쓰인 순서대로 그려지고, 에이전트마다 자기 포인터가 바꾼 요소로 갑니다.</sub></p>

## 왜 만들었나

그냥 Claude Code로는 앱을 설명하고, 전부 만들어질 때까지 기다렸다가, 보고, 고칠 점을 말하고, 또 기다립니다. Matryoshka는 그 기다리는 시간을 방향을 잡는 시간으로 바꿉니다. 첫 파일부터 앱이 화면에 있고, 바꾸고 싶은 것은 다른 에이전트들이 계속 만드는 동안 에이전트 한 명에게 넘어갑니다.

## 무엇을 하나

<table>
<tr>
<td width="33%" valign="top"><img src="docs/assets/icons/parallel.svg" width="36"><br><b>여러 에이전트가 동시에</b><br>메인 세션이 화면마다 파일 하나씩의 조각으로 나누고, 에이전트 1~20명(기본 10명)이 백그라운드에서 동시에 만듭니다.</td>
<td width="33%" valign="top"><img src="docs/assets/icons/live.svg" width="36"><br><b>진짜 앱을 실시간으로</b><br>작업 화면에 만들어지는 실제 앱이 뜨고, 에이전트마다 고치는 요소 위에 포인터가, 아래에 타임라인 한 줄이 있습니다.</td>
<td width="33%" valign="top"><img src="docs/assets/icons/memo.svg" width="36"><br><b>누르면 태스크</b><br>아무 요소나 누르고 원하는 것을 적으면, 그 파일을 만드는 에이전트가 몇 초 안에 받습니다. 그 때문에 멈추는 것은 없습니다.</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/proxy.svg" width="36"><br><b>결정이 작업을 막지 않음</b><br>작은 대리인 모델이 나 대신 선택에 답합니다. 확신이 낮은 답도 일단 반영하고 보여 주며, 바꾸면 그 부분만 다시 만듭니다.</td>
<td valign="top"><img src="docs/assets/icons/server.svg" width="36"><br><b>서버가 있는 앱</b><br>기획에 데이터가 필요하면 앱에 내 컴퓨터에서 도는 API(Hono, Node 내장 SQLite)가 생기고, 앱이 보낸 요청이 모두 보이며 요청에도 메모를 남길 수 있습니다.</td>
<td valign="top"><img src="docs/assets/icons/check.svg" width="36"><br><b>오류가 태스크로</b><br>6초 넘게 남아 있는 빌드·화면 오류는 그 파일을 만든 에이전트에게 갑니다. 다음 저장에서 사라지는 오류는 버립니다.</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/wake.svg" width="36"><br><b>쉬다가 깨어남</b><br>할 일이 없으면 메인 세션이 쉬고 사용량을 쓰지 않습니다. 메모를 남기면 몇 초 안에 저절로 깨어납니다.</td>
<td valign="top"><img src="docs/assets/icons/reference.svg" width="36"><br><b>참고 사이트</b><br>메모에 주소를 넣으면 서버가 내 Chrome이나 Edge로 그 페이지를 찍고, 에이전트는 그 그림을 본 뒤에 고칩니다.</td>
<td valign="top"><img src="docs/assets/icons/record.svg" width="36"><br><b>작업 기록</b><br>완료를 누르면 일한 시간, 조각마다 만든 에이전트, 메모마다 고친 에이전트와 걸린 시간, 모든 결정을 한 페이지로 보여 줍니다.</td>
</tr>
</table>

## 어떻게 동작하나

<p align="center"><img src="docs/assets/how-it-works.ko.svg" width="100%" alt="내가 시작하면 작업자가 기획하고 화면을 나누고, 에이전트가 파일 하나씩 만들고, 작업 화면이 앱을 보여 주고, 메모는 에이전트에게 돌아간다"></p>

1. **`/matryoshka:start "…"`** 를 치면 기획부터 시작하고, 기획은 사용자와 함께 합니다. 기획이 가장 오래 걸리고 가장 중요한 작업입니다. 메인 세션(*작업자*)이 기획을 열 단계 이상(목적, 대상, 레퍼런스, 핵심 아이디어, 범위와 분량, 구조, 내용, 콘티, 규칙, 모습, 소리와 움직임, 데이터, 만드는 방법)으로 나눠 쓰고, 단계마다 작업 공간에서 질문하며, 한 번으로 부족한 단계는 4-1, 4-2, … 로 더 깊이 묻습니다. 모든 단계를 승인하기 전에는 아무것도 만들지 않습니다. (짧은 기획을 작업자 혼자 쓰게 하려면 시작 화면에서 “작업자가 혼자”를 고르세요.)
2. **콘티가 약속입니다.** 만들 것의 모든 순간이 한 컷입니다: 보이는 것, 하는 것, 실제 문구, 길이. 에이전트에게 주는 조각마다 자기가 만들 컷의 번호가 붙고, 아직 어떤 조각도 만들지 않는 컷을 서버가 알려 줍니다.
3. **작업자가 화면마다 컴포넌트 파일 하나씩의 조각으로 나누고,** 공용 파일은 직접 먼저 쓴 다음 에이전트를 백그라운드로 띄웁니다. 다른 에이전트가 잡고 있는 파일의 편집은 훅이 거부하므로 10명이 동시에 일해도 부딪치지 않습니다.
4. **에이전트는 로컬 서버에서 스스로 일을 가져갑니다.** 기다리는 메모가 먼저, 그다음 조각, 그다음 다듬기입니다. 사용자가 정할 일이 생기면 사용자 대신 대리인에게 묻습니다.
5. **서버가 앱을 띄웁니다**(버전을 고정한 React, Vite, Tailwind 템플릿). 훅이 에이전트가 편집하는 파일과 줄을 알려 주므로 포인터가 그 요소에 놓입니다.
6. **누르고, 적고, 계속 봅니다.** 메모는 그 파일의 에이전트에게, 없으면 먼저 손이 빈 에이전트에게 갑니다. 끝날 때까지 메모 번호가 그 요소에 붙어 있습니다.

규칙까지 모두 적은 긴 설명: [docs/REFERENCE.md](docs/REFERENCE.md) (영어), 전체 기획서: [docs/PLANNING.md](docs/PLANNING.md).

## 실제로 돌려 본 모습

아래는 모두 실제 Claude Code 세션의 녹화입니다. 사용자 역할을 하는 주황 점만 나중에 그려 넣었습니다.

### 앱을 눌러 메모 남기기

<p align="center"><img src="docs/assets/gif/memo.gif" width="100%" alt="만들어지는 중인 앱의 제목을 눌러 메모를 남기고, 몇 초 뒤 제목이 커지는 모습"></p>

아직 만드는 중인 제목을 누르고 "이 글자를 더 크게 해 주세요"라고 남겼습니다. 1.9초 뒤 에이전트가 받아 5.2초에 끝냈고, 제목의 번호가 체크로 바뀝니다.

### 앱에 서버가 생긴다

<p align="center"><img src="docs/assets/gif/api.gif" width="100%" alt="[API] 탭에 앱이 보낸 요청이 쌓이고, 요청에 남긴 메모가 고쳐지는 모습"></p>

앱에서 넣은 예약이 서버에 저장되고 그 요청이 [API] 탭에 뜹니다. 그 요청에 남긴 메모("010이 아니면 400으로")가 6.8초 만에 고쳐졌고, 다시 보내니 400이 돌아왔습니다. 2배속.

### 인터랙티브 3D 페이지, 데스크톱과 휴대폰

<p align="center"><img src="docs/assets/gif/scene3d.gif" width="100%" alt="에이전트 10개가 3D 장면과 그 위의 페이지를 만들고, 장면 속 물체를 누른 것이 메모가 되는 모습"></p>

3D 페이지를 요청하면 기획에 장면이 들어갑니다. 앱에 three.js(React Three Fiber)와 작은 장면 키트가 놓이고, 에이전트들이 장면 속 물체를 파일 하나씩 맡아 페이지의 부분들과 함께 만듭니다. 여기서는 에이전트 10개가 유리 돔 속 탁상 행성의와 그 위의 페이지를 만들었습니다. 유리 돔을 누른 것이 메모("이건 호박색으로, 더 밝게")가 되었고, 그 파일을 맡은 에이전트가 19초 만에 끝냈습니다. 배속.

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/scene3d-phone.gif" width="100%" alt="같은 3D 페이지를 휴대폰에서 위에서 아래로 넘겨 보는 모습"></td>
<td valign="top"><img src="docs/assets/scene3d.jpg" width="100%" alt="완성된 3D 페이지의 데스크톱 화면: 오른쪽에 행성의, 왼쪽에 글"><br><br>
<b>왼쪽:</b> 같은 페이지를 휴대폰에서 본 모습입니다. 카메라가 창 모양에 맞춰 물체를 잡습니다. 넓은 화면에서는 글 옆에, 세로 화면에서는 글 위에 놓입니다. 작업 화면의 휴대폰 보기에서 남긴 메모("휴대폰에서는 이 버튼을 화면 너비만큼")는 11초 만에 끝났습니다.<br><br>
<b>위:</b> 완성된 페이지를 따로 연 화면입니다. 장면의 모든 것은 코드로 만들며, 모델이나 텍스처를 내려받지 않습니다. 이 실행은 작업 7분 23초, 조각 13개, 사용량 3.43달러였습니다.</td>
</tr>
</table>

### 스크롤 이야기, 데스크톱과 휴대폰

<p align="center"><img src="docs/assets/gif/story.gif" width="100%" alt="에이전트 10개가 긴 그림 한 장 속의 사물들을 동시에 그리고, 인형을 누른 것이 메모가 되는 모습"></p>

스크롤을 따라 애니메이션이 흘러가는 페이지를 요청하면 기획이 이야기가 됩니다. 앱에 카메라와 시계를 맡는 작은 이야기 키트(React와 SVG만 쓰며, 설치할 것이 없습니다)가 놓이고, 에이전트들이 그림 속 사물을 파일 하나씩 맡아 페이지의 장들과 함께 그립니다. 여기서 요청한 것은 마트료시카를 만화로 소개하는 한 페이지짜리 사이트입니다. 에이전트 10개가 그림 속 사물 12개와 페이지의 부분 7개를 52초 만에 그렸고, 이어서 80초 만에 움직임을 넣었습니다. 인형을 누른 것이 메모("이 인형에 발그레한 볼과 더 큰 미소를", 원문은 영어)가 되었습니다. 두 단계 사이, 일하는 에이전트가 없을 때 들어와서 19초를 기다렸고, 맡은 에이전트는 8초 만에 끝냈습니다. 3.5배속.

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/story-phone.gif" width="100%" alt="같은 이야기를 휴대폰 크기에서 위에서 아래로 넘겨 보는 모습"></td>
<td valign="top"><img src="docs/assets/gif/story-site.gif" width="100%" alt="완성된 페이지를 데스크톱에서 첫 장부터 마지막 장까지 스크롤하는 모습: 인형이 여섯 장면을 지나갑니다"><br><br>
<b>왼쪽:</b> 같은 페이지를 휴대폰 크기로 본 모습입니다. 장마다 무엇이 보여야 하는지만 정해 두면 키트가 창 모양에 맞춰 구도를 잡습니다. 휴대폰에서는 그림이 위에, 글이 그 아래에 놓입니다.<br><br>
<b>위:</b> 완성된 페이지를 따로 열어 위에서 아래로 스크롤한 모습입니다. 두 녹화 모두 2배속입니다. 스크롤이 곧 시계라서, 거꾸로 스크롤하면 이야기도 거꾸로 갑니다. 모든 것은 코드로 그리며, 그림 파일을 내려받지 않습니다. 이 실행은 작업 5분 48초, 조각 38개, 사용량 4.64달러였습니다.</td>
</tr>
</table>

### 쉬는 동안은 공짜, 메모에 깨어남 · 참고 사이트

<table>
<tr>
<td width="30%" valign="top"><img src="docs/assets/gif/wake.gif" width="100%" alt="작업자가 쉬는 중에 메모가 들어오고, 작업자가 깨어나 메모를 끝내는 모습"></td>
<td valign="top"><img src="docs/assets/reference.png" width="100%" alt="서버가 찍은 nodejs.org 화면과, 그에 맞춰 바뀐 앱의 버튼"><br><br>
<b>왼쪽:</b> 다 만든 뒤 작업자가 쉬면서 사용량을 쓰지 않았습니다. 그때 남긴 메모에 8.2초 뒤 깨어났고, 에이전트가 반영했습니다(1.5배속).<br><br>
<b>위:</b> "https://nodejs.org/en 의 주요 버튼처럼 예약하기 버튼을 바꿔 주세요". 서버가 Chrome으로 그 페이지를 찍었고, 에이전트가 진한 초록 단색, 꽉 찬 너비, 작은 둥근 모서리로 맞췄습니다. 메모부터 반영까지 12.6초.</td>
</tr>
</table>

처음부터 끝까지의 긴 녹화(한국어 자막): [docs/demo/](docs/demo/).

## 실제 세션에서 잰 것

지금까지 실제 세션 37번, 스크립트가 사용자 역할을 했습니다. 대부분은 같은 작은 요청(화면 두 개짜리 빵집 예약 사이트, 대부분 서버 포함)이고, 네 번은 3D 페이지, 두 번은 스크롤 이야기, 세 번은 두 키트 밖의 요청(작은 게임, 매출 대시보드, 키트를 끄고 다시 만든 스크롤 이야기)입니다. 아래는 그때 잰 숫자입니다. 그냥 Claude Code와의 비교는 표 다음에 있습니다.

| | 결과 | 세션 |
|---|---|---|
| 같은 순간에 일한 에이전트 (10명 설정) | 최대 **9명** | 14, 19번째 |
| 만드는 중인 조각에 남긴 메모: 받음 / 끝 | **1.9초 / 5.2초** | 19번째 |
| API 요청에 남긴 메모: 고치고 확인까지 | **6.8초** | 15번째 |
| 사이트 주소가 든 메모: 찍고 반영까지 | **12.6초** | 17번째 |
| 개발 단계 시작부터 첫 에이전트까지 | 74초 → 고친 뒤 **28초** | 15 → 16번째 |
| 작업자가 쉬는 중의 메모: 깨어나기까지 | **6.2초, 8.2초** | 17, 19번째 |
| 만드는 동안 터미널 권한 질문 | 2번 → 고친 뒤 **0번** | 17 → 19번째 |
| 작업 화면의 콘솔 오류 | **0개** | 17, 19번째 |
| 한 판 전체 (기획부터 완료까지) | **5~6분**, 사용량 1.5~1.6달러 | 15~17, 19번째 |
| 3D 장면 속 물체에 남긴 메모: 완료 | **19초** | 31번째 |
| 에이전트 10개로 만든 3D 페이지 (기획부터 완료까지) | 작업 **7분 23초**, 조각 13개, 사용량 3.4달러 | 31번째 |
| 스크롤 이야기 속 그림에 남긴 메모: 완료 | **27초**, 그중 19초는 두 단계 사이에서 기다림 | 34번째 |
| 에이전트 10개로 만든 스크롤 이야기 (기획부터 완료까지) | 작업 **5분 48초**, 조각 38개, 사용량 4.6달러 | 34번째 |

**그냥 Claude Code와 비교: 처음 보는 과제 두 개에서 수정 요청 16건 대 11건, 다 만든 뒤의 요청은 16건 대 4건이고, 사용량은 약 4배입니다.** 숨겨진 취향을 가진 시뮬레이션 사용자가 앱을 실제 브라우저로 열어 보고, 체크리스트에서 맞지 않는 항목마다 수정을 요청합니다. 두 과제(카페 메뉴판, 더치페이 계산기)는 제품을 마지막으로 고친 뒤에 새로 썼습니다. 시작 답과 숨긴 바람은 고정된 씨앗으로 제비를 뽑아 정했고, 과제와 판정 코드는 첫 판을 돌리기 전에 커밋했습니다. 과제마다 그냥 Claude Code로 세 번, 에이전트 10개의 Matryoshka로 세 번 만들었고(Sonnet), 요청은 모두 세션 기록과 대조한 뒤에 셌습니다([bench/](bench/README.md)).

| | 그냥 Claude Code | Matryoshka |
|---|---|---|
| **처음 보는 과제 2개, 각 6판** | | |
| 사용자가 만족할 때까지의 수정 요청 | **16** | **11** |
| 그중 시작 질문이 묻는 분위기에 관한 것 | 3 | 0 |
| 그중 만드는 중에 한 것 | 0 | 7 |
| 그중 다 만든 뒤에 한 것 | 16 | 4 |
| 첫 화면이 보이기까지 | 0.7분 | 1.1분 |
| 한 판 전체 | 1.7분 | 3.1분 |
| 한 판의 사용량 | 0.24달러 | 1.03달러 |
| **앞서 잰 과제 3개, 각 9판** | | |
| 사용자가 만족할 때까지의 수정 요청 | 10 | 7 |
| 그중 다 만든 뒤에 한 것 | 10 | 1 |
| 한 판의 사용량 | 0.53달러 | 1.27달러 |

없어지는 것은 시작 질문이 다루는 요청입니다. 사용자가 바란 분위기는 "선명하고 대담"이었습니다. 그 답을 듣지 못하는 그냥 Claude Code는 메뉴판을 세 번 모두 크림색 바탕에 진한 색 하나 없이 만들었고, 세 번 다 고쳐 달라는 요청을 받았습니다. Matryoshka는 만들기 전에 묻고, 한 번도 요청받지 않았습니다. 가게 주소나 결과 복사 버튼처럼 아무도 미리 알 수 없는 바람은 양쪽에서 비슷하게 나왔습니다(13건과 11건). 이런 요청에서 달라지는 것은 때입니다. 그냥 Claude Code는 다 만들 때까지 보이는 것이 없어서 16건이 모두 끝난 뒤에 나왔고, 한 번을 더 돌았습니다. Matryoshka에서는 사용자가 디자인이 끝난 1.4분에 말했고, 11건 가운데 7건은 다 만들었을 때 이미 들어가 있었습니다.

이 비교는 비율이 아니라 방향으로 읽어 주세요. 조건마다 6판과 9판입니다. 이만큼 작은 과제에서는 그냥 Claude Code가 더 싸고 더 빠르기도 합니다(끝까지 1.7분 대 3.1분). 시뮬레이션 사용자는 보는 즉시 답하므로, 사람이 살펴보고 요청을 쓰는 시간은 이 숫자에 없습니다. 그냥 Claude Code는 시작 질문의 답을 받지 않습니다. 새로 돌린 12판 가운데 한 판은 판정기의 실수로 망가져서, 진짜였던 요청 1건만 셌습니다(확인한 방법은 bench 문서에 있습니다). 앞서 잰 과제를 따로 적은 것은 그 결과를 보고 제품을 고쳤기 때문입니다. 거기서의 첫 측정은 반대였습니다(14 대 10). 시작 질문을 묻기는 했지만, 답이 대리인에게만 가고 기획과 디자인을 정하는 세션에는 전달되지 않았습니다.

자동 테스트: 257개(`npm run check`). 대본대로 움직이는 에이전트 10명이 번들된 서버를 MCP로 몰고, 작업 화면을 실제 브라우저로 띄우는 시험을 포함합니다. 벤치마크 하네스 시험 50개는 따로 돕니다.

## 시작하기

**필요한 것:** 내 계정으로 로그인한 최신 Claude Code(2.1.352, 2.1.353, 2.1.357, 2.1.358에서 확인), Node.js 20.19 이상과 npm(서버가 있는 앱은 22.13 이상), 처음 한 번 앱의 패키지를 설치할 인터넷.

```bash
claude plugin marketplace add ggreing/claude-matryoshka
claude plugin install matryoshka@claude-matryoshka
```

나중에 새 버전으로 올릴 때는 아래 두 줄을 실행하고 Claude Code를 다시 시작합니다(바뀐 내용은 [CHANGELOG.md](CHANGELOG.md)):

```bash
claude plugin marketplace update claude-matryoshka
claude plugin update matryoshka@claude-matryoshka
```

빈 폴더에서:

```bash
mkdir my-app && cd my-app && claude
```

```
/matryoshka:start "동네 빵집 예약 사이트. 간단하게."
```

Chrome이나 Edge가 있으면 작업 화면이 따로 창으로, 없으면 브라우저 탭으로 열립니다. 화면은 브라우저 언어(영어, 한국어, 일본어, 중국어 간체)를 따르고, 오른쪽 위에서 바꿀 수 있습니다. 브라우저를 보는 동안 터미널이 조용하도록 파일 편집과 Matryoshka 도구를 한 번 허용하거나, 프로젝트의 `.claude/settings.json`에 아래를 넣으세요(플러그인은 설정을 바꾸지 않습니다).

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*", "WebFetch", "WebSearch"]
  }
}
```

`/matryoshka:start`를 뒤에 아무것도 없이 치면 지금 폴더의 프로젝트를 멈춘 곳부터 이어 갑니다.

### 설정

| 변수 | 하는 일 |
|---|---|
| `MATRYOSHKA_OPEN` | `tab`이면 항상 브라우저 탭으로, `none`이면 열지 않고 주소만 출력 |
| `MATRYOSHKA_PREVIEW=off` | 템플릿 복사, 설치, 실행을 하지 않음. 조각 판만 보임 |
| `MATRYOSHKA_PREVIEW_PORT` | 앱 개발 서버의 포트 |
| `MATRYOSHKA_PLANNING=quick` | 새 프로젝트를 사용자와 단계별로 하는 기획 대신, 작업자가 혼자 쓰는 짧은 기획으로 시작 |
| `MATRYOSHKA_REST_AFTER_SEC` | 할 일이 없을 때 작업자가 쉬기까지의 초(180) |
| `MATRYOSHKA_CAPTURE=off` | 메모 속 사이트를 찍지 않음 |
| `MATRYOSHKA_CAPTURE_BROWSER` | 사이트를 찍을 브라우저 |
| `MATRYOSHKA_CHECK_AFTER_MS` | 오류가 태스크가 되기까지 남아 있어야 하는 시간(6000) |
| `MATRYOSHKA_TRACE=1` | 모든 호출, 훅, 요청을 `.matryoshka/trace.jsonl`에 기록 |

## 개인정보와 사용량

Matryoshka는 내 Claude Code 세션 안에서 돕니다. 인증 정보를 묻거나 읽거나 저장하지 않고, 스스로 모델을 부르지 않습니다. 훅은 127.0.0.1의 자기 서버와만 이야기합니다. 모든 모델 호출은 내 세션이 하는 것이므로 **에이전트는 내 요금제 사용량을 씁니다. 에이전트 10명은 1명보다 대략 10배 빨리 씁니다.** 수는 내가 정하고, 일하는 도중에도 바꿀 수 있습니다.

## 한계

- 비슷한 작은 요청으로만 실제로 돌려 봤고, 잰 판은 모두 Linux였습니다.
- 포인터는 편집이 일어날 때 움직입니다. 에이전트가 다음 변경을 쓰는 동안은 한동안 멈춰 있습니다.
- 점검은 깨진 것을 잡지, 틀린 것을 잡지 않습니다. 돌아가지만 다르게 동작하는 앱은 직접 봐야 합니다.
- 앱의 서버는 내 컴퓨터에서 만들기 위한 것입니다. 로그인은 시험용이고, 인터넷에 올리는 용도가 아닙니다.
- 3D 장면은 물건이나 장소를 보여 줍니다. 코드로 쓴 형태, 재질, 빛에 키트에 든 사진 재질, 스캔 소품, 하늘을 더해 만듭니다. 사람은 없습니다. 인물이 나오는 영상과 렌더링한 영화 같은 실사는 만들 수 있는 범위 밖입니다(둘 다 시도했고 쓸 만한 결과가 나오지 않았습니다). 녹화는 그래픽카드가 없는 기계에서 했기 때문에 만드는 모습이 실제보다 느리게 보입니다.
- 스크롤 이야기는 코드로 그린 SVG 그림입니다. 그림 파일을 불러오지 않으며, 실제 세션으로는 한 가지 요청을 두 번 만들어 본 것이 전부입니다.
- 게임은 단순한 그림체입니다. 그림은 코드로 그리거나 `sketches/`에 넣은 내 스케치로 만들고(내 컴퓨터의 ComfyUI로 다시 그리게 할 수도 있으나, 이 연결은 아직 대역 서버로만 시험했습니다), 소리는 코드로 만듭니다. 2D이며, 아직 실제 세션으로 만들어 보지 못했습니다. 지금까지는 플랫포머 하나를 게임 키트 위에 손으로 만들어 스크립트가 끝까지 플레이한 것이 전부입니다.
- 키트는 3D 장면, 스크롤 이야기, 게임, 세 개입니다. 그 밖의 요청은 모두 기본 앱 템플릿 위에서 디자인 가이드만으로 만들고, 기획 탭이 넷 중 어느 틀로 만드는지 알려 줍니다. 키트 밖에서는 게임 하나와 대시보드 하나를 실제 세션으로 한 번씩 만들어 봤습니다.

이유까지 모두: [docs/REFERENCE.md#known-limits](docs/REFERENCE.md#known-limits) (영어), [docs/PLANNING.md](docs/PLANNING.md) 17장.

## 문서

| | |
|---|---|
| [docs/REFERENCE.md](docs/REFERENCE.md) | 모든 규칙, 설정, 파일, 테스트와 알려진 한계 (영어) |
| [docs/PLANNING.md](docs/PLANNING.md) | 전체 기획과 실제 세션마다의 기록 |
| [docs/CHECKLIST.md](docs/CHECKLIST.md) | 직접 확인하는 방법, 단계별로 |
| [docs/DESIGN.md](docs/DESIGN.md) | 작업 화면의 디자인 규칙 |
| [CHANGELOG.md](CHANGELOG.md) | 버전마다 바뀐 내용 (영어) |

## 개발

```bash
npm install
npm run check                                # 타입 검사, 번들, 테스트
claude --plugin-dir /path/to/this/checkout   # 설치한 플러그인 대신 이 폴더를 씀
```

`server/src/` 아래를 고쳤으면 `npm run build`로 다시 번들하세요. 플러그인은 커밋된 번들을 실행합니다.

## 기여하기

버그 신고, 수정, 번역, 아이디어를 모두 환영합니다. 준비하는 방법과 검사, 풀 리퀘스트에 필요한 것은 [CONTRIBUTING.md](CONTRIBUTING.md)(영어)에 있습니다. 문제를 알리려면 [이슈를 열어 주세요](https://github.com/ggreing/claude-matryoshka/issues/new/choose). 처음 맡아 볼 만한 일은 [good first issue](https://github.com/ggreing/claude-matryoshka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22) 라벨이 붙은 이슈에 있습니다. 이슈와 풀 리퀘스트는 한국어로 써도 됩니다.

## 라이선스

MIT. [LICENSE](LICENSE) 참고.

에이전트가 따르는 디자인 가이드 [skills/build/design.md](skills/build/design.md)는 Damir Sokolovsky의 [unslop](https://github.com/heydamir/unslop)을 고쳐 쓴 것으로 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)을 따릅니다. 앱 템플릿에는 Pretendard, Geist, Instrument, Newsreader, Space Grotesk, Noto Sans 글꼴이, 스크롤 이야기 키트에는 Bricolage Grotesque와 Shantell Sans 글꼴이 들어 있고(모두 SIL Open Font License 1.1), Lucide 아이콘(ISC)도 들어 있습니다. 3D 키트의 사진 재질과 스캔 소품과 하늘은 [Poly Haven](https://polyhaven.com)(CC0)의 것입니다.

서버 번들에는 스케치로 만든 그림을 읽고 쓰기 위해 [pngjs](https://github.com/pngjs/pngjs)(MIT)와 [jpeg-js](https://github.com/jpeg-js/jpeg-js)(BSD-3-Clause, 일부 Apache-2.0)가 들어 있습니다.
