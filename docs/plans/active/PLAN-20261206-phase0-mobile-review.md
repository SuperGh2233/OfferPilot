# REQ/PLAN: 第 0 阶段——多用户可用的手机复习体验

状态：active；2026-12-06。用户确认按商业化分析推荐执行第 0 阶段：先让陌生学生能低门槛、低成本地每天用手机复习八股，再用 30–50 名种子用户验证 7 日留存。

## Problem and business outcome

当前产品是单人训练 Demo：AI 成本没有上限，个人 Key/网关/模型设置对普通学生是门槛，八股复习只能在电脑端逐题进入详情页完成。第 0 阶段的目标是让一个新学生在手机上 3 分钟内完成首组复习，并让运营方能控制服务器 AI 成本。

## Users and workflow

求职中的学生在通勤、排队、睡前打开 OfferPilot（浏览器或“添加到主屏幕”的 PWA），进入“复习”，按卡片完成今天的八股任务：新题看要点后自评，复习题先回忆作答，再看命中/遗漏要点与下次复习时间，然后直接进入下一张。电脑端保留完整训练、算法和模拟面试。

## Scope

1. **服务端 AI 每日额度**：仅对使用服务器默认 Key 的请求计数（个人 Key 用户自付费用，不计数）。默认每人每日 30 次，可用 `AI_DAILY_REQUEST_LIMIT` 调整；`0` 表示关闭服务器 AI。超额时，算法分析/八股复核/理解教练返回 429 和明确提示；模拟面试追问与总结沿用确定性 fallback。云端通过新增迁移 `consume_ai_quota` RPC 原子计数（按用户 + 训练日）；本地 Demo 使用进程内计数。迁移尚未应用的环境中 RPC 不存在时放行并记录告警，其他计数错误一律拒绝（不让故障放大成本）。
2. **手机复习页 `/review`**：手机优先的卡片流，队列来自现有每日八股任务（今天优先，其后历史欠账，再到期复习），复用现有 Learn/Recall 记录链路（云端 Attempt/Mastery 与浏览器 Demo），Recall 可选 AI 语义复核且失败不阻塞计分。卡片内容通过 `GET /api/knowledge/cards` 按 ID 批量读取，避免把全量题库打进客户端包。
3. **PWA 安装**：Web App Manifest、主题色、应用图标与 Apple 触控图标；导航增加“复习”入口。离线缓存与推送提醒不在本阶段。
4. **降低设置门槛**：个人 AI Key、网关与模型选项移入设置页“高级：使用自己的 AI Key”折叠区，默认收起；功能与存储不变。

## Non-goals

不做原生 App/小程序、离线 Service Worker、推送、支付、社区、多岗位题库扩展；不修改评分算法、间隔规则或已存在的 Attempt；不应用迁移、不部署。

## Acceptance

- 额度：默认 Key 第 31 次请求返回 429（追问/总结返回 fallback）；个人 Key 不计数；`AI_DAILY_REQUEST_LIMIT=0` 时服务器 AI 直接不可用；迁移缺失时放行；回归测试覆盖。
- `/review`：375px 宽度可单手完成 Learn 与 Recall，提交后状态与详情页一致；无任务时显示今日完成与下次到期信息；Demo 与本地 SQLite 模式可用；卡片 API 限制单次 ≤50 个合法 ID。
- PWA：`/manifest.webmanifest` 与图标可访问，构建通过。
- 设置：个人 Key 区默认折叠，原有 Key/网关/模型/连接测试行为不变。
- 四项质量门、`seed:check`、`git diff --check` 通过；本地 SQLite 端到端流程通过。

## Deployment notes

迁移 `202612060001_ai_daily_quota.sql` 需先在测试库应用并验证 RLS/并发计数，再部署依赖代码；上线前设置 `AI_DAILY_REQUEST_LIMIT`。核心 120 题的 100% 人工审核属于内容工作，需另行排期，当前审核覆盖以 `npm run knowledge:audit` 为准。

## Progress

- [x] 服务端 AI 每日额度：迁移 + `lib/ai/quota.ts` + 五个 AI 路由与连接测试接入；6 项回归覆盖限额解析、本地计数、RPC 放行/拒绝、429、个人 Key 不计数、面试 fallback。
- [x] 卡片 API 与 `/review`：队列逻辑 `lib/knowledge/review-queue.ts`、`GET /api/knowledge/cards`（≤50、UUID 校验、可缓存）、手机优先卡片流（新题看答案后自评自动前进；回忆题可选 AI 复核，结果页展示命中/遗漏/下次复习）；5 项回归。
- [x] PWA：`app/manifest.ts`（start_url=/review）、构建期生成的 192/512/Apple PNG 图标、viewport-fit=cover 与主题色、导航“复习”入口；修复鉴权代理会把 manifest/图标重定向到登录页的问题；2 项回归。
- [x] 设置页：个人 Key 收入“高级：使用自己的 AI Key”折叠区（已保存 Key 时默认展开），显示每日免费次数；`/api/ai/settings` 增加 dailyLimit。
- [x] 验证：Node 26.10 下 lint、typecheck、54 个测试文件/452 项测试、`npm run build`（250 页）、`git diff --check` 通过；本地 SQLite `next dev` 新增 15 项与原 33 项端到端检查全部通过。
- 内容审核：`npm run knowledge:audit` 显示 904/904 题均有人工审核补丁，核心 120 题全部覆盖；这是补丁覆盖率，不等于专家二次复核。
- [ ] 待用户验证：真机（iPhone Safari/安卓 Chrome）375px 布局、添加到主屏幕、键盘听写输入、底部操作栏与安全区；Demo 与云端账号的学习/回忆闭环。
- [ ] 待部署：测试库应用 `202612060001_ai_daily_quota.sql` 并验证 RLS（用户不能写 ai_daily_usage）与并发计数，设置 `AI_DAILY_REQUEST_LIMIT` 后再部署代码。
- 下一步（仍属第 0 阶段）：埋点（激活、7 日留存、每周有效回忆次数）与种子用户招募；离线缓存与提醒放到验证留存之后。
