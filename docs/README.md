# 文档导航

`docs/` 按使用目的归档。仓库根目录的 [README](../README.md) 提供项目总览与快速入口；本页用于查找完整文档。

| 分类 | 用途 | 文档 |
| --- | --- | --- |
| `project/` | 当前实现状态、已确认问题、评估结论与待办 | [来料字段改造交接](project/INBOUND_FIELDS_HANDOFF.md) · [项目进度与上线状态](project/PROJECT_STATUS.md) · [料号版本、规格与批次管理台账](project/LOT_SPEC_AUDIT.md) · [单据方向与默认发货人评估](project/ORDER_DEFAULT_SENDER_AUDIT.md) |
| `guides/` | 日常使用、快速上手、交接与图片资料 | [快速上手](guides/QUICK_START.md) · [日常业务操作手册](guides/DAILY_OPERATIONS.md) · [维护与交接](guides/HANDOVER.md) · [图片资料与交接](guides/PHOTOS.md) |
| `reference/` | 业务规则、数据库原则与当前表结构 | [客户 PO / TMP 履约](reference/CUSTOMER_PO.md) · [建表核对清单](reference/SHEET_SCHEMA.md) · [数据库设计与字段字典](reference/DATABASE_DESIGN.md) |
| `ui/` | 界面规范、控件约定与在线预览源码 | [侧边抽屉统一设计规范](ui/DRAWER_DESIGN_SYSTEM.md) · [工作台控件规范](ui/ui-guidelines.md) · [控件预览页](ui/ui.html) |
| `maintenance/` | Apps Script 编辑器手工执行的一次性数据维护 | [订单清理 V1](maintenance/ORDER_REMOVAL_V1.md) · [履约归集 V1](maintenance/FULFILLMENT_RECONCILIATION_V1.md) |
| `data/` | 本地数据库副本，供只读核对和迁移预检；不属于公开说明文档，默认不提交 | `20261231_Allocation-order-list-物料追踪_V1.2.xlsx`、`Allocation-order-list-物料追踪_reference_v1.1.xlsx`、`Allocation-order-list-物料追踪_reference.xlsx` |

补充说明：

- `guides/assets/` 保存日常操作手册引用的演示截图。
- `reference/DATABASE_DESIGN.md` 明确以历史 Schema V2.9 为字段字典基线，当前 GAS 5.1 的建表核对以 [SHEET_SCHEMA.md](reference/SHEET_SCHEMA.md) 与 [CUSTOMER_PO.md](reference/CUSTOMER_PO.md) 为准。
- 操作手册与状态页中的版本、测试数量或界面描述如与当前代码不一致，以源码、线上核对结果及项目状态页的后续更新为准。
