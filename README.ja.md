<p align="center"><img src=".claude-plugin/icon.png" width="104" alt="Matryoshka"></p>

<h1 align="center">Matryoshka</h1>

<p align="center"><b>Claude Code でアプリを作るとき、完成まで待たなくていい。</b><br>
複数のエージェントが同時に作り、そのアプリができていく様子をブラウザで見ながら、<br>どこかを押してメモを残せば、作業を止めずにそれがタスクになります。</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <b>日本語</b> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
<a href="https://www.npmjs.com/package/claude-matryoshka"><img src="https://img.shields.io/npm/v/claude-matryoshka?color=ff6b2c&label=npm" alt="npm"></a>
<img src="https://img.shields.io/badge/Claude%20Code-plugin-161615" alt="Claude Code plugin">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-161615" alt="MIT"></a>
</p>

<p align="center"><img src="docs/assets/gif/build.gif" width="100%" alt="ワークスペースで 7 人のエージェントが 1 つの画面を同時に作っている様子"></p>
<p align="center"><sub>実際の Claude Code セッション、エージェント 10 人の設定。1 画面の 7 つのピースを同時に作っています。保存するたびに書かれた順に描かれ、各エージェントのポインターが変更した要素へ移動します。</sub></p>

## なぜ作ったか

素の Claude Code では、アプリを説明し、すべて完成するまで待ち、見て、直してほしい点を伝え、また待ちます。Matryoshka はその待ち時間を、方向を決める時間に変えます。最初のファイルからアプリが画面にあり、変えたいことは、ほかのエージェントが作り続けている間に 1 人のエージェントへ渡されます。

## できること

<table>
<tr>
<td width="33%" valign="top"><img src="docs/assets/icons/parallel.svg" width="36"><br><b>複数のエージェントが同時に</b><br>メインセッションが各画面を 1 ファイルずつのピースに分け、1〜20 人（既定は 10 人）のエージェントがバックグラウンドで並行して作ります。</td>
<td width="33%" valign="top"><img src="docs/assets/icons/live.svg" width="36"><br><b>本物のアプリをライブで</b><br>ワークスペースには作られていく実際のアプリが表示され、各エージェントが編集中の要素にポインターが、下にはエージェントごとのタイムラインがあります。</td>
<td width="33%" valign="top"><img src="docs/assets/icons/memo.svg" width="36"><br><b>押せばタスクに</b><br>どの要素でも押して要望を書けば、そのファイルを作っているエージェントが数秒で受け取ります。そのために止まるものはありません。</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/proxy.svg" width="36"><br><b>判断で止まらない</b><br>小さな代理人モデルがあなたの代わりに選択に答えます。確信の低い答えもいったん反映して表示し、変えればその部分だけ作り直します。</td>
<td valign="top"><img src="docs/assets/icons/server.svg" width="36"><br><b>サーバー付きのアプリ</b><br>企画にデータが必要なら、あなたのコンピューターで動く API（Hono と Node 内蔵の SQLite）がアプリに付き、アプリが送ったリクエストがすべて表示され、リクエストにもメモを残せます。</td>
<td valign="top"><img src="docs/assets/icons/check.svg" width="36"><br><b>エラーがタスクに</b><br>6 秒以上残るビルドや画面のエラーは、そのファイルを作ったエージェントへ送られます。次の保存で消えるエラーは捨てます。</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/wake.svg" width="36"><br><b>休んで、起きる</b><br>やることがなくなるとメインセッションは休み、使用量を使いません。メモを残せば数秒で自動的に起きます。</td>
<td valign="top"><img src="docs/assets/icons/reference.svg" width="36"><br><b>参考サイトを指す</b><br>メモに URL を入れると、サーバーがあなたの Chrome か Edge でそのページを撮り、エージェントはその画像を見てから変更します。</td>
<td valign="top"><img src="docs/assets/icons/record.svg" width="36"><br><b>作業の記録</b><br>完了を押すと、作業時間、各ピースを作ったエージェント、各メモを直したエージェントとかかった時間、すべての判断を 1 ページで見せます。</td>
</tr>
</table>

## 仕組み

<p align="center"><img src="docs/assets/how-it-works.ja.svg" width="100%" alt="あなたが始めると、ワーカーが企画して画面を分け、エージェントが 1 ファイルずつ作り、ワークスペースがアプリを表示し、メモはエージェントへ戻る"></p>

1. **`/matryoshka:start "…"`** と打つと好みについて 3 つ質問し、メインセッション（*ワーカー*）が企画書を書きます。書かれていく様子がそのまま見えます。
2. **ワーカーは各画面をコンポーネントファイル 1 つずつのピースに分け、** 共有ファイルは先に自分で書いてから、エージェントをバックグラウンドで起動します。ほかのエージェントが持っているファイルへの編集はフックが拒否するので、10 人が同時に働いてもぶつかりません。
3. **エージェントはローカルサーバーから自分で仕事を取ります。** 待っているメモが先、次にピース、その次に仕上げ。あなたが決めるべきことは、あなたではなく代理人に聞きます。
4. **サーバーがアプリを動かします**（バージョン固定の React、Vite、Tailwind テンプレート）。フックが各エージェントの編集しているファイルと行を知らせるので、ポインターがその要素に置かれます。
5. **押して、書いて、見続ける。** メモはそのファイルのエージェントへ、いなければ最初に手が空いたエージェントへ渡ります。終わるまでメモの番号がその要素に付いています。

すべてのルールを書いた詳しい説明：[docs/REFERENCE.md](docs/REFERENCE.md)（英語）。

## 実際の動き

以下はすべて実際の Claude Code セッションの録画です。ユーザー役のオレンジの点だけ後から描き足しました。

### アプリを押してメモを残す

<p align="center"><img src="docs/assets/gif/memo.gif" width="100%" alt="作成中のアプリのタイトルを押してメモを残し、数秒後にタイトルが大きくなる様子"></p>

まだ作成中のタイトルを押し、「この文字をもっと大きく」と残しました。1.9 秒後にエージェントが受け取り、5.2 秒で完了。タイトルの番号がチェックに変わります。

### アプリにサーバーが付く

<p align="center"><img src="docs/assets/gif/api.gif" width="100%" alt="API タブにアプリが送ったリクエストが並び、リクエストに残したメモが直される様子"></p>

アプリで入れた予約がサーバーに保存され、そのリクエストが API タブに表示されます。そのリクエストに残したメモ（「010 で始まらなければ 400 を返して」）は 6.8 秒で直り、もう一度送ると 400 が返りました。2 倍速。

### インタラクティブな3Dページ、デスクトップとスマホで

<p align="center"><img src="docs/assets/gif/scene3d.gif" width="100%" alt="10のエージェントが3Dシーンとその上のページを作り、シーンの中の物を押すとメモになる様子"></p>

3Dページを頼むと、計画にシーンが入ります。アプリにthree.js(React Three Fiber)と小さなシーンキットが置かれ、エージェントがシーンの中の物を1ファイルずつ受け持ち、ページの部分と一緒に作ります。ここでは10のエージェントが、ガラスドームの中の卓上プラネタリウムと、その上のページを作りました。ガラスドームを押すとメモ(「これを琥珀色に、もっと明るく」)になり、そのファイルの担当エージェントが19秒で仕上げました。早送り。

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/scene3d-phone.gif" width="100%" alt="同じ3Dページをスマホで上から下までスクロールする様子"></td>
<td valign="top"><img src="docs/assets/scene3d.jpg" width="100%" alt="完成した3Dページのデスクトップ画面: 右にプラネタリウム、左に文章"><br><br>
<b>左:</b> 同じページをスマホで見たところです。カメラがウィンドウの形に合わせて被写体を収めます。横長の画面では文章の横に、縦長の画面では文章の上に置かれます。ワークスペースのスマホ表示で残したメモ(「スマホではこのボタンを画面の幅いっぱいに」)は11秒で終わりました。<br><br>
<b>上:</b> 完成したページを単体で開いた画面です。シーンの中の物はすべてコードで作られ、モデルやテクスチャはダウンロードしません。この実行は作業7分23秒、ピース13個、使用量3.43ドルでした。</td>
</tr>
</table>

### 休んでいる間は無料、メモで起きる · 参考サイト

<table>
<tr>
<td width="30%" valign="top"><img src="docs/assets/gif/wake.gif" width="100%" alt="ワーカーが休んでいる間にメモが届き、ワーカーが起きてメモを終える様子"></td>
<td valign="top"><img src="docs/assets/reference.png" width="100%" alt="サーバーが撮った nodejs.org の画面と、それに合わせて変わったアプリのボタン"><br><br>
<b>左：</b>すべて作り終えた後、ワーカーは休んで使用量を使いませんでした。そのとき残したメモで 8.2 秒後に起き、エージェントが反映しました（1.5 倍速）。<br><br>
<b>上：</b>「https://nodejs.org/en のメインボタンのように予約ボタンを変えて」。サーバーが Chrome でそのページを撮り、エージェントは濃い緑の単色、全幅、小さな角丸に合わせました。メモから反映まで 12.6 秒。</td>
</tr>
</table>

最初から最後までの長い録画（韓国語字幕）：[docs/demo/](docs/demo/)。

## 実際のセッションで測ったこと

これまでの実セッションは 31 回で、スクリプトがユーザー役をしました。ほとんどは同じ小さな依頼（2 画面のパン屋予約サイト、ほとんどがサーバー付き）で、最後の 4 回は 3D ページです。以下はそのとき測った数字で、まだベンチマークではありません。

| | 結果 | セッション |
|---|---|---|
| 同じ瞬間に働いたエージェント（10 人設定） | 最大 **9 人** | 14、19 回目 |
| 作成中のピースへのメモ：受け取り / 完了 | **1.9 秒 / 5.2 秒** | 19 回目 |
| API リクエストへのメモ：修正と確認まで | **6.8 秒** | 15 回目 |
| サイトの URL を含むメモ：撮影して反映まで | **12.6 秒** | 17 回目 |
| 開発段階の開始から最初のエージェントまで | 74 秒 → 修正後 **28 秒** | 15 → 16 回目 |
| ワーカーが休んでいる間のメモ：起きるまで | **6.2 秒、8.2 秒** | 17、19 回目 |
| 作成中のターミナルの許可確認 | 2 回 → 修正後 **0 回** | 17 → 19 回目 |
| ワークスペースのコンソールエラー | **0 件** | 17、19 回目 |
| 1 回分の全体（企画から完了まで） | **5〜6 分**、使用量 1.5〜1.6 ドル | 15〜17、19 回目 |
| 3D シーンの中の物へのメモ：完了 | **19 秒** | 31 回目 |
| エージェント 10 人で作った 3D ページ（企画から完了まで） | 作業 **7 分 23 秒**、ピース 13 個、使用量 3.4 ドル | 31 回目 |

**代表指標はまだ主張しません。** このプロジェクトの代表的な数字は、*ユーザーが満足するまでに必要な修正依頼の数*を素の Claude Code と比べた**修正依頼の削減率**で、隠れた好みを持つシミュレーションユーザーで測ります（[bench/](bench/README.md)）。ハーネスを実セッションで試すために 6 回ずつ 2 度実行したところ、判定器がまだ準備できていないことが分かりました。2 度目に記録された修正依頼 14 件のうち 8 件は、すでにできているものを判定器が読み違えたもので、どちらの条件にもありました。そのため、この数字から削減率は主張しません。判定器を直し、読み違えた事例をすべて判定器のテストに入れました。次は 18 回の実行です。この 6 回で見えたこと（課題ごとに 1 回）：最初の画面は 3 つの課題すべてで Matryoshka のほうが先に見え（1.3、0.9、1.0 分 対 3.4、1.4、1.1 分）、Matryoshka の使用量は素の Claude Code の約 **2.1 倍**でした（3.63 ドル 対 1.73 ドル）。

自動テスト：218 件（`npm run check`）。スクリプトで動く 10 人のエージェントがバンドル済みサーバーを MCP で動かし、ワークスペースを実際のブラウザで開くテストを含みます。ベンチマークハーネスのテスト 26 件は別に実行します。

## はじめかた

**必要なもの：** 自分のアカウントでログインした最新の Claude Code（2.1.352 と 2.1.353 で確認）、Node.js 20.19 以上と npm（サーバー付きアプリは 22.13 以上）、初回にアプリのパッケージを入れるためのネット接続。

```bash
claude plugin marketplace add ggreing/claude-matryoshka
claude plugin install matryoshka@claude-matryoshka
```

空のフォルダーで：

```bash
mkdir my-app && cd my-app && claude
```

```
/matryoshka:start "近所のパン屋の予約サイト。シンプルに。"
```

Chrome か Edge があればワークスペースは専用ウィンドウで、なければブラウザのタブで開きます。表示はブラウザの言語（英語・韓国語・日本語・簡体字中国語）に合わせ、右上で切り替えられます。ブラウザを見ている間ターミナルが静かなように、ファイル編集と Matryoshka のツールを一度許可するか、プロジェクトの `.claude/settings.json` に次を入れてください（プラグインが設定を変えることはありません）。

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*", "WebFetch", "WebSearch"]
  }
}
```

`/matryoshka:start` を何も付けずに打つと、今のフォルダーのプロジェクトを止まったところから続けます。

### 設定

| 変数 | 内容 |
|---|---|
| `MATRYOSHKA_OPEN` | `tab` なら常にブラウザのタブで、`none` なら開かずにアドレスだけ表示 |
| `MATRYOSHKA_PREVIEW=off` | テンプレートのコピー、インストール、起動をしない。ピースのボードだけ表示 |
| `MATRYOSHKA_PREVIEW_PORT` | アプリの開発サーバーのポート |
| `MATRYOSHKA_REST_AFTER_SEC` | やることがないとき、ワーカーが休むまでの秒数（180） |
| `MATRYOSHKA_CAPTURE=off` | メモ内のサイトを撮影しない |
| `MATRYOSHKA_CAPTURE_BROWSER` | サイトを撮影するブラウザ |
| `MATRYOSHKA_CHECK_AFTER_MS` | エラーがタスクになるまで残っている必要のある時間（6000） |
| `MATRYOSHKA_TRACE=1` | すべての呼び出し、フック、リクエストを `.matryoshka/trace.jsonl` に記録 |

## プライバシーと使用量

Matryoshka はあなたの Claude Code セッションの中で動きます。認証情報を求めたり、読んだり、保存したりせず、自分でモデルを呼び出すこともありません。フックは 127.0.0.1 上の自分のサーバーとだけ通信します。モデルの呼び出しはすべてあなたのセッションが行うので、**エージェントはあなたのプランの使用量を使います。10 人のエージェントは 1 人のおよそ 10 倍の速さで使います。** 人数はあなたが決め、作業中にも変えられます。

## 制限

- 似た小さな依頼でしか実際に試しておらず、測定した回はすべて Linux です。
- ポインターは編集が起きたときに動きます。エージェントが次の変更を書いている間はしばらく止まっています。
- チェックが捕まえるのは壊れたもので、間違ったものではありません。動くけれど違う振る舞いをするアプリは、自分で気づく必要があります。
- アプリのサーバーはあなたのコンピューターで作るためのものです。ログインは試験用で、インターネットに公開する用途ではありません。
- 3Dシーンは、コードで書いた形、質感、光で作ります。モデルは読み込みません。録画はグラフィックカードのないマシンで行ったため、作っている様子は実際より遅く見えます。

理由も含めてすべて：[docs/REFERENCE.md#known-limits](docs/REFERENCE.md#known-limits)（英語）。

## ドキュメント

| | |
|---|---|
| [docs/REFERENCE.md](docs/REFERENCE.md) | すべてのルール、設定、ファイル、テストと既知の制限（英語） |
| [docs/PLANNING.md](docs/PLANNING.md) | 全体の企画と、実セッションごとの記録（韓国語） |
| [docs/CHECKLIST.md](docs/CHECKLIST.md) | 自分で確認する方法、手順ごとに（韓国語） |
| [docs/DESIGN.md](docs/DESIGN.md) | ワークスペースのデザインルール（韓国語） |

## 開発

```bash
npm install
npm run check                                # 型チェック、テスト、バンドル
claude --plugin-dir /path/to/this/checkout   # インストール済みプラグインの代わりにこのフォルダーを使う
```

`server/src/` 以下を変えたら `npm run build` で再バンドルしてください。プラグインはコミット済みのバンドルを実行します。

## ライセンス

MIT。[LICENSE](LICENSE) を参照。

エージェントが従うデザインガイド [skills/build/design.md](skills/build/design.md) は、Damir Sokolovsky の [unslop](https://github.com/heydamir/unslop) を改変したもので、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) に従います。アプリのテンプレートには Pretendard、Geist、Instrument、Newsreader、Space Grotesk、Noto Sans のフォント（SIL Open Font License 1.1）と Lucide アイコン（ISC）が入っています。
