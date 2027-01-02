<p align="center"><img src=".claude-plugin/icon.png" width="104" alt="Matryoshka"></p>

<h1 align="center">Matryoshka</h1>

<p align="center"><b>用 Claude Code 做应用，不必等它做完。</b><br>
多个智能体同时构建，你在浏览器里看着应用一点点成形，<br>点一下任意位置留个备注，它就成了一项任务，工作不会因此停下。</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <a href="README.ja.md">日本語</a> · <b>简体中文</b></p>

<p align="center">
<a href="https://www.npmjs.com/package/claude-matryoshka"><img src="https://img.shields.io/npm/v/claude-matryoshka?color=ff6b2c&label=npm" alt="npm"></a>
<img src="https://img.shields.io/badge/Claude%20Code-plugin-161615" alt="Claude Code plugin">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-161615" alt="MIT"></a>
</p>

<p align="center"><img src="docs/assets/gif/build.en.gif" width="100%" alt="工作台中 6 个智能体同时构建同一个页面，标题上留下的备注几秒后完成"></p>
<p align="center"><sub>真实的 Claude Code 会话，设置为 10 个智能体，原速播放：同一页面的 6 个片段同时构建，其间在标题上留下的备注 4 秒后完成。每次保存都按写入顺序画出来，每个智能体的指针会移到它改动的元素上。</sub></p>

## 为什么做它

用原生的 Claude Code，你描述一个应用，等它全部做完，看一看，提出修改，然后再等。Matryoshka 把这段等待变成你掌舵的时间：从第一个文件起，应用就在你眼前；你想改的地方会交给一个智能体，其他智能体照常继续构建。

## 它能做什么

<table>
<tr>
<td width="33%" valign="top"><img src="docs/assets/icons/parallel.svg" width="36"><br><b>多个智能体同时工作</b><br>主会话把每个页面拆成片段，每个片段一个文件，由 1 到 20 个（默认 10 个）智能体在后台并行构建。</td>
<td width="33%" valign="top"><img src="docs/assets/icons/live.svg" width="36"><br><b>实时看到真实应用</b><br>工作台显示正在构建的真实应用，每个智能体的指针停在它正在修改的元素上，下方每个智能体一行时间线。</td>
<td width="33%" valign="top"><img src="docs/assets/icons/memo.svg" width="36"><br><b>点一下就是任务</b><br>点任意元素，写下你想要的。正在构建那个文件的智能体几秒内就会收到，没有任何东西为此停下。</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/proxy.svg" width="36"><br><b>决策不阻塞</b><br>一个小型代理模型替你回答选择题。不确定的答案也会先应用并展示给你；改掉它，只重建那一部分。</td>
<td valign="top"><img src="docs/assets/icons/server.svg" width="36"><br><b>带服务器的应用</b><br>规划需要数据时，应用会在你的电脑上获得自己的 API（Hono 和 Node 内置 SQLite），它发出的每个请求都会列出来，请求上也能留备注。</td>
<td valign="top"><img src="docs/assets/icons/check.svg" width="36"><br><b>错误变成任务</b><br>持续 6 秒以上的构建或页面错误会交给构建那个文件的智能体。下一次保存就消失的错误会被丢弃。</td>
</tr>
<tr>
<td valign="top"><img src="docs/assets/icons/wake.svg" width="36"><br><b>休息，再醒来</b><br>没事可做时主会话会休息，不消耗用量。留一条备注，它几秒内就会自己醒来。</td>
<td valign="top"><img src="docs/assets/icons/reference.svg" width="36"><br><b>指向参考网站</b><br>在备注里放一个网址，服务器会用你自己的 Chrome 或 Edge 给那个页面拍照，智能体先看图再动手。</td>
<td valign="top"><img src="docs/assets/icons/record.svg" width="36"><br><b>工作记录</b><br>点完成后，一页看到工作时长、每个片段由谁构建、每条备注由谁修好以及用了多久，还有每一个决策。</td>
</tr>
</table>

## 工作原理

<p align="center"><img src="docs/assets/how-it-works.zh-CN.svg" width="100%" alt="你发起后，主控规划并拆分页面，智能体各做一个文件，工作台显示应用，备注回到智能体"></p>

1. **`/matryoshka:start "…"`** 从规划开始，而规划是和你一起做的。规划是耗时最长、也最重要的工作。主会话（*主控*）把规划分成十个以上的步骤（目的、受众、参考、核心想法、范围与时长、结构、内容、分镜、规则、外观、声音与动效、数据、制作方式）来写，每一步都在工作区向你提问，一次不够的步骤再分成 4-1、4-2、… 继续深入。在你批准所有步骤之前，什么都不会开始制作。（想让主控独自写一份简短规划？在开始页选择“由工作者独自完成”。）
2. **分镜就是约定。** 要做的东西的每一个时刻都是一格：看到什么、做什么、真实的文字、持续多久。交给代理的每个片段都标明它要做的格子编号，服务器会指出还没有任何片段负责的格子。
3. **主控把每个页面拆成片段，每个片段一个组件文件，** 先自己写好共享文件，再在后台启动智能体。钩子会拒绝对其他智能体持有的文件的编辑，所以十个智能体同时工作也不会冲突。
4. **智能体自己从本地服务器领活：** 先是等待中的备注，然后是片段，最后是打磨。遇到该由你做的选择时，它们去问代理，而不是你。
5. **服务器负责运行你的应用**（固定版本的 React、Vite、Tailwind 模板），工作台显示它。钩子会报告每个智能体正在编辑的文件和行，所以它的指针会落在对应的元素上。
6. **点一下，写下来，继续看。** 备注会交给那个文件的智能体，没有的话交给最先空闲的智能体。在完成前，备注的编号会一直贴在那个元素上。

写明每条规则的详细版本：[docs/REFERENCE.md](docs/REFERENCE.md)（英文）。

## 实际运行

以下全部录自真实的 Claude Code 会话。只有扮演用户的橙色圆点是后来画上的。录像来自英文会话。

### 点击应用留下备注

<p align="center"><img src="docs/assets/gif/memo.en.gif" width="100%" alt="点击正在构建的应用标题并留下备注，几秒后标题变大"></p>

页面还在构建中时点击标题，留下“Make this text bigger, please”（把这行字再放大些）。智能体 0.2 秒后接手，4.3 秒完成，标题上的编号变成对勾。这是开头那段录像同一时刻的放大画面。

### 应用有了自己的服务器

<p align="center"><img src="docs/assets/gif/api.en.gif" width="100%" alt="在应用里下预约，请求出现在 API 标签页，在请求上留备注，再次发送时被拒绝"></p>

在应用里下的预约被服务器保存，请求出现在 API 标签页中。对这个请求留的备注（“同一个姓名和电话当天已有预约就拒绝，返回 409”，原文为英文）12.4 秒后完成，再次发送同一个请求返回了 409。2 倍速。这段录像，以及下面用备注唤醒的录像和参考网站的图片，来自用同一个需求另做的一次会话，所以应用的样子和最上面的录像略有不同。

### 可交互的 3D 页面，桌面和手机

<p align="center"><img src="docs/assets/gif/scene3d.gif" width="100%" alt="十个智能体同时搭建 3D 场景和场景上的页面，按下场景里的物体就成了一条备注"></p>

要一个 3D 页面，计划里就会有一个场景。应用里会放入 three.js（通过 React Three Fiber）和一个小的场景工具包，智能体们各负责一个文件，把场景里的物体和页面的各部分一起做出来。这里十个智能体做了一座玻璃罩里的桌面行星仪，以及它上面的页面。按下玻璃罩就成了一条备注（“把这个改成琥珀色，再亮一些”），负责那个文件的智能体用 19 秒完成。已加速。

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/scene3d-phone.gif" width="100%" alt="同一个 3D 页面在手机上从上滚到下"></td>
<td valign="top"><img src="docs/assets/scene3d.jpg" width="100%" alt="完成的 3D 页面的桌面画面：右边是行星仪，左边是文字"><br><br>
<b>左：</b>同一个页面在手机上的样子。镜头会按窗口的形状来取景：宽屏时主体在文字旁边，竖屏时在文字上方。在工作台的手机视图里留下的备注（“在手机上，把这个按钮做成和屏幕一样宽”）用 11 秒完成。<br><br>
<b>上：</b>完成的页面单独打开的画面。场景里的一切都用代码做成，不下载模型或贴图。这次运行用了 7 分 23 秒的工作时间，13 个片段，3.43 美元的用量。</td>
</tr>
</table>

### 随滚动展开的故事页，桌面和手机

<p align="center"><img src="docs/assets/gif/story.gif" width="100%" alt="十个智能体同时画出一幅长画里的各样东西，按下套娃就成了一条备注"></p>

要一个动画随滚动推进的页面，计划就会成为一个故事。应用里会放入一个小的故事工具包（只用 React 和 SVG，不需要安装任何东西），由它负责镜头和时钟；智能体们各负责一个文件，把画里的东西和页面的各章一起画出来。这里的需求是一个用漫画介绍 Matryoshka 的单页网站。十个智能体用 52 秒画出了画里的 12 样东西和页面的 7 个部分，接着用 80 秒让它们动起来。按下套娃就成了一条备注（“给这个套娃加上红脸蛋和更大的笑容”，原文为英文）。它正好落在两个阶段之间，当时没有智能体在工作，所以等了 19 秒才被接手，接手的智能体用 8 秒完成。3.5 倍速。

<table>
<tr>
<td width="24%" valign="top"><img src="docs/assets/gif/story-phone.gif" width="100%" alt="同一个故事页在手机大小的窗口里从上滚到下"></td>
<td valign="top"><img src="docs/assets/gif/story-site.gif" width="100%" alt="完成的页面在桌面上从第一章滚到最后一章：套娃走过六个场景"><br><br>
<b>左：</b>同一个页面在手机大小的窗口里的样子。每一章只需说明必须看到什么，工具包会按窗口的形状来取景：在手机上，画在上方，文字在它下面。<br><br>
<b>上：</b>完成的页面单独打开，从上滚到下。两段录像都是 2 倍速。滚动就是时钟，所以往回滚，故事也会倒着走。一切都用代码画成，不下载图片。这次运行用了 5 分 48 秒的工作时间，38 个片段，4.64 美元的用量。</td>
</tr>
</table>

### 休息时零消耗，备注唤醒 · 参考网站

<table>
<tr>
<td width="30%" valign="top"><img src="docs/assets/gif/wake.en.gif" width="100%" alt="主控休息时来了一条备注，主控被唤醒并完成备注"></td>
<td valign="top"><img src="docs/assets/reference.en.png" width="100%" alt="服务器拍下的 nodejs.org 页面，以及据此修改后的应用顶部导航栏"><br><br>
<b>左：</b>全部构建完成后，主控进入休息，不消耗用量。此时留下的备注把它唤醒（备注上会短暂显示“Waking the resting Worker”），备注留下 8.5 秒后由智能体接手（1.5 倍速）。<br><br>
<b>上：</b>这条备注写的是“看看 https://nodejs.org/en ，把顶部导航栏改成那个网站那样的深绿色横条”（原文为英文）。服务器用 Chrome 拍下那个页面并转交。网站自己的导航栏是白色的，所以智能体按备注的要求用了深绿色，当前页面的标记用了网站主按钮的绿色，菜单也像网站那样排在名称旁边。从留备注到改好用了 20.8 秒，含唤醒时间。</td>
</tr>
</table>

从头到尾的完整录像（韩语字幕）：[docs/demo/](docs/demo/)。

## 真实会话中的测量

目前共进行了 37 次真实会话，由脚本扮演用户。大部分是同一个小需求（两个页面的面包店预约网站，大多带服务器），其中四次是 3D 页面，两次是随滚动展开的故事页，三次是两个工具包之外的需求（一个小游戏、一个销售仪表盘，以及关掉工具包后重做的滚动故事页）。以下是当时测到的数字。与原生 Claude Code 的对比在表格之后。

| | 结果 | 会话 |
|---|---|---|
| 同一时刻工作的智能体（设置为 10 个） | 最多 **9 个** | 第 14、19 次 |
| 对构建中片段的备注：接手 / 完成 | **1.9 秒 / 5.2 秒** | 第 19 次 |
| 对 API 请求的备注：修好并验证 | **6.8 秒** | 第 15 次 |
| 带网址的备注：拍照并应用 | **12.6 秒** | 第 17 次 |
| 从开发阶段开始到第一个智能体上手 | 74 秒 → 修复后 **28 秒** | 第 15 → 16 次 |
| 主控休息时的备注：被唤醒用时 | **6.2 秒、8.2 秒** | 第 17、19 次 |
| 构建期间终端里的权限确认 | 2 次 → 修复后 **0 次** | 第 17 → 19 次 |
| 工作台控制台错误 | **0 个** | 第 17、19 次 |
| 一次完整运行（从规划到完成） | **5–6 分钟**，用量 1.5–1.6 美元 | 第 15–17、19 次 |
| 对 3D 场景中物体的备注：完成 | **19 秒** | 第 31 次 |
| 10 个智能体构建的 3D 页面（从规划到完成） | 工作 **7 分 23 秒**，13 个片段，用量 3.4 美元 | 第 31 次 |
| 对故事页里所画东西的备注：完成 | **27 秒**，其中 19 秒是在两个阶段之间等待 | 第 34 次 |
| 10 个智能体构建的故事页（从规划到完成） | 工作 **5 分 48 秒**，38 个片段，用量 4.6 美元 | 第 34 次 |

**与原生 Claude Code 相比：在两个从未见过的任务上，修改请求为 11 个对 16 个，构建完成后的请求为 4 个对 16 个，用量约为 4 倍。** 带有隐藏偏好的模拟用户在真实浏览器中打开应用，对检查清单中每个不符合的项目提出修改请求。这两个任务（咖啡店菜单和 AA 制计算器）是在产品最后一次修改之后新写的。开始时的回答和隐藏的愿望用固定种子抽签决定，任务和判定代码在第一次运行之前就已提交。每个任务用原生 Claude Code 构建 3 次、用 10 个智能体的 Matryoshka 构建 3 次（Sonnet），所有请求都与会话记录核对后才计数（[bench/](bench/README.md)）。

| | 原生 Claude Code | Matryoshka |
|---|---|---|
| **两个新任务，各 6 次** | | |
| 用户满意之前的修改请求 | **16** | **11** |
| 其中关于开始提问所问风格的 | 3 | 0 |
| 其中在构建过程中提出的 | 0 | 7 |
| 其中在构建完成后提出的 | 16 | 4 |
| 看到第一个页面的时间 | 0.7 分钟 | 1.1 分钟 |
| 整次运行 | 1.7 分钟 | 3.1 分钟 |
| 每次运行的用量 | 0.24 美元 | 1.03 美元 |
| **之前测过的 3 个任务，各 9 次** | | |
| 用户满意之前的修改请求 | 10 | 7 |
| 其中在构建完成后提出的 | 10 | 1 |
| 每次运行的用量 | 0.53 美元 | 1.27 美元 |

消失的是开始提问所涵盖的请求。用户想要的风格是“鲜明大胆”。没有被告知这一点的原生 Claude Code 三次都把菜单做成奶油色背景、没有用任何浓重的颜色，三次都被要求修改。Matryoshka 在构建之前先问，一次也没有被要求修改。店铺地址、复制结果的按钮这类谁也无法事先知道的愿望，两边出现得差不多（13 个和 11 个）。对这类请求，改变的是时间。原生 Claude Code 在完成之前什么都看不到，所以 16 个请求全部在完成之后提出，并且又跑了一轮。使用 Matryoshka 时，用户在设计完成的 1.4 分钟就提出了意见，11 个中有 7 个在构建完成时已经在应用里了。

请把这个对比看作方向，而不是比例：每种条件 6 次和 9 次。在这么小的任务上，原生 Claude Code 不仅更便宜，也更快（全程 1.7 分钟对 3.1 分钟）。模拟用户看到后立刻回答，所以人查看并写下请求的时间不在这些数字里。原生 Claude Code 不会得到开始提问的回答。新的 12 次运行中有一次被判定器的错误破坏，只计入其中真实的 1 个请求（核对方法见 bench 文档）。之前的任务单独列出，是因为产品是在看到它们的结果之后修改的。那里的第一次测量结果相反（14 对 10）：开始时的三个问题虽然问了，但回答只传给了代理，没有传给决定规划和外观的会话。

自动化测试：257 个（`npm run check`），包括由脚本驱动的 10 个智能体通过 MCP 操作打包后的服务器，以及在真实浏览器中打开工作台的测试。另有 50 个基准测试框架的测试单独运行。

## 快速开始

**需要：** 用你自己的账号登录的较新版 Claude Code（已在 2.1.352、2.1.353、2.1.357 和 2.1.358 上验证），Node.js 20.19 及以上和 npm（带服务器的应用需要 22.13 及以上），以及首次安装应用依赖时的网络连接。

```bash
claude plugin marketplace add ggreing/claude-matryoshka
claude plugin install matryoshka@claude-matryoshka
```

以后要升级到新版本时，运行下面两行并重启 Claude Code（更新内容见 [CHANGELOG.md](CHANGELOG.md)）：

```bash
claude plugin marketplace update claude-matryoshka
claude plugin update matryoshka@claude-matryoshka
```

然后在一个空文件夹里：

```bash
mkdir my-app && cd my-app && claude
```

```
/matryoshka:start "社区面包店的预约网站，简单一点"
```

装有 Chrome 或 Edge 时，工作台会以独立窗口打开，否则以浏览器标签页打开。界面跟随浏览器语言（英语、韩语、日语、简体中文），可在右上角切换。为了在你看浏览器时终端保持安静，可以对文件编辑和 Matryoshka 的工具各允许一次，或在项目的 `.claude/settings.json` 中加入以下内容（插件不会改动你的设置）：

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["mcp__plugin_matryoshka_mx__*", "WebFetch", "WebSearch"]
  }
}
```

只输入 `/matryoshka:start` 而不带内容时，会从上次停下的地方继续当前文件夹里的项目。

### 设置

| 变量 | 作用 |
|---|---|
| `MATRYOSHKA_OPEN` | `tab` 总是用浏览器标签页打开，`none` 不打开、只打印地址 |
| `MATRYOSHKA_PREVIEW=off` | 不复制模板、不安装、不运行；只显示片段看板 |
| `MATRYOSHKA_PREVIEW_PORT` | 应用开发服务器的端口 |
| `MATRYOSHKA_PLANNING=quick` | 新项目不与您分步做规划，而是由主控独自写一份简短规划 |
| `MATRYOSHKA_REST_AFTER_SEC` | 无事可做时主控进入休息前的秒数（180） |
| `MATRYOSHKA_CAPTURE=off` | 不给备注里的网站拍照 |
| `MATRYOSHKA_CAPTURE_BROWSER` | 用来拍照的浏览器 |
| `MATRYOSHKA_CHECK_AFTER_MS` | 错误需持续多久才变成任务（6000） |
| `MATRYOSHKA_TRACE=1` | 把每次调用、钩子和请求写入 `.matryoshka/trace.jsonl` |

## 隐私与用量

Matryoshka 运行在你的 Claude Code 会话之内。它不索取、不读取、不存储任何凭据，也不自行调用模型。它的钩子只与 127.0.0.1 上它自己的服务器通信。所有模型调用都由你的会话发出，所以**智能体消耗的是你套餐的用量：10 个智能体的消耗速度大约是 1 个的 10 倍。** 数量由你决定，工作中也可以随时调整。

## 局限

- 只在类似的小需求上实际运行过，所有测量都在 Linux 上进行。
- 指针在发生编辑时才移动；智能体在写下一处修改时，指针会停一段时间。
- 检查能发现坏掉的东西，而不是做错的东西。能运行但行为不对的应用，需要你自己发现。
- 应用的服务器只用于在你电脑上开发：登录是模拟的，不适合放到公网上。
- 3D 场景用来展示物品或场所。它由代码写出的形状、材质和光，加上工具包自带的照片材质、扫描道具和天空构成。里面没有人物：有角色出场的影片，以及像渲染电影那样的写实效果，都不在它能做的范围内（两者都试过，结果不可用）。录制是在没有显卡的机器上做的，所以搭建过程看起来比实际慢。
- 随滚动展开的故事页是用代码画出的 SVG 图画，不导入图片；在真实会话里只把同一个需求做过两次。
- 游戏是简单的画风：图像用代码绘制，或由你放进 `sketches/` 的草图生成（也可以让你电脑上的 ComfyUI 重新绘制，不过这一连接目前只用替身服务器测试过）；声音用代码生成。它是 2D 的，还没有在真实会话里构建过：目前只是在游戏工具包上手工做了一个平台跳跃游戏，并由脚本玩到通关。
- 工具包有四个：3D 场景、随滚动展开的故事页、游戏和 3D 游戏。其他需求都只靠设计指南，在基础应用模板上构建；规划标签页会写明一个计划用五者中的哪一种来构建。3D 游戏先用灰色方块做出可以玩的版本，试玩确认后再加上美术和灯光。3D 游戏工具包目前只用手工制作的游戏试过，还没有在真实会话中运行。在工具包之外，一个游戏和一个仪表盘各在真实会话里做过一次。

全部局限及原因：[docs/REFERENCE.md#known-limits](docs/REFERENCE.md#known-limits)（英文）。

## 文档

| | |
|---|---|
| [docs/REFERENCE.md](docs/REFERENCE.md) | 所有规则、设置、文件、测试和已知局限（英文） |
| [docs/PLANNING.md](docs/PLANNING.md) | 完整设计与每次真实会话的记录（韩语） |
| [docs/CHECKLIST.md](docs/CHECKLIST.md) | 一步步自己验证的方法（韩语） |
| [docs/DESIGN.md](docs/DESIGN.md) | 工作台的设计规范（韩语） |
| [CHANGELOG.md](CHANGELOG.md) | 每个版本的更新内容（英文） |

## 开发

```bash
npm install
npm run check                                # 类型检查、打包、测试
claude --plugin-dir /path/to/this/checkout   # 用这个目录代替已安装的插件
```

修改 `server/src/` 下的内容后，请运行 `npm run build` 重新打包；插件运行的是已提交的打包文件。

## 参与贡献

欢迎提交问题报告、修复、翻译和想法。环境准备、检查方法以及拉取请求的要求见 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。报告问题请[提交 Issue](https://github.com/ggreing/claude-matryoshka/issues/new/choose)。想找第一件可以上手的事，请看带有 [good first issue](https://github.com/ggreing/claude-matryoshka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22) 标签的 Issue。Issue 和拉取请求请用英文或韩文书写。

## 许可证

MIT，见 [LICENSE](LICENSE)。

智能体遵循的设计指南 [skills/build/design.md](skills/build/design.md) 改编自 Damir Sokolovsky 的 [unslop](https://github.com/heydamir/unslop)，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可。应用模板附带 Pretendard、Geist、Instrument、Newsreader、Space Grotesk、Noto Sans 字体，滚动故事套件附带 Bricolage Grotesque 和 Shantell Sans 字体（均为 SIL Open Font License 1.1），以及 Lucide 图标（ISC）。3D 工具包里的照片材质、扫描道具和天空来自 [Poly Haven](https://polyhaven.com)（CC0）。

服务器的打包文件中包含 [pngjs](https://github.com/pngjs/pngjs)（MIT）和 [jpeg-js](https://github.com/jpeg-js/jpeg-js)（BSD-3-Clause，部分为 Apache-2.0），用于读写由草图生成的图像。
