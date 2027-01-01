# 项目规则 - DS Chat

## 定位

自带 API Key 的 DeepSeek 对话客户端，纯静态 PWA，托管在 GitHub Pages。
非官方项目，与深度求索无关；不提供任何后端服务，不收任何用户数据。

## 目录结构

```
DS-Chat/
├── AGENTS.md        本文件
├── README.md        对外说明（中文，主版本）
├── README.en.md     对外说明（英文）
├── src/             应用源码（React + rspack）
├── public/          PWA 资源：manifest、sw.js、图标
├── scripts/         图标生成、本地预览服务器
├── docs/            开发文档.md（唯一内部文档：代码地图 / 架构 / 部署 / 验收 / 上游同步 / 已知问题）+ tutorial/
├── preview/         构建产物 + 启动预览.cmd（不纳入 git）
├── .github/         Pages 部署工作流（沿用上游）
├── dist/            构建输出（不纳入 git）
└── LICENSE          上游 MIT 许可，必须保留
```

## 常用命令

- 装依赖：`pnpm install`（与 CI 一致，`pnpm-lock.yaml` 即权威锁文件）
  - **别用 `npm install`**：它会绕开 `pnpm-workspace.yaml` 里的 `overrides`（npm 只读 `package.json` 的 `overrides`），
    并重新生成一个 `package-lock.json`（已在 `.gitignore` 里，不会误提交，但会把本地依赖装回旧版本）
  - 2026-11-21 删掉了工作区里遗留的 `package-lock.json`（从未提交过，是某次 `npm install` 的残留）
  - 卡 `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` 是 DSH 沙箱不能写用户 AppData 下的 pnpm store，属环境问题，不是依赖坏了
- 构建：`npx rspack build -c rspack.config.ts`（Windows 下用 `node_modules\.bin\rspack.cmd`）
  （`npm run build` 里的 `rm -rf` 在 Windows cmd 不可用，别用）
- 类型检查：`npx tsc -p tsconfig.json`
- Lint：`npx oxlint src rspack.config.ts`
- 重出图标：`python scripts/make_icons.py`
- 本地预览：`python scripts/serve_static.py`（先绑端口再开浏览器）
- 更新预览版：构建后把 dist 内容拷进 preview/

改完必须跑通 type + lint + build 三项再提交。

## 上游关系

- 派生自 deepseek-ai/chat-demo（MIT），保留 LICENSE 与版权声明
- `origin` 指向上游，`mine` 指向自己的仓库
- **协议层一个字不改**：`system`、`latest_reminder`、`tools`、历史消息构造是「API 不难吃」的前提，动了就退化
- 解析层（`src/services/api/`）只做健壮性修复，例如拿不到流式响应体时整段解析、响应头只当提示不当错误；不改任何请求字段与协议语义
- 自研改动落在：UI（含侧边栏余额卡）、PWA、品牌、设置页文案与引导、历史导入、i18n

## 上游同步

上游 2026-11-19 发布 v0.1.2（`429af5a`；实际两条提交：`4ee2972` 收紧附件预览与回复里的链接、`429af5a` 版本号）。
2026-11-20 已整支 merge 进 `pwa`（`65f9b7a`），全部冲突只有 3 个文件：`package.json`、`DraftAttachments.tsx`、`drafts.ts`。

上游 2026-11-20 发布 v0.1.3（`8ad7b56`；功能提交 `b53b77f`「上传前把长边超 4096 的图片缩小」）。
2026-11-21 已整支 merge 进 `pwa`（`28eeb08`），冲突 3 个文件：`package.json`、`attachments.ts`、`store.ts`。
其中 `store.ts` 是**语义冲突**而不是文本冲突：上游改的 `saveServerIds` 已被我们重构成
`updateServerIds` + 历史图片补传一轮写入，必须把「传 `null` 清 `serverId`」「写 `imageSizeChecked`」
移植进 `updateServerIds`，并把前置复查接在 `refreshRequest` 之后、并行上传之前。

上游 2026-11-24 发布 v0.1.4（`cdf9617`；7 条提交：`5aaa34b` 导入性能、`ea0d208` 导入进度、
`5477ea6` 附件随会话导入、`6da0786` 老浏览器兼容，另两个是 PR 合并）。
2026-11-25 已整支 merge（`e84ebbd`），冲突 8 个文件：`package.json`、`SettingsDialog.tsx`、`backup.ts`、
`db.ts`、`importArchive.ts`、`toLocal.ts`、`zipReader.ts`、`store.ts`。
这次撞的是**两套导入实现**，取舍：
- 一律收：老浏览器兼容（`utils/abort.ts` 的 `getAbortReason` / `throwIfAborted`、`toSorted` / `toReversed`
  改成拷贝排序）——iOS 15.4 之前与老 Android WebView 没有这些 API，直接报错
- 一律收：引擎改造（512 KiB 读窗口缓存、中央目录缓存、文件头延迟读、会话 32 条 / 图片 16 张批量写入、
  JSON 直接从条目流解码、只回填被引用会话的 MIME）
- 保留：勾选导入（`selected`）、100ms 节流进度、单会话容错、
  单张图片写不进就跳过（批量写失败时退化成逐张写，只丢写不进的那张）
- 进度文案改合成一条：图片随会话交替写入，原来按阶段分别报会让「已处理 N/M 个对话」与
  「已保存 N/M 个附件」来回闪、进度条回退；现在两个计数并排显示、进度条按条数合计单调前进。
  探针 `probe_import_progress.py`（CPU 降速 6×）断言百分比从不回退
- 保留：`zipReader` 的「先判要不要、再读本地头」。上游走的是另一条路（把读头延迟到消费流时），
  我们的跳读判断必须留着，否则手机大包又会卡在「已处理 N/N」
- 不采用：上游的行内进度条；`SettingsDialog.tsx` 保留勾选清单，`Settings.module.css` 的进度样式一并回退
- `db.updateStagingFileTypes` 跟上游改为只碰指定会话，`importArchive` 按 `fileSessions` 算出会话集合传进去

- 查更新：`git -c http.proxy=http://127.0.0.1:7897 fetch origin`
  再看 `git log --oneline $(git merge-base pwa origin/main)..origin/main`
- **整支 merge 是可行的**：绝大多数改动 git 能自动合上，真实冲突只在附件预览链路（上游删 `previewUrl`、加 `useFileView`）、附件补传链路（`saveServerIds` 对 `updateServerIds`）与 `package.json`
- 合并取舍（2026-11-20 定的规矩，下次照此处理）：
  - 一律收：上游的安全收紧（附件按后缀定类型、链接只认 http(s)）、`useFileView`、`FileCard` 的 `link`
  - 一律收：上游的服务端约束兜底（图片长边 4096 自动缩小 + 复用旧 `file_id` 前复查）
  - `package.json`：留我们的 `name`/`description`，`version` 跟上游
  - 草稿缩略图：仍是我们自己的裁剪入口，不接上游的预览链接（64px 的缩略图塞两个热区必然误触）
  - 我们加的 `unsupported`（服务端拒绝过的附件）状态要嫁接回 `MessageFile`
- 上游不收 PR，自研改进不回馈上游
- 版本时间线、每次合并的冲突明细见 `docs/开发文档.md` §6；这里的规则改了就同步改那边的事实记录

## 品牌边界

- 名称 DS Chat，仓库 ds-chat
- 不使用 DeepSeek 的名称、logo、官方图标
- README 与设置页保留「非官方」声明

## Git 纪律

- 一次改动一次提交，message 说明改了什么
- 不提交 node_modules、dist、preview、package-lock.json
- 推送前必须确认；推送用 `git push mine pwa:main`（Pages 从 main 构建，pwa 是开发分支）
- 线上验证以部署后的站点为准，不看 bundle hash（本地 Node 26 / CI Node 24，产物 hash 可能不同）
- 依赖有 `overrides` 时写在 `pnpm-workspace.yaml`（pnpm 12 起不再读 `package.json` 的 `pnpm` 字段）

## 当前状态（2026-12-27）

- 已上线：<https://hongshuxifan321.github.io/ds-chat/>（Pages，GitHub Actions 构建，2026-11-16 首次部署）
- 线上对应当前代码：`8947c04`（合并 Dependabot PR #3：dompurify 3.4.17 → 3.5.1，run `51989887751`，12-27 02:28 部署，线上包 `main.99f85e5b.js`）；之前：`b093f56`（文档：状态行更新，run `51989751944`）、`f8110e7`（编辑已发送的提问改为借到底部输入区，run `47606769924`，12-06 12:09 部署，线上包 `main.4b6f76a6.js`）、`efc70a2`（文档：状态行更新 + 12-02 体检，run `46799303438`）；上一个功能提交 `39bd6a0`（导入进度合成一条，别在对话与附件之间来回闪，run `45553552442`）；上一批 `8cf4d85` 文档 + `e84ebbd` 合入上游 v0.1.4（run `45552038410`）、`aed4b0d` 公告栏补「选择性导入」（run `45011041366`）；再往前 `a1e46a2` 救援弹窗 / `906ce08` 日期带年份 / `052a422` 导入跳读 / `463f4d6` 余量缩水（run `45009512594`）。更早：持久化加固 `3106d66`（run `44991272143`）；思考折叠开关 `87d0f5d` + 公告栏补条目 `ef39b6c`（run `44879688153`）、上游 v0.1.3 + 文档合并 `2e1e1bb`（run `44866888104`）、字号三档 `ad64269`（run `44863141192`）、C+D 修复 `4c343ab` / `059c3cf`（run `44856358533`）、依赖告警清零 `e17c059`、角标围栏修复 `cd14630`（run `44853258776`）。**Dependabot 未关闭告警 0 条**（#25 / #26 随 PR #3 合并关闭，累计 26 条全部 fixed）
- 更早的已上线改动：上传限制 `38f4c8f`、站点图标 `af6d3f1`、CSP `7a57fe5`、教程元数据 `d14bba0`、公告计费 `4e2c6bb`、`46e6e89` 设置页居中、`e0e8390` 首帧缩略图、`65f9b7a` 上游 v0.1.2 合并、Dependabot 首轮 `5473330` `6f0afe4`
- 2026-12-27 核对：合并前 `f8110e7` 线上 `200`、约 0.2–0.7 s，包 `main.4b6f76a6.js`；桌面 1440 / 手机 390 两档 0 JS 异常、0 控制台错误、0 失败请求 / 4xx-5xx、无横向溢出，service worker `activated`（缓存 `byok-shell-v2`）、`manifest.json` 200；`api.deepseek.com` 的 CORS 放行本站 Origin，假 Key 在用户余额与聊天接口均返回 `401`，源码 401 提示「API Key 无效或已被删除」；临时副本全新安装后 type 0 错误、lint 0 警告、构建成功，185 个产物 184 个与线上逐字节一致（仅 `LICENSE` 本地 CRLF / 线上 LF，差 21 字节）。合并 PR #3 后部署 run `51989887751` 成功，线上包 `main.99f85e5b.js`，index / main / sw / manifest / LICENSE 与部署产物一致；Mermaid 异步包 `5317.51c50599.js` 内 DOMPurify `3.5.1`，`SAFE_FOR_TEMPLATES` 仍为默认关闭
- 2026-11-23~11-29 用户反馈三件（404 / 网络异常 / 服务器繁忙）的结论：404 是地址没带 `/ds-chat/` 或大小写不对（GitHub 回「Site not found」，站内错路径回的是另一张「Page not found」）；网络异常是浏览器 `fetch` 到 `api.deepseek.com` 被拒（CORS、CSP、Key 均已实测排除）；服务器繁忙是官方 5xx 过载（`errors.ts` 把 ≥500 都归这一类）。自动重试与错误提示改造**按用户要求不做**，不改代码
- 已完成：PWA（manifest / service worker / 图标 / 离线壳）；正文字号三档（设置「通用」页语言下面的调节条：默认 16px / 加大 1 18px / 加大 2 20px，只作用于消息正文、标题阶梯、表格、代码、用户气泡与侧栏对话标题，界面骨架不动；档位存 `chat-demo:font-scale` 并写到 `body[data-font-scale]`；轨道与填充分层绘制——原生 range 的滑块在内容框内行程，直接画背景会让滑块两端各留 13px，而 `background-clip: content-box` 会把圆角裁成直角）；设置页三步引导（创建 Key → 充值 → 回填）、充值教程与官方历史导出教程；历史导入（坏会话跳过、支持解压后的文件夹、三段式进度）；侧边栏余额卡（余额 + 赠金 + 去充值）；手机回车换行；API 响应解析健壮性；会话置顶；菜单定位修复；思考结束自动收起、且设置里可关掉（「通用设置」里的「思考内容自动折叠」开关，默认开=原来的行为，键 `chat-demo:thinking-collapse`，开启为官方蓝、关闭中性灰；关掉后思考结束仍展开，手动点过标题的那条仍以手动为准）；图片格式（按服务端能解码的格式决定 image/document 块与上传 purpose，被拒绝的附件排除后自动重发）；发送前补传历史图片改为一轮一次写入（原为每张图重写整份会话）；导入拒绝「无可读会话」的归档，避免清空历史；发送前裁剪图片（点缩略图框选，统一重编码为 JPEG、长边 2048）；合入上游 v0.1.2（附件预览按后缀定类型：栅格图/PDF 新标签、SVG 走 `data:`、其它按文件名下载；引用 / 搜索结果 / fetch 链接只认 http(s)；草稿缩略图仍保留我们的裁剪入口）；刚发送的附件当轮就显示缩略图（`useFileView` 读不到原件时 60/160/400 ms 重试三次，仍读不到才退回文件卡片）；公告「关于钱」补计费规则（折算成「一万字约三分钱」的量级、旧对话重发命中缓存按 1/50 计价、工作日白天翻倍，末尾官方价目表外链；`NoticeBlock` 新增 `link` 类型）；教程 PDF / docx 清掉作者真名（等长替换，字节数与版面不变，`notice_check` 加了「PDF 里不许出现作者名」的断言）；页面加 CSP（脚本限同源、外联只放 `api.deepseek.com`，放开 style 内联与 img/connect 的 `data:` `blob:`）；搜索结果站点图标不再请求第三方（CSP 下硬试只会每次报拦截，改为直接兜底链接图标，`SiteLogo` 只渲染本站 `data:` / `blob:` / `/` 开头的图）；公告「数据外发」补上「设置里选的地区」；上传容量限制对齐官方（单文件按 purpose 分档：文档 100MB / 图片 64MB / 文本与表格 32MB；单条消息按官方「最多 20 个文档」校验并给中文提示；413 与 408 不再落到「上传失败」）；依赖告警清零（mermaid 12.3.0、oxfmt 0.79.0、`pnpm-workspace.yaml` 用 overrides 把 katex 统一到 0.18.2，4 条残留告警的来源全部消除）；正文以代码块结尾时引用角标不再插进围栏（原来会让代码块吞掉后续内容、缩进敏感的 mermaid 图直接报错，`cd14630`）；补传历史图片不再逐张发布进度（实测 150 轮 / 30 图点发送 39.0 s → 3.1 s：真因是每张图都触发一次长会话列表重渲染，不是网络也不是 IndexedDB）；合入上游 v0.1.3（上传前把长边超 4096 的图片按比例缩小，复用旧 `file_id` 前先用本地原图复查、超限就清掉重传并记 `imageSizeChecked`；实测 5000×3000 → 4096×2458、2048×1200 原样上传不改字节、旧 id 超限时清掉补传而合规旧 id 不动）；会话深链 `#/s/<id>`（刷新 / 标签页被回收后重开回到原对话）+ 根节点 error boundary（崩溃不再白屏，给「刷新 / 导出备份」两条出路）；持久化加固（流式期间按「≥2 秒且涨 8 千字符、最长 5 秒」节流落盘、同一会话保存串行化、配额满弹模态挡住继续聊、失败写 `localStorage` 黑匣子 `chat-demo:save-log` 并在下次打开提示；实测 12 秒回答最长相邻落盘 5.2 秒，见 `docs/开发文档.md` §8-J）；导入前逐条选择（选完官方导出包先列清单：标题、日期、消息数、体积，默认一条不选、按时间倒序可切按体积，全选 / 全不选 / 反选，顶部显示归档体积与本机已用 / 上限，选中体积超出剩余空间时确认禁用并折算成「还得再取消约 N 条」；未勾的会话与其图片不解压也不导入（跳过判断在读本地头之前，否则 2044 条目只选 3 条时仍要为其余条目各读两次盘——实测 10.9 s → 1.6 s，手机上表现为「已处理 N/N」长时间不动）；体积按 `4KB/条 + 0.7×文本 + 2.2×图片` 估算，系数实测校准，见 `docs/开发文档.md` §8-K；本机存储（设置「数据管理」第一行：已用 / 浏览器给本站的余量、N 条对话 · M 张附件 · 最后写入时间（日期一律带年份，如 `2026-11-22`；导入清单同样如此，跨年也分得清）、浏览器会不会自动清理；余量（quota − usage，实测 Chrome / Edge 恒为 10 GiB：配额 = 已用 + 固定额度，手机上也一样）缩到历史最大余量一半以下显黄条、两成以下显红条并在聊天页顶部提示条，点「知道了」只压住这一轮；已用超过 200 MB 劝一次备份；阈值不跟绝对配额比，因为那个数在 Chrome / Edge 上永远不变。`swtest/probe_storage_row.py` 33 项全 PASS。见 `docs/开发文档.md` §8-L）；存不下时的救援弹窗（配额满立即停流，回答按「已停止」收尾、可点「继续生成」接着写；弹窗只留三个出口：导出全部对话 / 去腾空间（回列表删对话）/ 继续聊（不保存），去掉「重试」；导出走内存里的 `sessionCache`，含还没落盘的回复，成功后正文显示「已导出 <文件名>」，再次失败时清掉；有未保存内容时 `beforeunload` 拦一次。`swtest/probe_quota_rescue.py` 25 项全 PASS，见 `docs/开发文档.md` §8-M）；公告栏补「选择性导入」条目（`src/content/notice.ts` 十条功能列表首条，讲清单勾选、体积、装不下时禁用、以及导入仍是整体替换要先备份；`NOTICE_UPDATED` 改 `2026-11-22`，正文指纹变化让读过旧版的人重新看到小红点；`swtest/notice_check.py` 全 PASS）；编辑已发送的提问改成官方样式（不再在消息流里长第二个输入框：编辑借到底部输入区，顶部一条带底色的「修改输入 + ×」标题栏（× 只退出编辑，附件右上角的 × 才是删附件），其余消息压暗、被编辑的提问抬到遮罩之上；附件可增删——保留的原附件直接读本机 IndexedDB 缩略图、点图先用 `loadFile` 读原件再进已有裁剪弹层、新附件走草稿同一套上传 / 重试 / 裁剪；附件右上角叉号由「hover 才显」改为常显（触屏本来完全看不见）；`editMessage` 增加可选 `files / blobs`；草稿里的未发送内容编辑期间不动，取消恢复、切会话丢弃、Esc 取消；`swtest/probe_edit_message.py` / `probe_edit_state.py` / `probe_edit_crop.py` / `probe_edit_dark.py` 全 PASS，见 `docs/开发文档.md` §8-N）。**上游 v0.1.4 已合入并推送（`e84ebbd` 合入 + `8cf4d85` 文档，run `45552038410`）**
- 已知未修：1 条 —— 公式观感（超宽块公式被右边缘切断、KaTeX 字号 1.21em、矩阵类结构超宽），
  已确认**不是渲染失败**，2026-11-21 记录、按用户要求暂不动代码，详见 `docs/开发文档.md` §8-I。
  注意：新加的字号三档会让公式同步放大（加大 2 下 24.2px），长公式溢出更明显，这是用户知情接受的取舍
- 待办：无（2027-01-01 用户决定不再对齐官方 UI，原待办已删）
