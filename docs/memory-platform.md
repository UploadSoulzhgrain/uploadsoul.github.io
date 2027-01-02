# UploadSoul 多用户记忆服务 v0.5

[网站工作室](https://www.uploadsoul.com/studio/) · [首页演示](https://uploadsoul-memory.kingsleyzhang2011.workers.dev/) · [分身工作室预览](https://uploadsoul-memory.kingsleyzhang2011.workers.dev/studio) · [网站登录](https://www.uploadsoul.com/studio/login) · [本机服务与备份](reunion-local.md)

预览环境与正式站使用同一 Supabase 项目的登录身份。浏览器按域名隔离本地数据。预览站、本机开发站和正式站的访客档案彼此独立。需要移动访客资料时，先在原浏览器导出加密备份，再用目标账号登录，从备份新建。

站点统一复用 src/pages/LoginPage.jsx 和 RegisterPage.jsx。网站工作室与 www.uploadsoul.com 的原页面共用 Supabase 登录状态。Google 登录和邮件登录链接使用已获原 Supabase 项目允许的 https://uploadsoul.com/studio/ 接收回调，再经原网站的 308 跳转进入 www 同路径。无需为 workers.dev 增加通配符或修改 Site URL。若在预览域名开始 Google 登录，完成后会进入正式网站的工作室。请从网站工作室直接开始测试，访客资料和本机档案不会在两个域名间自动转移。

## 从资料到分身

1. 登录后创建档案。一个账号可以建立多个分身，各自保存形象、原声参考、称呼、习惯和记忆。暂时没有账号也能访客试用。
2. 在“记忆”里写下往事、近况、说话习惯，或附上照片、录音、短视频。可以导入 TXT、Markdown 和 LoomInk 单条原文包。录音听写依赖本机服务，预览站可手动写说明。
3. 打开“从聊天记录学习”，按“名字：内容”逐行粘贴选定的聊天，指定本人。选“学原话”会配对前一句和本人紧接着的回应。选“收录往事”只保留选定说话人的原文。先去掉隐私内容和不相关的说话人。规则只能识别部分敏感数据，无法鉴别一段话是否由真人说出。
4. 在“待确认”核对每条资料的来源、上下文和说话人。确认后可参与检索和类似提问的回应，暂停使用可退回草稿。已开始的对话可能仍有旧上下文，修改后挂断再开始。在“本次对话”里可以为回复纠正口吻。模型生成的台词不会自动成为生平事实。
5. 回到“我的分身”，点“加密同步”。首次上传时给每个档案设置独立密码。密码应另外妥善保存。没有密码就无法解密，账号密码重置也不能恢复档案密码。本机工作副本未加密，退出账号后仍留在本机。只在可信设备上使用。
6. 每次需要跨设备使用时，手动同步。另一台设备登录同一账号后点“取回档案”。未解密的档案以随机编号、版本、时间和大小区分，本机查看档案时会显示名字。修改后再次同步才会上传。删除本机档案和删除云端副本是两个独立操作。

## 技术分工

| 位置 | 处理内容 | 不保存的内容 |
| --- | --- | --- |
| Supabase Auth | 原账号登录，校验登录令牌并提供用户 ID | 本次工作没有向原业务表写入分身资料 |
| 浏览器 IndexedDB | 按账号及分身保存工作副本、资料、同步版本、上次同步内容的指纹 | 不保留档案密码和完整通话记录 |
| 浏览器学习模块 | 提取和核对原话、例句匹配、按相关性检索、纠正与撤回 | 不修改模型权重 |
| Cloudflare Worker | 对每个请求向原 Supabase 验证账号，按用户 ID 限制读写，核对版本与用量 | 不接收档案密码 |
| Cloudflare D1 | 账号 ID、随机档案与对象编号、版本、时间、字节数和每日操作计数 | 不保存人物姓名、照片、原声与记忆明文 |
| 私有 R2 | 加密档案，包括草稿、附件、形象和声音样本 | 不提供公开对象链接 |
| 可选本机服务 | 普通话听写、通用音色合成、照片处理和本机模型对话 | 无需把私人样本送到外部推理服务 |

档案由客户端打包成 USOUL-1，使用现有 Web Crypto 加密备份模块。云端包内同时核对所属账号和随机档案编号。服务端只检查格式标记和大小，无法判断改造后的客户端是否正确加密。不要把云存储当成唯一备份。

每次同步前检查登录身份和上次版本。新设备以解密后的版本为基准。两端共同修改时，按人物属性、记忆、照片和原声编号比较各自与基准的差异。一端删除且另一端未改的条目会删除。不同条目自动合并，同一条目存在不同修改时，用户可将本机改动另存为独立档案。不会自动判定两段不同文字是否在讲同一件事。

服务端先预留容量，再写独立对象，最后有条件地切换当前版本。旧对象在正常流程中随即移除。若发生中断，后续写入时会检查并清理超过一小时且不再引用的对象。D1 只维护当前版本，版本号不提供历史回滚。高频同步、大型原片和自动家人共享尚未开放。

## 试用限制

单份加密包至多 40 MiB。每账号合计 128 MiB，最多同时占用 32 个对象名额。整个试用环境上限 512 MiB。写入时新旧两版和未清理对象都计入容量。每天按 UTC 共用 200 次上传尝试和 2000 次下载，更新前的解密校验也算下载。服务没有开启付费推理。这些是本应用的限制，不是 Cloudflare 账号账单的绝对上限。跨项目用量、身份验证、Worker 请求和 D1 操作仍需在各服务中监看。

正式推广前还需要账号注销后的数据清理、滥用限流、容量监控、异地恢复演练、数据区域及授权流程评审。宠物与其他角色可复用档案和存储接口，当前对话规则主要面向中文人物。没有启用真人音色复刻、自动微调、生成式视频或中国大陆专用部署。

## 开发与发布

工作目录为仓库根目录。使用现有项目依赖，Node 24 和 Wrangler 4。浏览器端仅配置 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY，后者为公开发布密钥。Worker 的 SUPABASE_URL 必须指向同一项目，SUPABASE_PUBLISHABLE_KEY 通过 Wrangler secret 配置。不要使用 service role 或提交本机环境文件。

~~~powershell
node --test tests/reunion.test.mjs tests/personas.test.mjs tests/learning.test.mjs tests/cloud.test.mjs
node tools/prepare-home-film.mjs
node cloud/build.mjs --site
wrangler deploy --keep-vars --config cloud/wrangler.site.jsonc
node cloud/build.mjs
wrangler d1 migrations apply uploadsoul-memory --remote --config cloud/wrangler.jsonc
wrangler deploy --keep-vars --config cloud/wrangler.jsonc
node tests/vault.e2e.cjs
node tests/google-login.e2e.cjs
node tests/google-handoff.e2e.cjs
node tests/film.e2e.cjs
~~~

独立预览构建仅打包首页、工作室和指定演示资源。不要把本机开发目录或整个 public 目录作为 Worker 的资源目录。网站工作室由 uploadsoul-studio 单独发布，仅覆盖 www.uploadsoul.com 的 /studio 和 /studio/* 路径，原首页与原登录路由仍由 uploadsoul-main 提供。若要回退，可在 Cloudflare 将 uploadsoul-studio 回滚至先前部署，或移除该服务的两个路径绑定，恢复原站的通配路由。

首页使用经授权公开的静音演示片，与私人档案分开。准备命令使用 FFmpeg 和 ffprobe，默认从仓库上级目录读取原版 MOV，也可以将原片路径作为参数。仅去除上下黑边，输出 540 × 864 和 900 × 1440 的 H.264 MP4、首帧 WebP 到 dist/home-film。清空 dist 或重新执行整站默认构建后，请在工作室预览构建前再运行准备命令。Cloudflare 以静态文件方式托管这些网页版本。视频和原片不加入 Git，未改写原片或删除 Cloudinary 原有文件。只发布代码的整站构建会引用已托管的网页版本。

tests/cloud.test.mjs 默认使用内存 SQLite 和对象存储替身。提供 UPLOADSOUL_BINDING_CONFIG 时可用 Wrangler 远程绑定复测指定的测试库和桶。身份在 Node 进程内模拟，真实 Supabase 令牌不进入测试。tests/vault.e2e.cjs 通过 Playwright 测试已发布的页面，模拟登录和档案网络响应。tests/google-handoff.e2e.cjs 从正式站发起真实跳转，在选择 Google 账号前停止。tests/google-login.e2e.cjs 以模拟会话验证正式站回调。真实账号验收需在网站工作室完成一次正常登录、加密上传和另一浏览器的恢复。不要将密码、令牌或用户档案写入日志。
