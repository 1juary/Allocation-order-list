# Allocation Workbench V2 UI & Interaction Design Spec

- **Date**: 2026-12-13
- **Status**: Approved
- **Architecture**: Zero-build ES Modules + Industrial Warm-Paper CSS Design System (`My-workspace` × `Kami`) + Google Apps Script / Google Sheets Backend

---

## 1. Purpose & Design Goals

Replace the v0 generic SaaS prototype with an executive-grade, industrial-editorial workbench unified with `Personal PM Workbench`. Designed for a PM simultaneously managing warehouse stock, R&D sample dispatches, supplier POs, assembly batches, and customer relationship / invoice tracking.

### Strict Privacy & Sanitization Rule
- **Zero internal codenames or real customer/supplier names in repository source, docs, or mock data.**
- Local Demo Mode (`src/mock.js`) uses strictly abstract, minimal entities (`Project-Alpha`, `Project-Beta`, `Common`, `物料 A/B/C/D/E/F`, `客户 X`, `供应商 Y`, `伙伴 Z`).
- Top Project Scope Pills derive dynamically from whatever `Project_Code` / `Project_ID` values exist in the currently loaded dataset (abstract in Demo Mode; real projects automatically when connected to GAS).

---

## 2. Visual Design System (`My-workspace` × `Kami`)

- **Canvas & Surfaces**:
  - `--bg-canvas: #EAE7E1` with 20px subtle radial drafting dot grid (`rgba(24, 23, 20, 0.035)`)
  - `--bg-paper: #F7F5F1` (cards, panels, sticky translucent toolbar `rgba(247, 245, 241, 0.94)` with `backdrop-filter: blur(8px)`)
  - `--bg-elevated: #FDFCF9` (inputs, active rows, hover states)
  - `--bg-carbon: #181714` & `--bg-carbon-elevated: #24221E` (fixed left 244px navigation rail)
- **Ink & Borders**:
  - `--ink-primary: #272622`, `--ink-secondary: #66635D`, `--ink-inverse: #F7F5F1`
  - `--border-hairline: rgba(24, 23, 20, 0.11)`, `--border-strong: rgba(24, 23, 20, 0.24)`
- **Semantic Signals**:
  - Primary Action & Brand Accent: `--signal-yellow: #F2CF4D` (`--signal-yellow-border: #C9A626`, dark ink text)
  - Outbound / Formal Order: `--cobalt: #345DA8` (`--cobalt-soft: rgba(52, 93, 168, 0.09)`)
  - Inbound / Done / Connected: `--sage: #39694F` (`--sage-soft: rgba(57, 105, 79, 0.10)`)
  - Partial / Transfer / Demo Mode: `--amber: #885410` (`--amber-soft: rgba(194, 120, 26, 0.11)`)
  - Alert / Low Stock / Deficit: `--terracotta: #A34036` (`--terracotta-soft: rgba(163, 64, 54, 0.10)`)
- **Typography & Geometry**:
  - `Inter` + `Noto Sans SC` body (`13px/1.5`), `JetBrains Mono` (`tabular-nums`) for all IDs, quantities, tracking numbers, dates, and `10px` uppercase `.micro-label` tags (`letter-spacing: 0.09em`).
  - Architectural radii (`4px` controls/badges, `6px` panels), crisp 1px hairlines instead of heavy drop shadows.

---

## 3. Shell & Global Interactions

1. **Left Carbon Sidebar (`244px`)**:
   - Brand lockup (`AL` yellow badge + `Allocation Workbench / 物料与客户关系工作台`).
   - Grouped navigation: `EXECUTIVE & OPS` (`总览驾驶舱`, `需求与订单中心` with open count badge, `客户与伙伴 CRM`) and `TRACE & MASTER` (`全链路追溯流水`, `料号与 BOM 主数据`).
   - Quick operational triggers: `＋ 收料入库`, `↗ 发货出库`, `⚙ 组装加工`, plus `⌘K / Ctrl+K 快捷命令`.
2. **Sticky Top Toolbar**:
   - Route title + micro-label breadcrumb.
   - **Dynamic Project Scope Pills**: `全部` + unique project codes extracted from `Item_Master.Project_Code` and `Order_Master.Project_ID`. Clicking filters KPIs, Pulse Deck, Stock, Orders, and Ledger globally.
   - **Connection & Sync Popover**: Displays `本地演示模式` or `已连接 GAS`, last sync timestamp, offline write queue count, manual retry, and settings trigger.
3. **Dual Right Slide-over Drawers**:
   - **Inspector Drawer (Read / Trace)**: Opens when clicking any item card, order row, partner card, pulse node, or ledger entry. Shows complete forward/backward provenance (e.g., `Assembly_Batch_ID` tree: consumed child parts ↔ produced parent units; `Shipment_ID` packing slip; `Order_ID` batch fulfillment history) + contextual one-click action buttons.
   - **Action Drawer (Write)**: Tabbed operational drawer (`收料入库`, `发货出库` with zero-source auto-compensation toggle, `一键组装` with live BOM loading/editing, `调拨/盘点`).
4. **Global `Ctrl+K` Command Palette**:
   - Instant keyboard search across actions, routes, items (including aliases), orders, partners/contacts, tracking numbers, and assembly batches.

---

## 4. Five View Specifications & Form Guardrails

1. **Dashboard (`#dashboard`)**:
   - 5 industrial metric tiles: 重点物料数, 安全库存预警 (terracotta alert frame when > 0), 待发需求/订单, 在途采购待收, 待回款总额 & 订单完结率进度条.
   - **Allocation Pulse Deck (Interactive SVG)**: Multi-lane project timeline plotting recent Inbound (`101/102/103` sage circles), Assembly (`301/302` signal-yellow diamonds), Outbound (`201` cobalt circles), and Transfer (`202` amber squares). Filterable by movement category; clicking any node opens the Inspector Drawer.
   - **Key Stock Matrix**: Card / Table view toggle + Location pills (`全部 / 主仓库 / 实验室 / 个人保管`) + search input; each card displays per-lot breakdown chips and safety-stock watermarks.
2. **Orders & Requests (`#orders`)**:
   - 6 category filter pills: `全部`, `RD_SAMPLE` (研发寄送), `SO_FORMAL` (正式订单), `PO_SUPPLIER` (供应商采购), `PO_ADHOC` (自由零采), `INTERNAL` (内部领用).
   - **Dynamic New-Order Modal**: Changing `Order_Category` dynamically toggles field visibility and required attributes (`SO_FORMAL` requires external PO & shows invoice/payment block; `RD_SAMPLE` hides commercial fields & requires contact + background; `PO_SUPPLIER` requires supplier & PO number; `PO_ADHOC` & `INTERNAL` streamline to essentials). Includes `Spec_Variant` hardware-interchangeability guardrail tip and quick-tag chips.
3. **Partners & Contacts CRM (`#partners`)**:
   - Filterable by `Customer / Supplier / Both / Internal_Loc`; displays contact directory with one-click address copy, active order count, shipment count, and click-to-inspect full partner history.
4. **Ledger & Trace (`#ledger`)**:
   - Movement-type filter pills + full-text instant search + summary strip (total inbound / outbound / net delta in current filter); clicking any row opens Inspector Drawer for batch/shipment provenance.
5. **Master Data (`#master`)**:
   - Grouped by `Project_Code` (`FG -> SEMI -> RAW -> DEV_KIT`), inline BOM badge showing component count, and duplicate `Item_Name` guardrail check on creation.

---

## 5. Modular File Boundaries

- `index.html`: Semantic shell, dialogs (`inspector-drawer`, `action-drawer`, `modal-dialog`, `command-dialog`, `settings-dialog`), sync popover.
- `styles/base.css`: Design tokens, reset, typography, badges, buttons, inputs.
- `styles/layout.css`: Sidebar, sticky toolbar, scope pills, drawers, modals, command palette, responsive rules.
- `styles/views.css`: Metric tiles, SVG Pulse Deck, stock matrix cards, compact data tables, CRM cards, provenance trees.
- `src/model.js`: Pure domain calculations (project scope normalization, stock aggregation by item/lot/location, KPIs, provenance graph lookup, duplicate name check).
- `src/mock.js`: Strictly abstract 6-item sanitized demo dataset covering FG, SEMI, RAW, BOM, multi-batch PO, R&D sample, formal order, assembly batch, and internal move.
- `src/api.js`: GAS HTTP client + config persistence.
- `src/store.js`: Central state, project-scope filtering, offline mutation queue with localStorage persistence, demo/live write execution.
- `src/views/pulseDeck.js`: Interactive SVG Allocation Pulse Deck component.
- `src/views/dashboardView.js`, `ordersView.js`, `partnersView.js`, `ledgerView.js`, `masterView.js`: Focused view renderers.
- `src/components/inspectorDrawer.js`, `actionDrawer.js`, `orderModal.js`, `commandPalette.js`: Focused interactive overlays.
- `src/app.js`: Router, toolbar/sidebar wiring, event delegation, keyboard shortcuts (`Ctrl+K` / `Meta+K`).
- `tests/model.test.mjs`: Automated Node `node:test` verification suite for stock aggregation, scope filtering, provenance lookup, duplicate guardrails, and zero-codename leak check.
