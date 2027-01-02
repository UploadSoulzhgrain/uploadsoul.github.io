# UploadSoul 数字分身基座

[官网](https://www.uploadsoul.com/) · [试聊与纠正](https://www.uploadsoul.com/studio/?learn=1) · [工作室](https://www.uploadsoul.com/studio/)

首轮交付面向普通电脑和手机浏览器。核心的学习与形象计算可在 CPU 上运行。试聊使用两份虚构资料，刷新重置。创建个人档案之后，工作副本保存在浏览器。

## 技术框架

```mermaid
flowchart TD
  A[原网站 Google 或邮箱登录] --> B[Supabase Auth]
  B --> C[账号空间]
  G[访客空间] --> D[档案编辑器]
  C --> D
  O[原站档案与文字记忆] -->|用户选取 / 只读| P[来源与确认队列]
  F[聊天 / 文字 / LoomInk / 家人口述] --> P
  P --> D
  D --> I[(IndexedDB 按账号和人物存储)]
  I --> M[确认的往事 / 近况 / 应答]
  M --> K[浏览器 Web Worker · BGE 中文向量]
  K --> R[原文与语义排序 / 时间线 / 证据]
  K --> L[每人独立的应答分类器]
  M --> H[表达习惯统计]
  R & L & H --> T[对话决策与来源说明]
  T --> X[见面与试聊]
  X -->|用户纠正与近况| P
  I --> V[原声切片 / 逐句核对]
  I --> J[MediaPipe 面部点 / 相对头部运动]
  V & J --> W[Web Audio 与 WebGL]
  W --> X
  C -->|手动同步| E[浏览器加密]
  I --> E
  E --> Q[Cloudflare Worker 校验 Supabase 会话]
  Q --> Y[(私有 R2 密文 / D1 版本和额度)]
  X -->|分别选择听写或接话| S[Worker 鉴权与用量限制]
  S --> Z[Whisper / Gemma]
```

## 先看三种变化

1. 在试聊里开启本机学习。给阿兰教一句更熟悉的回答，再把「今天工作把我累坏了」换成「干了一天活，累坏了」。切换林叔、暂停资料、恢复、撤销纠正，观察引用和回答如何变化。第一次会按需加载约 37 MB 的语义模型与执行文件。
2. 在工作室建立分身，记下「那年我们搬家了」，发生时间写 1992，填上讲述者。在见面里问「我们哪一年搬家的？」。在本次对话中查看来源。分歧的年份会提示核对。「后来呢」优先找时间更晚、人物相关且尚未讲过的记录。
3. 在形象页勾选在浏览器生成动态形象，选择获授权的单人正面照或视频帧。首次按需加载约 14 MB。可保留原背景，按年龄命名、切换。视频可提取后续至多三秒的相对头部转动，8 帧每秒。见面页可在书房和海边切换。单帧网格、眨眼和音量驱动开合有表现上限，不能由此推断一个人的真实动作习惯。

## 什么会被学到

- 原文、发生时间、录入时间、讲述者、确认状态、版本号和应答提示各自独立。用户手动记下的内容视为确认。旧站、聊天导入和通话新线索需要核对。分身生成的回答不会自动变成生平事实。
- 语义模型使用 BGE small zh v1.5 的量化 ONNX 和单线程 WebAssembly。往事按句切片，原文匹配与向量命中合并排序。人物关系、年份、相反含义和提问意图影响能否引用。阈值和中文规则会漏判，证据可检查。
- 最近至多 80 组确认应答按答案分组。每人独立拟合带正则项的核最小二乘分类器，输出同时受相似度、类别分数和领先幅度约束。分类权重和向量只在运行时存在。用户改动资料后重算，已停用材料不再作为依据。发生更正时保留可撤回的一版原话，彻底删除需删除整条并处理旧备份。大语言模型参数保持不变。
- 有五组以上不同问法后，学习典型句长与追问频率。明确表达的偏好也会生效。不能据此推断完整人格。
- 使用 MediaPipe Face Landmarker 和原有 WebGL 面网格。单人检测不代表已验证身份。对侧脸、多人、遮挡、没有 WebGL 的设备保留原照片路径。参考 [Google 的网页实现说明](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js)。
- 语音剪辑按声道、停顿和能量提名片段，手动试听、收窄范围并确认说话人。仅保留选段可作为原声开场。持续风浪和重叠说话可能需要独立修复。系统朗读需要自选。VITS、OpenVoice 和 ZipVoice CPU 实验保留在工具目录，线上没有提供克隆新句子的能力。

## 账号、存储与成本

使用原项目 zixweqzidxgdmuygwhjt。旧 profiles 与 memory_fragments 由用户会话按 owner 和 profile 读取并复核。导入文字不改旧表，不搬旧音视频。访客与登录账号分开，访客档案不会自动并到账号。共用系统账户下的 IndexedDB 工作副本没有加密，清浏览器数据会丢失。请在可信设备使用并先导出加密备份。

手动同步前在浏览器使用备份口令加密。云端校验用户并按对象版本阻止旧端覆盖，单份加密档案上限 40 MB。云端删除、移除本机和清理离线备份是不同操作。不要把云端副本当成唯一备份。Supabase 项目位于新加坡，当前部署不承诺北美境内存储，也未验证中国大陆连通性。

Gemma 接话与 Whisper 听写单独选择，进入见面默认关闭。接话只发送符合条件的本句、至多一句最近文字和有限风格偏好。听写发送分段音频，最长 30 秒。原话可能本身包含私密信息。调用按日限制到每账号 45 次接话和 30 段听写，全站分别 90 次和 60 段，固定公开示例另限 18 次。请求可能失败并消耗计数。额度控制次数，不能保证账号总账单为零。上线扩大用量前检查 [Workers AI 计费](https://developers.cloudflare.com/workers-ai/platform/pricing/)、R2、D1 和账号共享用量。没有到其他付费模型的自动回退。

## 重建与回退

在仓库根目录安装项目原依赖，设置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY，后者使用可发布的浏览器密钥。Worker 的 SUPABASE_PUBLISHABLE_KEY 通过部署环境提供。不要提交环境文件、模型、录音或备份。

```sh
npm ci --prefix tools/encoder --ignore-scripts
node tools/encoder/pack.mjs --fetch
node tools/prepare-home-film.mjs "<已获准公开的首页原片路径>"
node cloud/build.mjs --site
node cloud/build.mjs
node --test tests/personas.test.mjs tests/reunion.test.mjs tests/learning.test.mjs tests/cloud.test.mjs tests/engine.test.mjs
node tools/encoder/benchmark.mjs
node tests/engine.e2e.cjs
node tests/film.e2e.cjs
node tests/studio-live.e2e.cjs
```

模型打包校验 SHA-256，默认读取上一级 tmp/us-engine 缓存。影像预处理需要 ffmpeg 与 ffprobe。浏览器测试需要 Playwright 和 Chromium，可用 PLAYWRIGHT_MODULE、CHROME_BIN、STUDIO_PREVIEW 指向现有环境。TEST_MOTION 可传入只含虚构单人正脸的短视频来覆盖采样路径。studio-live 用全新浏览器验证两个 Google 入口与 API 状态，只验证跳转，不会登录。TEST_FIXED_SAMPLE=yes 时额外消耗一次公开示例用量。98 例是开发回归集，不能表示陌生家庭的准确率。

先部署 cloud/wrangler.jsonc 验证独立预览、AI 与档案 API，再部署 cloud/wrangler.site.jsonc。部署时保留已有环境变量。第二个 Worker 仅接管 www 首页、/studio 和 /studio/*。原 /login、/dashboard、英文页等仍交给原站。要单独恢复首页，从第二个配置移除根路由并重新部署，工作室仍可用。要回退代码，恢复对应 Worker 的历史版本并核对路由，保留原始资料与备份。数据库无需为本次变更迁移。
