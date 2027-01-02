# UploadSoul 数字分身基座

也可以运行 `python tools/reunion-voice/collect_voice.py $username/uploadsoul-voice-benchmark/1 ../tmp/public.wav ../tmp/review --minutes 45`。将最后的 1 换成实际提交的版本。该工具每分钟查询一次，最多等待指定分钟数，默认只查一次。仅下载三个 JSON 文件，按音频摘要和版本保存状态。重新执行可恢复，不创建任务，不向外发送音频。

### 离线转写与免费显卡

网页、通话、档案和学习流程都不调用 Kaggle 或 ZeroGPU。以下工具在单独的 Python 环境按片段运行，绝不把转写直接写进分身。离线报告是明文，保存在网站仓库外的个人目录。按家庭和人物分开目录，本地妥善保管原音和报告。可用 voice-cuts.py 产生的单人 dry.wav，人工核对说话人、原话和否定词后，再把经过确认的部分收录到工作室。

1. 先运行本机 SenseVoice，完成就保存草稿。支持 8、16 或 24 kHz 单声道 PCM16，时长在 0.25 至 30 秒之间。默认完全本地。使用 Python 3.13，安装 numpy、sherpa-onnx，云端测试另装 gradio_client。本机模型目录由 REUNION_VOICE 指定，沿用 server.py 的模型文件。
2. 可指定已经下载的 Kaggle 报告。按音频字节摘要、模型和两张 T4 的独立矩阵乘法结果核对。缺少、过期、错配和单卡报告均无法冒充双卡结果。Kaggle 页面须先完成 Phone verification，勾选 T4 x2 和显示剩余时长都无法保证实际获得 GPU。一次只提交一个私有任务，设置 540 秒运行上限，排队时间另计。
3. 只有明确允许发送的公开测试片段才可使用 [HF Whisper](https://huggingface.co/spaces/hf-audio/whisper-large-v3)。已有匹配的 Kaggle 转写就跳过备用请求。失败、超时、额度不足时保留本机结果。没有任何草稿时标为 pending，保留原音再执行即可。后到的 Kaggle 草稿可追加，不能替代现有来源。相同目录、同一片段仅由一个进程处理。
4. [ZeroGPU 规则](https://huggingface.co/docs/hub/spaces-zerogpu) 目前按首次使用后的 24 小时计。按每次预留 60 秒估算，工具在同一本机模型目录内以 SQLite 记录滚动 24 小时内的尝试。访客最多 2 次，显式使用免费个人账号时合计最多 5 次，间隔至少 60 秒，同一片段一天至多提交一次。这个本地上限无法反映其他客户端实际消耗。服务端限流或失败后，不切号、不自动转付费。没有任务就不发请求。未安装定时上传服务。
5. 默认不带 HF 凭据。需要个人额度时，在同一虚拟环境将 HF_HOME 指向该环境下的 hf-home，用 hf auth login 登录，然后显式传 --free-account。只接受能核实为免费个人、无组织归属的账号。验证失败则保留本机结果。登录网页与 CLI 相互独立。

在仓库根目录使用已配置的 Python 环境。第一组只做本机处理和测试。

~~~powershell
python tools/reunion-voice/review_voice.py ../private/001-dry.wav ../private/review
python tools/reunion-voice/test_review_voice.py
~~~

下面是可选的**公开合成基准**。每次合成的波形可能有变化，请先试听并核对目标文件。两个 --public-audio-sha256 分别授权把指定的公开片段放入 Kaggle 作业、在缺少结果时发给公开 Space。不要用于私人录音。生成笔记本只在本地写文件。推送会在指定账号下新建或更新 uploadsoul-voice-benchmark，使用互联网下载固定版本的公开 Whisper small 权重。不要把密钥、其他文件或家庭资料加入该目录。

~~~powershell
python tools/reunion-voice/voice_fixture.py ../tmp/public.wav
$username = '替换为自己的Kaggle用户名'
$hash = (Get-FileHash ../tmp/public.wav -Algorithm SHA256).Hash
python tools/reunion-voice/kaggle_voice.py ../tmp/public.wav $username ../tmp/t4-job --public-audio-sha256 $hash
kaggle kernels push -p ../tmp/t4-job --accelerator NvidiaTeslaT4 -t 540
kaggle kernels status $username/uploadsoul-voice-benchmark
# 成功后下载。排队时可先跳过这一行，直接生成本机和备用草稿
kaggle kernels output $username/uploadsoul-voice-benchmark -p ../tmp/t4-out
python tools/reunion-voice/review_voice.py ../tmp/public.wav ../tmp/review --kaggle-report ../tmp/t4-out/asr.json --public-audio-sha256 $hash
~~~

同一段已有草稿时，重新执行最后一条命令会复用各来源的已有结果。报告里的 disagreement 只表示不同转写有文字差异。一致的文字也可能有错。公开 Space 没有提供底层卡号或显存证明，不能据此确认具体 GPU 型号。语音转写、频谱降噪和音色克隆属于不同任务。

[官网](https://www.uploadsoul.com/) · [试聊与纠正](https://www.uploadsoul.com/studio/?learn=1) · [工作室](https://www.uploadsoul.com/studio/)

首轮交付面向普通电脑和手机浏览器。核心的学习与形象计算可在 CPU 上运行。试聊使用两份虚构资料，刷新重置。创建个人档案之后，工作副本保存在浏览器。

## 从一句家常话开始

工作室里点「开始交流」，可以只喊一声熟悉的称呼，或聊一件刚发生的事。默认只有简短问候，没有每日打卡、讲述进度或定时追问。需要主动陪聊时，可在相处方式里自己打开。

例如随口说“我小时候你总说「歇会儿再走」”，用中文双引号或「」标出原话便于识别。能识别的往事先作为待确认草稿留在当前档案，继续聊天不会弹出问卷。点「留住这句」可以核对文字、人物习惯和原话。原话与习惯归属同一条往事，暂停或删除后一起停用。可选填“以后我说哪句话时，用这句原话回答”，只在相同提示下直接引用。语音听写不一定能识别引号，可以手动改正。

想连着讲几句时，进入「记忆库 → 讲一段往事」。可以接着讲上次的话题，或开始新话题。用文字或已开启的听写讲述，只收集用户自己的发言。确认前可编辑或丢弃，挂断时保留未核对的草稿。讲述中的引导问题在本机生成。云端听写和授权合成音色各自独立切换，启用后会发送音频或待朗读的文字。

在「形象」勾选动态形象并从视频中选择一帧，可以使用「帮我找清晰正脸」。浏览器从当前时间起的 12 秒内最多采样 16 帧，比较人脸数量、眼睛开合、头部姿态和局部清晰度。推荐结果需要人眼确认。可手动微调时间、裁切和年龄名称。不要把自动选择当作身份验证。

## 虚构示例

在[试聊](https://www.uploadsoul.com/studio/?learn=1)选择「林叔 → 和林叔见面 → 开始交流」。林叔先问面试近况。可以答「通过了」，它会拟一条带有面试上下文的草稿。问「海棠书社是什么时候开的？」再问「后来呢？」「那之前呢？」可以在 1989 和 1997 年两条有来源的记录间往返。试聊与个人档案隔离，离开后体验中的改动会清空。

在自己的档案里，从「声音与个性 → 相处方式」选择倾听、一起想办法、打趣或自动学习。在「遇到这些事，这个人会怎么说？」里留下熟悉的原话，分别对应受挫、选择、认错、成功、忘记吃饭和想家。可逐条暂停、改写或删除。进展先以草稿出现，确认后才会影响下次见面。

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
  M --> H[表达习惯统计与六类情境应答]
  M --> F1[同话题的事件顺序与待跟进计划]
  I --> F2[最近提到的记忆编号和时间]
  F1 & F2 --> F3[开场和停顿时选择话题]
  R & L & H & F3 --> T[对话决策与来源说明]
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
3. 在形象页勾选在浏览器生成动态形象，选择获授权的单人正面照或视频帧。首次按需加载约 14 MB。可保留原背景，按年龄命名、切换。视频可提取后续至多三秒的相对头部转动，8 帧每秒。见面页可在书房和海边切换。解码后的声音驱动开口和圆唇，眉眼与点头会根据交谈状态微调。设备系统朗读没有可分析的音轨。面部网格的效果受底图影响，无法精确还原口型或一个人的真实动作习惯。

## 什么会被学到

- 原文、发生时间、录入时间、讲述者、确认状态、版本号和应答提示各自独立。用户手动记下的内容视为确认。旧站、聊天导入和通话新线索需要核对。分身生成的回答不会自动变成生平事实。
- 语义模型使用 BGE small zh v1.5 的量化 ONNX 和单线程 WebAssembly。往事按句切片，原文匹配与向量命中合并排序。人物关系、年份、相反含义和提问意图影响能否引用。阈值和中文规则会漏判，证据可检查。
- 最近至多 80 组确认应答按答案分组。每人独立拟合带正则项的核最小二乘分类器，输出同时受相似度、类别分数和领先幅度约束。分类权重和向量只在运行时存在。用户改动资料后重算，已停用材料不再作为依据。发生更正时保留可撤回的一版原话，彻底删除需删除整条并处理旧备份。大语言模型参数保持不变。
- 有五组以上不同问法后，学习典型句长与追问频率。用不同的已确认回答统计常用开头和回应倾向，手动选择优先。相处情境使用本人或家人确认的原话，不把系统生成的应答当作证据。人格表现仍受样本和中文规则限制。
- 给一组往事填相同的「话题名称」。可沿事件日期向前、向后追问，也可按事件和讲述者核对。年份存在分歧时应核对来源。近况按新旧串联，确认结果后停止追问旧计划。当前只识别部分常见主题和结果词，遇到歧义时可人工改草稿。
- 「也会主动找话题」只在见面中工作。停顿 18 秒且没有输入、静音、遮挡或待回答的问题时，每轮最多接话一次。避开近期提过的记录、敏感词、明确拒绝的话题和单条「不主动提」标记。不能依靠关键词识别所有敏感内容。可选「先听我说」，或用「你起个话题」手动触发。
- 每个分身保留至多 100 条已确认记忆的最近提及时间。同步时逐条取较新值，移除已删除或暂停的条目，不用提及时间改写事件日期。挂断后清空整段通话，只有草稿、经确认的内容、纠正和关联编号及时间进入档案。
- 使用 MediaPipe Face Landmarker 和原有 WebGL 面网格。单人检测不代表已验证身份。对侧脸、多人、遮挡、没有 WebGL 的设备保留原照片路径。参考 [Google 的网页实现说明](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js)。
- 语音剪辑按声道、停顿和能量提名片段，手动试听、收窄范围并确认说话人。可按需削弱低频风噪，查看连续有声估计、削波提示并下载 WAV。可用选段作开场，或单独允许在命中本人确认的逐字相同应答时播放。禁止用生成的近似句触发原声。持续风浪和重叠说话可能需要独立修复。系统朗读需要自选。VITS、OpenVoice 和 ZipVoice CPU 实验保留在工具目录，线上没有提供克隆新句子的能力。

## 账号、存储与成本

使用原项目 zixweqzidxgdmuygwhjt。旧 profiles 与 memory_fragments 由用户会话按 owner 和 profile 读取并复核。导入文字不改旧表，不搬旧音视频。访客与登录账号分开，访客档案不会自动并到账号。共用系统账户下的 IndexedDB 工作副本没有加密，清浏览器数据会丢失。请在可信设备使用并先导出加密备份。

手动同步前在浏览器使用备份口令加密。云端校验用户并按对象版本阻止旧端覆盖，单份加密档案上限 40 MB。云端删除、移除本机和清理离线备份是不同操作。不要把云端副本当成唯一备份。Supabase 项目位于新加坡，当前部署不承诺北美境内存储，也未验证中国大陆连通性。

Gemma 接话与 Whisper 听写单独选择，进入见面默认关闭。接话只发送符合条件的本句、上轮连续完成的云端对话、有限风格偏好，以及用户本次逐条勾选的至多两句已确认口吻示例（各不超过 60 字）。不会传出本地检索的往事或档案。口吻示例在挂断后清空选择。听写发送分段音频，最长 30 秒。原话可能本身包含私密信息。调用按日限制到每账号 45 次接话和 30 段听写，全站分别 90 次和 60 段，固定公开示例另限 18 次。请求可能失败并消耗计数。额度控制次数，不能保证账号总账单为零。上线扩大用量前检查 [Workers AI 计费](https://developers.cloudflare.com/workers-ai/platform/pricing/)、R2、D1 和账号共享用量。没有到其他付费模型的自动回退。

### 真实账号回归

使用官网已登录账号，进入「加密同步 → 检查同步是否正常 → 运行同步自检」。自检用随机档案编号和临时口令建立一份仅含虚构内容的档案，两个独立客户端分别恢复、各新增一条记忆，合并后核对 3 条内容、版本 3 和旧版保护，再核对并清除测试副本。自检使用同一浏览器、同一账号，不能取代两台真机的集成测试。自检期间请保持页面打开，遇到中断可按编号核对临时副本。

### 算力与声音选择

- 现有浏览器继续承担检索、个体应答分类、主动话题与形象渲染。按 [Kaggle Notebooks](https://www.kaggle.com/docs/notebooks) 的会话限制，双 T4 仅用于离线对照实验。先用虚构或已获准的素材分别跑语音与口型，周额度以账号实际显示为准。暂不启用 [Oracle A1](https://docs.oracle.com/en-us/iaas/Content/Compute/References/computeshapes.htm)。
- 海边对话先按停顿切开，逐句核对远处说话人。保留未经处理的版本，与轻度低频滤波版逐句对听。目标是连续清晰的人声，避免把不同人的样本混在一起。参考 [百炼复刻要求](https://help.aliyun.com/zh/model-studio/voice-cloning-user-guide) 选 10 至 20 秒素材，至少包含连续 5 秒清晰内容。若达不到要求，优先保留真实短句。
- [离线盲听工具](../tools/reunion-voice/listen.html) 可以直接用浏览器打开。选择原声和两份不同文件名的候选录音，随机隐藏来源并近似匹配音量。听完三段，分别评价相似度、自然度、语气停顿和发音，揭晓后由用户自行保留结论。工具不调用模型、不外发样本、不写入个人档案。
- 候选为百炼 CosyVoice 和 [硅基流动 CosyVoice2](https://docs.siliconflow.cn/docs/userguide/capabilities/text-to-speech)。按同一段录音和逐字稿比较，在同一组未出现在样本里的普通话句子上盲听。家属分别评分本人相似度、自然度、停顿、字音、口音，另记首音延迟和每分钟实际成本。复刻需合法授权和通过供应商审核，默认不外发音视频，不自动开通计费。

### 语音接入与预算保护

Cloudflare Worker 的 `POST /v1/speech` 通过 Supabase 验证账号，按账号与已同步档案编号查找已审核的音色，再核对 D1 中对应档案是否仍存在。只有档案编号时返回可用供应商的名称。发音时前端只提交档案编号、所选供应商和不超过 120 字的待朗读文本。优先播放已核对原声，其次才调用本次选择的合成音色。服务失败回到字幕，无自动重试或跨供应商切换。

1. 先核对材料与授权，按供应商要求注册音色。百炼返回 voice_id，硅基流动返回 speech: 开头的 uri。复刻注册与授权审查目前由管理员完成。网站没有自动送样或生成音色的入口。
2. 仅在服务器配置机密。百炼需要 DASHSCOPE_API_KEY 与 DASHSCOPE_WORKSPACE，本版使用北京业务空间的 [CosyVoice HTTP 接口](https://help.aliyun.com/zh/model-studio/cosyvoice-tts-http-api)。硅基流动需要 SILICONFLOW_API_KEY，使用 [CosyVoice2 语音接口](https://docs.siliconflow.cn/docs/userguide/capabilities/text-to-speech)。两条线路都涉及所选文字在中国大陆的处理。禁止把这些值或音色表放入前端环境。
3. VOICE_BINDINGS 为 Worker 私密 JSON 数组。每条包含 owner（账号 ID）、slot（云端档案 ID）、provider（bailian 或 siliconflow）、voice（注册音色 ID）、approved（布尔值 true）。百炼还要填注册时的 model，支持 cosyvoice-v3-plus、cosyvoice-v3-flash 及对应的 v3.5。撤回授权时移除对应映射，并在供应商处按需删除音色。
4. VOICE_DAILY_CALLS 缺失、为零或超过 180 时关闭所有外部语音合成。开启时每用户上限 60 次，且受全站上限约束，按 UTC 日期计数。失败也可能消耗调用额度。调用次数限制不能替代供应商账户的金额上限。
5. 同步一次档案后进入「分身设置 → 授权合成音色」，检查已开通的音色。仅在自己选择后为本次通话发送回复文本。挂断时清除选择。

### 本地声音处理与 Kaggle

`tools/reunion-voice/shore.py` 默认只对合成信号做测试，允许用 CPU 回退。记录的 GPU 数量来自 PyTorch 实测，不能用申请的设备名称替代。若两张卡都可用，则两种降噪强度分别在不同卡上运行。合成信号的误差改善不代表真实人声的相似度。

本机安装 torch 和 numpy 后，可在一个新的私密输出目录执行 `python <脚本路径> --local <单人片段.wav> <同场景纯环境声.wav>`，输入均为 24 kHz 单声道 PCM16。处理仅针对低频与背景噪声，保留原文件，生成轻度与中度两个候选 WAV。选段要避开其他说话人。切勿把家庭资料、凭据或真实输出放入仓库或测试 Notebook。

Windows 可按 [Kaggle 官方授权说明](https://github.com/Kaggle/kaggle-cli/blob/main/skills/references/auth.md) 使用本机用户目录下的 .kaggle/access_token。另一种方式是在仓库根目录运行 `python -m venv ../tmp/kaggle-cli` 后，用该环境安装 Kaggle CLI 2.2.6，再双击 tools/kaggle-login.cmd，以浏览器授权。两种方式任选一种。

## 重建与回退

在仓库根目录安装项目原依赖，设置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY，后者使用可发布的浏览器密钥。Worker 的 SUPABASE_PUBLISHABLE_KEY 通过部署环境提供。不要提交环境文件、模型、录音或备份。

```sh
npm ci --prefix tools/encoder --ignore-scripts
node tools/encoder/pack.mjs --fetch
node tools/prepare-home-film.mjs "<已获准公开的首页原片路径>"
node cloud/build.mjs --site
node cloud/build.mjs
node --test tests/personas.test.mjs tests/reunion.test.mjs tests/learning.test.mjs tests/cloud.test.mjs tests/engine.test.mjs tests/continuity.test.mjs tests/episodes.test.mjs tests/rollover.test.mjs
node tools/encoder/benchmark.mjs
node tests/engine.e2e.cjs
node tests/listen.e2e.cjs
node tests/film.e2e.cjs
node tests/studio-live.e2e.cjs
```

模型打包校验 SHA-256，默认读取上一级 tmp/us-engine 缓存。影像预处理需要 ffmpeg 与 ffprobe。浏览器测试需要 Playwright 和 Chromium，可用 PLAYWRIGHT_MODULE、CHROME_BIN、STUDIO_PREVIEW 指向现有环境。TEST_MOTION 可传入只含虚构单人正脸的短视频来覆盖采样路径。studio-live 用全新浏览器验证两个 Google 入口与 API 状态，只验证跳转，不会登录。TEST_FIXED_SAMPLE=yes 时额外消耗一次公开示例用量。98 例是开发回归集，不能表示陌生家庭的准确率。

一次部署完成并通过域名实测后，运行 `node cloud/rollover.mjs`（预览）或 `node cloud/rollover.mjs --site`（官网），在本机 dist 下记录已验证的入口脚本、样式和 Web Worker。下次构建会额外带上这组文件，让发布切换时仍拿到旧 HTML 的浏览器也能加载。切换构建机时需带上对应 verified 清单。不要在部署验证前更新清单。

先部署 cloud/wrangler.jsonc 验证独立预览、AI 与档案 API，再部署 cloud/wrangler.site.jsonc。部署时保留已有环境变量。第二个 Worker 仅接管 www 首页、/studio 和 /studio/*。原 /login、/dashboard、英文页等仍交给原站。要单独恢复首页，从第二个配置移除根路由并重新部署，工作室仍可用。要回退代码，恢复对应 Worker 的历史版本并核对路由，保留原始资料与备份。数据库无需为本次变更迁移。
