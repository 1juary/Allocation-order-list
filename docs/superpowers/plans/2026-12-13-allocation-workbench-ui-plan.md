# Allocation Workbench V2 UI Implementation Plan

> **实施状态（2026-12-26 核对）**：这份 2026-12-13 计划已全部落地，并在后续迭代中扩展为 GAS 2.9、七类单据、产线/委外/图片资料与 Material 3 界面。下面勾选表示历史任务已交付；技术栈与界面细节以当前代码和[项目进度与上线状态](../../PROJECT_STATUS.md)为准。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Allocation Workbench's frontend into an industrial-editorial warm-paper suite matching `My-workspace` × `Kami`, with dynamic project scope pills, SVG Allocation Pulse Deck, Inspector provenance drawer, 5-category dynamic order form, `Ctrl+K` command palette, offline sync queue, and strictly sanitized repo/demo data.

**Architecture:** Zero-build vanilla ES Modules (`src/model.js`, `src/store.js`, `src/views/*`, `src/components/*`) paired with a 3-layer CSS token system (`styles/base.css`, `styles/layout.css`, `styles/views.css`) and GAS backend (`gas/Code.gs`). All business aggregations and privacy checks are verified via Node's built-in `node --test`.

**Tech Stack:** HTML5 (`<dialog>`, `popover`), CSS3 custom properties, ES2022 Modules, SVG, Google Apps Script, `node:test`.

## Global Constraints

- Zero internal project codenames or real customer/supplier names/phones/addresses anywhere in tracked repository files (`src/`, `docs/`, `README.md`, `index.html`, `gas/`).
- Design tokens must match the `My-workspace` warm-paper & carbon palette (`#EAE7E1` canvas, `#F7F5F1` paper, `#181714` carbon sidebar, `#F2CF4D` signal yellow, `4px`/`6px` radii, `JetBrains Mono` tabular numerals).
- Support all 5 `Order_Category` values (`SO_FORMAL`, `RD_SAMPLE`, `PO_SUPPLIER`, `PO_ADHOC`, `INTERNAL`) across backend, docs, forms, and filters.

---

### Task 1: Sanitize Docs & Upgrade GAS Backend Guardrails

**Files:**
- Modify: `docs/DATABASE_DESIGN.md`
- Modify: `README.md`
- Modify: `gas/Code.gs`

- [x] Replace all concrete internal project/customer examples in `docs/DATABASE_DESIGN.md` and `README.md` with abstract examples (`Project-Alpha`, `Project-Beta`, `客户 X`, `供应商 Y`, `伙伴 Z`).
- [x] Add `Active` duplicate `Item_Name` check in `gas/Code.gs` (`saveItem_`) and ensure `PO_ADHOC` is documented in `Order_Master` comments.

### Task 2: Domain Model, Sanitized Mock Data, Store & Unit Tests (TDD)

**Files:**
- Create: `tests/model.test.mjs`
- Modify: `src/mock.js`
- Modify: `src/model.js`
- Modify: `src/api.js`
- Create: `src/store.js`

- [x] Write `tests/model.test.mjs` verifying stock aggregation, project-scope extraction & filtering, provenance lookup (assembly batch + shipment packing slip + order fulfillment), `Item_Name` duplicate detection, and repository-wide zero-leak assertion.
- [x] Implement sanitized 6-item `src/mock.js`, pure functions in `src/model.js`, and reactive store + offline sync queue in `src/store.js`.
- [x] Run `node --test tests/model.test.mjs` and confirm 100% pass.

### Task 3: Industrial Warm-Paper CSS Design System & HTML Shell

**Files:**
- Modify: `index.html`
- Modify: `styles/base.css`
- Create: `styles/layout.css`
- Create: `styles/views.css`
- Delete/Retire: `styles/workbench.css` (replaced by `layout.css` + `views.css`)

- [x] Update `index.html` with carbon sidebar, sticky translucent toolbar with `#scope-pills` & sync `popover`, `#inspector-drawer`, `#action-drawer`, `#modal-dialog`, `#command-dialog`, and `#settings-dialog`.
- [x] Implement `styles/base.css`, `styles/layout.css`, and `styles/views.css` with exact `My-workspace` × `Kami` tokens. Later restyled to Material 3; `styles/workbench.css` remains a supplementary compatibility layer.

### Task 4: Five Views & Interactive SVG Allocation Pulse Deck

**Files:**
- Create: `src/views/pulseDeck.js`
- Create: `src/views/dashboardView.js`
- Create: `src/views/ordersView.js`
- Create: `src/views/partnersView.js`
- Create: `src/views/ledgerView.js`
- Create: `src/views/masterView.js`

- [x] Build `pulseDeck.js` interactive SVG timeline grouped by project lane with movement filter toggles and node click handlers. The dashboard later removed the pulse panel by product feedback; the module remains in the tree.
- [x] Build all 5 views supporting global project scope filtering and click-to-inspect triggers.

### Task 5: Drawers, Dynamic 5-Category Order Modal, Command Palette & App Wiring

**Files:**
- Create: `src/components/inspectorDrawer.js`
- Create: `src/components/actionDrawer.js`
- Create: `src/components/orderModal.js`
- Create: `src/components/commandPalette.js`
- Modify: `src/app.js`
- Delete/Retire: `src/drawer.js`, `src/views.js`

- [x] Implement `inspectorDrawer.js` (provenance for Item, Order, Partner, Shipment, Assembly Batch).
- [x] Implement `actionDrawer.js`, `orderModal.js` (dynamic show/hide + required validation per `Order_Category` + `Spec_Variant` quick chips & red-line guardrail), `commandPalette.js` (`Ctrl+K`), and `app.js`.
- [x] Run `node --check` on all modules, run `node --test`, probe HTTP server response, and sync clean commits to GitHub.
