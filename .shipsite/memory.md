# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-28 · 本站支付只做离线验证：直接对接与统一收款端都必须与订单、价格、已付状态一致并保证原子写入、去重与失败重试，未付款不发权益，但绝不接入真实交易或重放。 — owner's words: "仅离线验支付，禁止真实交易或重放。" — examples, not rules: 保持上一版文字重写与导出修订; 原免费路径、价格、凭据边界、订阅和原暂停条件 — why: 操作员要求修复首笔写入失败，同时保持站点原有的免费路径、价格与凭据边界不变。 (from owner)
- 2026-12-26 · This site's writing tool must have its edit area width and heading hierarchy restored, and its mobile navigation unified, as the standing intent for the site. — owner's words: "恢复写作工具编辑区宽度与标题层级，统一移动导航" — examples, not rules: 首页 .mtsp-h1 受到基础重置只有16px且贴住导航; .ss-tool.mtsp-root 大面板左边挤、右边半幅空白; See the plans 不拆成三行 — why: The operator asked for exactly this fix by name at the end of the remark. (from owner)

## Never do
_(none yet)_

## Product decisions
- 2026-12-27 · Maker chose build_backend: backend/pay.mjs fulfills each provider delivery exactly once and grants access correctly. (1) First delivery is never a duplicate: claim each event id by INSERT — why: Layer is backend code. The publish was refused (site_tree_unpublishable) because the commerce check fails on backend/pay.mjs: the built receiver deviates from the plan's payment contract (owner-accounts.md: one fulfillStripeEvent shared by (from run_b6fd11bf-622)

## Open issues
- 2026-12-28 · trial_task settlement cannot be produced: this site has no backend/trial-task.mjs, no shipsite_events table in db/schema.sql, and no server-side entitlement/reservation measurement rows — reporting the gap, not inventing — why: grep of backend/, worker.mjs, lib/ and db/schema.sql found no trial_task or shipsite_events anywhere; the task forbids inferring measurement from lane/page/price/plan (from run_c5411fd8-43d)

## Lessons
- 2026-12-27 · Payment fulfillment rule: claim each webhook/relay event id by INSERT (unique index) and fulfill only when the insert succeeds — never SELECT-then-skip and never mark processed before granting; dedupe claim, order update — why: Build run_b6fd11bf-622 was refused at publish (site_tree_unpublishable): backend/pay.mjs treated the first delivery as a duplicate, and the commerce check demands atomic dedupe+order+access plus offline retry/concurrency/refund tests on both /api/pay/webhook a (from run_b6fd11bf-622)
