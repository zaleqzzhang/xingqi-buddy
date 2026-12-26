<div align="center">

# 🌟 星奇伙伴 · Xingqi Buddy

> 🌐 **在线体验（GitHub Pages 已开启，开箱即用）**：**[https://zaleqzzhang.github.io/xingqi-buddy/](https://zaleqzzhang.github.io/xingqi-buddy/)**
>
> 📦 **GitHub 仓库**：代码、音频与 CI/CD 工作流已全部推送至本仓库 `main` 分支
>
> 🎧 **已内置大模型预录高清配音**：**2531 段**（MiniMax Speech 2.8 HD 真人感合成，音色随模式自动切换），无需配置 API Key 点开即听。百科精选与快捷话题整段原声命中率 **100%**。



**儿童 AI 语音陪聊与学习乐园** —— 一个会听、会说、会讲知识的 AI 小伙伴

[![GitHub Pages](https://github.com/zaleqzzhang/xingqi-buddy/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/zaleqzzhang/xingqi-buddy/actions/workflows/deploy-pages.yml)
![License](https://img.shields.io/badge/License-MIT-blue.svg)
![PWA](https://img.shields.io/badge/PWA-offline--ready-6c5ce7.svg)
![零依赖](https://img.shields.io/badge/Zero%20Dependencies-%E2%9C%93-brightgreen.svg)

**在线体验** → [https://zaleqzzhang.github.io/xingqi-buddy/](https://zaleqzzhang.github.io/xingqi-buddy/)

> ✅ 已通过 GitHub Actions 部署上线（`build_type: workflow`），点击上方链接即可在线使用。

</div>

星奇伙伴是一款运行在浏览器中的儿童语音陪伴 PWA：它既能陪孩子**探索百科知识**，又能当**英语外教**练习口语，还能**辅导数学语文英语作业**，或作为**贴心的小伙伴**一起讲笑话、猜谜语、聊心事。全程可语音对话，支持安装到桌面与离线使用。

## ✨ 效果预览

| 桌面端主页 | 语音通话视图 | 移动端 |
| --- | --- | --- |
| ![桌面端主页](./screenshots/home-desktop.png) | ![语音通话](./screenshots/voice-mode.png) | ![移动端](./screenshots/mobile-view.png) |

## 🎡 四大模式

### 🪐 百科探索（Explore）

天文、地理、历史、自然、科学五大分类、**90+ 个高质量话题**，每个话题都有高保真插画、生动讲解、冷知识与互动提问。

> 💬 「太阳系有几颗行星？」「黑洞是什么？」「长城有多长？」「恐龙为什么灭绝？」

### 🇬🇧 英语外教（English）

和 Miss Star 外教进行 **6 大场景角色扮演**（打招呼、餐厅点餐、动物园、太空、购物、天气），支持**跟读纠音**、单词句型讲解与地道表达润色。

> 💬 「我想练习餐厅点餐」「apple 是什么意思」「练习跟读」→ 「Hello! Nice to meet you!」

### 📚 作业辅导（Tutor）

启发式分步辅导，绝不直接甩答案：**纯算式**（含分数、小数、百分数、括号、乘方）、**应用题**（鸡兔同笼、行程、面积、平均数等 10+ 类）、**古诗接句**、成语、近反义词与英语语法。

> 💬 「鸡兔同笼，共有 10 个头，28 只脚，鸡和兔各几只？」「床前明月光」→ 「疑是地上霜」

### 🧸 伙伴闲聊（Buddy）

健康笑话（不重复循环）、脑筋急转弯互动、成语故事、猜数字小游戏与**温暖的心情陪伴**，遇到敏感话题会正向引导并提醒求助家长老师。

> 💬 「讲个笑话」「来个脑筋急转弯」「我今天考试没考好，有点难过」

## 🖥️ 页面 / 语音双视图

- **界面切换**：点击顶栏的「图文陪聊 / 语音通话」分段控件。
- **语音指令切换**：直接说 **「切换到语音模式」**「切换到英语模式」「切换到作业辅导」等即可，无需动手。

## 🎙️ 大模型生成的高保真插画与多角色 HD 预录配音

全部插画由大模型生成，配音采用多角色 HD 预录音色，并随模式自动切换：

| 模式 | 角色 | 音色 |
| --- | --- | --- |
| 百科探索 | 探索队长 | `clever_boy` |
| 英语外教 | Miss Star 外教 | `English_Graceful_Lady` |
| 作业辅导 | 知夏老师 | `presenter_female` |
| 伙伴闲聊 | 小同桌星宝 | `lovely_girl` |

播放采用**智能回退**：家长配置的实时 TTS → 预录 HD MP3 → 系统 Web Speech 自然音，确保任何环境下都能开口说话。

## 🔌 实时大模型增强（家长设置）

在「家长设置 → 家长进阶」里填写任意 **OpenAI 兼容接口**的 `baseUrl / key / model / ttsModel / ttsVoice`，即可让任意开放问题获得实时大模型问答与 HD TTS 配音。

> 🔒 **密钥仅保存在本机浏览器 `localStorage`**，不会上传到任何第三方服务器。

## 📱 安装到桌面（PWA）

- **电脑 Chrome / Edge**：地址栏右侧「安装」图标 → 安装，或菜单 → 安装「星奇伙伴」。
- **Mac Safari**：分享 → 「添加到程序坞」。
- **iPhone / iPad**：Safari 分享 → 「添加到主屏幕」。
- **Android**：浏览器菜单 → 「安装应用 / 添加到主屏幕」。

安装后可**离线使用**（Service Worker 预缓存核心资源，音频首次播放后即可离线收听）。

## 🧩 三种桌面组件形态

1. **快捷小部件（PWA shortcuts）**：安装后长按图标，可直接进入「百科探索 / 英语外教 / 作业辅导 / 伙伴闲聊」四个模式。
2. **独立小组件窗口**：`widget.html` 一个 360×520 的精简陪聊窗口，可单独打开、拖到角落。
3. **置顶悬浮小窗（Document Picture-in-Picture）**：Chrome / Edge 桌面端点击「置顶悬浮小窗」，星奇会变成**始终在最前**的小球——**边写作业边聊，不挡其他软件**！

> ⚠️ 诚实说明：网页应用受系统沙箱限制。iOS / Android 的主屏幕组件通过系统支持的「添加到主屏幕 / 快捷指令」呈现；Windows / macOS 通过 `.url` 快捷方式 / 固定到任务栏与置顶小窗实现，**不会夸大系统能力**。

## 🔒 隐私与儿童安全设计

- **无广告、无社交陌生人**，全程仅与星奇对话。
- **聊天仅保存在本机**，不经过任何账号体系或云端数据库。
- 敏感话题**正向引导**，不提供任何危险建议，并温柔提醒求助家长老师。
- 家长可设置昵称、年级、语速、护眼提醒与连续对话等。

## 🗂️ 目录结构

```text
xingqi-buddy/
├── index.html               # 主页面（双视图 + 四模式）
├── widget.html              # 独立桌面小组件
├── manifest.webmanifest     # PWA 清单
├── sw.js                    # Service Worker（离线缓存）
├── .nojekyll                # 让 GitHub Pages 原样服务 WebP/JSON
├── css/styles.css           # 「星空成长岛」主题样式
├── js/
│   ├── knowledge.js         # 知识库（话题/笑话/谜语/成语/古诗/英语）
│   ├── engine.js            # 对话引擎（意图识别/数学/英语/陪伴）
│   ├── voice.js             # 语音识别与多音色朗读
│   ├── app.js               # 主页面集成
│   └── widget.js            # 小组件集成
├── assets/
│   ├── images/              # WebP 插画
│   ├── audio/               # HD 预录 MP3 + manifest.json
│   └── icons/               # PWA 图标（192/512/maskable）
├── screenshots/             # 效果图
├── tests/
│   ├── unit.test.js         # 纯 Node 单元测试
│   └── e2e-cdp.mjs          # 零依赖 CDP 端到端测试
└── .github/workflows/
    └── deploy-pages.yml     # GitHub Pages 自动部署
```

## 🚀 本地运行

```bash
cd xingqi-buddy
python3 -m http.server 8080
# 打开 http://localhost:8080/
```

## 🧪 运行测试

```bash
# 单元测试（纯 Node，零依赖）
node tests/unit.test.js

# 端到端测试（需系统 Chrome，零 npm 依赖）
node tests/e2e-cdp.mjs
```

## 🛠️ 技术栈

- 原生 **HTML / CSS / 原生 JavaScript**（ES5/ES2020，无构建、无框架、零第三方依赖）
- **Service Worker + Web App Manifest** 实现 PWA 离线能力
- **Web Speech API**（识别 + 合成）与预录 HD MP3 多音色
- **GitHub Actions**（官方 Pages Actions）自动测试与部署

## 📄 License

MIT © Xingqi Buddy Contributors
