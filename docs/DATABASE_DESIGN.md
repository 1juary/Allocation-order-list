# Allocation Workbench — 数据库表结构设计原则与字段字典（V1.1）

本文档说明 Allocation Workbench 底层 Google Sheets 数据库的设计原则、全部 **11 张底层数据表 + 2 张只读自动视图** 的字段规范，以及每张表的 **1–2 条脱敏默认样例数据**（可直接用于手工建表或核对初始化结果）。

---

## 一、数据库核心设计原则

1. **单据与流水解耦（轻量化 SAP MM/SD/PP 模型）**
   - **单据层（`Order_Master` + `Order_Line`）** 负责记录“为什么要发/收、发给谁、合同号与回款进度”；
   - **台账层（`Shipment_Header` + `Inventory_Ledger`）** 负责记录“实际发/收了多少、快递单号、库位与保管人变化”。
   - 同一笔订单支持分批发货（`Order_Line` 保持 1 行，每次收/发在 `Shipment_Header` + `Inventory_Ledger` 追加新行并通过 `Ref_Order_Line_ID` 关联），同一票包裹支持混装多款物料（多条 `Inventory_Ledger` 共享同一个 `Shipment_ID`）。

2. **流水只追加、不覆盖（Immutable Ledger）**
   - `Inventory_Ledger` 是全系统唯一库存真相源。任何库存变动都以带移动类型（`Movement_Type`）的新行追加，**严禁直接修改历史数量**；若录错则新增相反方向的冲正行或 `401_ADJUST` 盘点修正行。
   - 实时库存由流水按 `Item_ID + Lot_Spec_Tag + Location_Holder` 实时聚合得出。

3. **标准料号与研发微变体分离（「硬件可互换性」红线）**
   - `Item_Master` 中：`Item_ID` 必须全局唯一；`Item_Name` 在启用态（`Active`）下必须唯一；`Part_Number` 允许为空（无正式料号的临时散料/3D 打样件）或共享统一采购主料号（将另一项目别名记入 `Alias_Names`）。
   - **允许仅填 `Spec_Variant` / `Lot_Spec_Tag`（不建新料号）**：同一颗物理硬件，仅存在固件/寄存器地址配置（如 `Addr-A` / `Addr-B`）、工艺状态（如 `已校准` / `未校准`）或小批贴片微调。
   - **必须新建 `Item_Master`（并更新 `BOM_Recipe`）**：PCB 改版导致引脚/结构不兼容（如 V01 → V02）、更换核心光学/芯片型号，或向供应商下单的采购料号不同、需独立核算安全库存。

4. **统一审计与并发乐观锁**
   - 核心主表统一保留 `Created_At`、`Created_By`、`Updated_At`、`Updated_By`（默认 `WebWorkbench`）、`Record_Version`（防多人同时编辑覆盖）与 `Is_Archived`（软删除标记，`TRUE` 表示归档不展示）。

5. **跨表主键规范**
   - 所有主键采用可读前缀 + 序号/时间戳：`ITM-`（物料）、`PTN-` / `PRT-`（伙伴）、`CNT-`（联系人）、`BOM-`（配方）、`ORD-`（单据）、`ORL-` / `OL-`（单据行）、`SHP-`（物流单）、`LDG-` / `LED-`（流水）、`ASSY-`（组装批次）。

---

## 二、主数据层（Master Data — 4 张表）

### 1. `Item_Master`（物料主数据表）
**定位**：统一管理成品、半成品/模组、原材料/散料与开发板；解决别名混用与重点库存看板筛选。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Item_ID` | String (`ITM-xxx`) | 是 | 系统主键，创建后不可修改 |
| `Part_Number` | String | 否 | 公司规范料号（如 `PN-MOD-101`）；临时散料或组装成品暂无正式号可留空 |
| `Item_Name` | String | 是 | 标准名称，启用态下保持唯一，建议按「系列 + 形态 + 世代」命名 |
| `Alias_Names` | String | 否 | 斜杠或逗号分隔的日常俗称/跨项目共用号，用于前端模糊搜索 |
| `Item_Type` | Enum | 是 | `FG`（成品）/ `SEMI`（半成品/模组）/ `RAW`（原材料/散料）/ `DEV_KIT`（开发板/治具） |
| `Unit` | String | 是 | 计量单位：`pcs` / `套` / `根` / `台` |
| `Project_Code` | String | 否 | 所属项目代号（如 `Project-Alpha`、`Project-Beta`），通用料填 `Common` |
| `Is_Key_Focus` | Boolean | 是 | `TRUE` 表示进入总览页“重点物料实时库存看板”并参与安全库存预警 |
| `Safety_Stock` | Number | 否 | 安全库存阈值，总余量 ≤ 该值时触发红色预警 |
| `Status` | Enum | 是 | `Active`（启用）/ `Deprecated`（停用） |
| `Notes` | String | 否 | 选型说明、常见微变体提示 |
| 审计字段 | — | 系统 | `Created_At`, `Created_By`, `Updated_At`, `Updated_By`, `Record_Version`, `Is_Archived` |

**默认样例数据（已脱敏）**：
| Item_ID | Part_Number | Item_Name | Alias_Names | Item_Type | Unit | Project_Code | Is_Key_Focus | Safety_Stock | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `ITM-001` | — | Alpha 智能终端整机（组装成品） | Alpha整机 / 终端成品 | `FG` | 套 | `Project-Alpha` | `TRUE` | `5` | `Active` | 由核心模组 + 接口板 + 外壳组装 |
| `ITM-002` | `PN-SEN-101` | 核心传感模组 A1 | 传感板 / PN-SEN-102 | `SEMI` | pcs | `Project-Alpha` | `TRUE` | `10` | `Active` | 区分 Addr-A / Addr-B 配置批次 |

---

### 2. `Partner_Master`（客户与供应商主数据表）
**定位**：统一管理客户、供应商与双向伙伴；`Partner_Type` 仅表示商业定性，不限制实际物理收发方向。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Partner_ID` | String (`PRT-xxx`) | 是 | 系统主键 |
| `Partner_Name` | String | 是 | 公司/机构名称 |
| `Partner_Type` | Enum | 是 | `Customer`（客户）/ `Supplier`（供应商）/ `Both`（双向）/ `Internal_Loc`（内部库位） |
| `Category` | String | 否 | 业务分类：整机客户 / 核心代工厂 / 研发方案商 / 电商零采 / 内部库位 |
| `Our_Account_DRI` | String | 否 | 我司商务或项目对接人 |
| `Notes` | String | 否 | 合作背景与双向寄送说明 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据（已脱敏）**：
| Partner_ID | Partner_Name | Partner_Type | Category | Our_Account_DRI | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PRT-001` | 客户 X（智能装备） | `Customer` | 整机客户 | 张经理 | 核心正式订单客户，偶有样机退回调测 |
| `PRT-002` | 供应商 Y（精密制造） | `Both` | 模组代工厂 | 李工 | 供货核心板卡，同时接收我司客供芯片与联调样件 |

---

### 3. `Contact_Master`（联系人与常用地址簿）
**定位**：沉淀高频收件人信息，发货时一键带出地址快照。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Contact_ID` | String (`CNT-xxx`) | 是 | 系统主键 |
| `Partner_ID` | String | 是 | 外键，关联 `Partner_Master.Partner_ID` |
| `Contact_Name` | String | 是 | 收件人/对接人姓名 |
| `Role_Title` | String | 否 | 部门与岗位（如 `研发部-硬件组`） |
| `Phone` | String | 否 | 联系电话（纯文本格式防科学计数法） |
| `Shipping_Address` | String | 是 | 完整收件地址 |
| `Is_Default` | Boolean | 否 | 是否为该公司默认收件人 |
| `Notes` | String | 否 | 签收要求或偏好 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据（已脱敏）**：
| Contact_ID | Partner_ID | Contact_Name | Role_Title | Phone | Shipping_Address | Is_Default | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| `CNT-001` | `PRT-001` | 王工 | 客户 X-研发 | `13800000001` | 示例市高新区科技园 A 座 301 室 | `TRUE` | 整机样机默认收件人 |
| `CNT-002` | `PRT-002` | 赵主管 | 供应商 Y-厂务 | `13800000002` | 示例市制造产业园 B 区 2 号厂房 | `TRUE` | 客供料收发室 |

---

### 4. `BOM_Recipe`（轻量组装配方表）
**定位**：维护成品与散料的默认组装关系；前端一键组装时自动拉出并允许研发阶段临时增减。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Recipe_ID` | String (`BOM-xxx`) | 是 | 系统主键 |
| `Parent_Item_ID` | String | 是 | 成品/模组 ID（关联 `Item_Master`） |
| `Child_Item_ID` | String | 是 | 消耗散料 ID（关联 `Item_Master`） |
| `Qty_Per_Unit` | Number | 是 | 组装 1 套成品所需的该散料数量 |
| `Is_Optional` | Boolean | 否 | 是否可选配料 |
| `Notes` | String | 否 | 推荐版本提示（如 `默认选 Addr-A 配置`） |

**默认样例数据（已脱敏）**：
| Recipe_ID | Parent_Item_ID | Child_Item_ID | Qty_Per_Unit | Is_Optional | Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `BOM-001` | `ITM-001` | `ITM-002` | `1` | `FALSE` | 消耗 1 颗核心传感模组 A1 |
| `BOM-002` | `ITM-001` | `ITM-003` | `1` | `FALSE` | 消耗 1 片接口转接板 V2 |

---

## 三、单据与需求层（Orders & Requests — 2 张表）

### 5. `Order_Master`（统一单据头表）
**定位**：统一承载 5 类业务单据，兼顾仓库收发执行与商务开票回款追踪。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Order_ID` | String (`ORD-xxx`) | 是 | 系统主键 |
| `Order_Category` | Enum | 是 | `SO_FORMAL`（正式客户订单）/ `RD_SAMPLE`（研发寄送需求）/ `PO_SUPPLIER`（正式供应商采购单）/ `PO_ADHOC`（零星/电商自由采购）/ `INTERNAL`（内部领用） |
| `Project_ID` | String | 否 | 关联项目（如 `Project-Alpha`、`Project-Beta`） |
| `Partner_ID` | String | 否 | 关联客户/供应商/内部库位 |
| `Contact_ID` | String | 否 | 默认收件联系人 |
| `Our_DRI` | String | 否 | 我司负责人 |
| `Stage` | Enum | 否 | 项目阶段：`R&D` / `EVT` / `DVT` / `PVT` / `MP` |
| `External_Order_No` | String | 否 | 客户 PO 号、合同号或供应商采购单号 |
| `Attachment_URL` | String | 否 | 合同/需求单附件链接 |
| `Purpose_Background` | String | 否 | 研发背景、分配用途或紧急度说明 |
| `Status` | Enum | 是 | `Open`（待执行）/ `Partial`（部分完成）/ `Done`（已完结）/ `Cancelled`（已取消） |
| `Invoice_Status` | String | 否 | `Not_Required` / `Pending` / `Invoiced` / `Paid` |
| `Invoice_No` | String | 否 | 发票号码 |
| `Expected_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 预计回款/付款日期 |
| `Actual_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 实际回款/付款日期（为空且有金额时计入待回款 KPI） |
| `Payment_Amount` | Number | 否 | 单据金额（人民币元） |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**`Order_Category` 业务边界与前端条件必填规则（按「方向 + 性质」划分）**：

| 业务场景（已脱敏） | `Order_Category` | 方向 | 适用说明 | 前端表单条件必填与显隐规则 |
| :--- | :--- | :---: | :--- | :--- |
| **客户下正式商业订单**（如项目 Alpha / Beta 正式采购） | `SO_FORMAL` | 发出 | 需严肃追踪合同号、交付进度、开票与回款 | **必填**：项目、客户、联系人、DRI、外部订单号；**展开**开票与回款区块 |
| **研发非正式寄送需求**（寄给客户联调或寄给供应商测试） | `RD_SAMPLE` | 发出 | 只要是往外寄且不开票，无论对方是客户还是供应商均用此项 | **必填**：收件方、联系人、研发背景；**隐藏**合同号、开票与回款区块 |
| **向供应商下正式采购单**（如核心模组/板卡/芯片采购） | `PO_SUPPLIER` | 收入 | 需追踪供应商 PO 号、分批到货进度与收票对账 | **必填**：供应商、DRI、采购单号；**隐藏**收件地址，保留金额与收票状态 |
| **零星 / 电商自由采购**（如电商买外壳/线材、3D 打样件） | `PO_ADHOC` | 收入 | 与正式 PO 隔离；若需提前登记采购需求用 `PO_ADHOC`，若随买随到也可不建单，到货直接走 `102_FREE_IN` 入库 | **必填**：采购渠道/供应商、用途说明；**隐藏**合同号与开票回款区块 |
| **内部实验室 / 同事领用** | `INTERNAL` | 内部 | 内部库位与保管人流转，不涉及外部快递与商务 | **必填**：领用人/位置、用途说明；**隐藏**外部收件与商务字段 |

**默认样例数据（已脱敏）**：
| Order_ID | Order_Category | Project_ID | Partner_ID | Contact_ID | Our_DRI | Stage | External_Order_No | Purpose_Background | Status | Invoice_Status | Payment_Amount |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `ORD-202612-001` | `SO_FORMAL` | `Project-Alpha` | `PRT-001` | `CNT-001` | 张经理 | `DVT` | `SO-ALPHA-001` | 客户 X 正式采购 10 套 Alpha 终端整机 | `Done` | `Pending` | `35000` |
| `ORD-202612-002` | `RD_SAMPLE` | `Project-Beta` | `PRT-002` | `CNT-002` | 李工 | `EVT` | — | 寄送传感模组样件供联调测试，先发 4 套 | `Partial` | `Not_Required` | `0` |

---

### 6. `Order_Line`（单据明细行表）
**定位**：记录单据下的具体物料、微变体要求与执行进度（支持一单多料、分批交付）。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Order_Line_ID` | String (`OL-xxx`) | 是 | 系统主键 |
| `Order_ID` | String | 是 | 外键，关联 `Order_Master.Order_ID` |
| `Item_ID` | String | 是 | 外键，关联 `Item_Master.Item_ID` |
| `Spec_Variant` | String | 否 | 要求的微变体规格（遵守硬件可互换性红线） |
| `Requested_Qty` | Number | 是 | 需求/下单数量 |
| `Fulfilled_Qty` | Number | 是 | 已收/已发数量（由出入库流水自动累加） |
| `Planned_Date` | Date (`YYYY-MM-DD`) | 否 | 计划交付日期 |
| `Line_Status` | Enum | 是 | `Open` / `Partial` / `Done` |
| `Notes` | String | 否 | 变更记录（如 `需求由 1 追加至 2`） |

**默认样例数据（已脱敏）**：
| Order_Line_ID | Order_ID | Item_ID | Spec_Variant | Requested_Qty | Fulfilled_Qty | Planned_Date | Line_Status | Notes |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `OL-001` | `ORD-202612-001` | `ITM-001` | `标准组装版` | `10` | `10` | `2026-12-11` | `Done` | 已随快递发出 |
| `OL-002` | `ORD-202612-002` | `ITM-002` | `Addr-A / 已校准` | `10` | `4` | `2026-12-18` | `Partial` | 剩余 6 颗待校准后补发 |

---

## 四、核心台账层（Logistics & Inventory Ledger — 2 张表）

### 7. `Shipment_Header`（物流/快递单头表）
**定位**：独立管理每一票快递包裹（1 个 `Shipment_ID` 可关联多条 `Inventory_Ledger` 达成“一票多料”），并保留历史地址快照。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Shipment_ID` | String (`SHP-xxx`) | 是 | 系统主键 |
| `Direction` | Enum | 是 | `INBOUND`（收货）/ `OUTBOUND`（发货） |
| `Carrier` | String | 是 | 物流方式：`顺丰` / `闪送` / `自提/面交` / `其他` |
| `Tracking_No` | String | 否 | 快递单号（来料无单号可填 `IN-YYYYMMDD` 占位） |
| `Ship_Date` | Date (`YYYY-MM-DD`) | 是 | 寄出或签收日期 |
| `Partner_ID` | String | 否 | 关联公司 |
| `Contact_ID` | String | 否 | 关联联系人 |
| `Shipping_Address_Snapshot` | String | 否 | 发货时的地址文本快照 |
| `Logistics_Status` | Enum | 是 | `Pending` / `In_Transit` / `Delivered` |
| `Notes` | String | 否 | 包裹备注 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据（已脱敏）**：
| Shipment_ID | Direction | Carrier | Tracking_No | Ship_Date | Partner_ID | Contact_ID | Shipping_Address_Snapshot | Logistics_Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SHP-001` | `INBOUND` | 顺丰 | `IN-SUP-1205` | `2026-12-05` | `PRT-002` | `CNT-002` | 主仓库 | `Delivered` | 供应商 Y 集中来料（含多款物料） |
| `SHP-002` | `OUTBOUND` | 顺丰 | `TRK-20261211-01` | `2026-12-11` | `PRT-001` | `CNT-001` | 示例市高新区科技园 A 座 301 室 | `Delivered` | 发出 10 套 Alpha 终端整机 |

---

### 8. `Inventory_Ledger`（库存流水总账 — 全系统核心）
**定位**：借鉴 SAP MSEG 物料凭证，记录所有出入库、组装、调拨与盘点，**正数代表增加、负数代表减少**。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Ledger_ID` | String (`LED-xxx`) | 是 | 系统主键 |
| `Txn_Date` | Date (`YYYY-MM-DD`) | 是 | 业务发生日期 |
| `Movement_Type` | Enum | 是 | `101_PO_IN` / `102_FREE_IN` / `103_RETURN_IN` / `201_DIRECT_OUT` / `202_INTERNAL_MOVE` / `301_ASSY_CONSUME` / `302_ASSY_PRODUCE` / `401_ADJUST` |
| `Item_ID` | String | 是 | 关联 `Item_Master.Item_ID` |
| `Lot_Spec_Tag` | String | 是 | 批次/微变体标签（位于第 E 列，无特殊变体填 `标准版`） |
| `Qty_Delta` | Number | 是 | 纯数字格式（不带千分位文本逗号）：入库/完工/调入为 `+N`，出库/耗料/调出为 `-N` |
| `Location_Holder` | String | 是 | 实物位置或保管人：`主仓库` / `实验室` / 个人姓名 |
| `Ref_Order_ID` | String | 否 | 关联单据号 |
| `Ref_Order_Line_ID` | String | 否 | 关联单据行号 |
| `Shipment_ID` | String | 否 | 关联物流单号 |
| `Assembly_Batch_ID` | String | 否 | 组装批次号（如 `ASSY-20261210-01`），串联 `301` 耗料与 `302` 成品 |
| `Unit_Cost` | Number | 否 | 选填，采购单价 |
| `Source_Channel` | String | 否 | 来源渠道（正式采购/电商零采/免费打样/客户退回/无源直发自动补录） |
| `Notes` | String | 否 | 业务备注 |
| `Created_At` / `Created_By` | — | 系统 | 写入时间戳与操作者 |

**默认样例数据（已脱敏）**：
| Ledger_ID | Txn_Date | Movement_Type | Item_ID | Lot_Spec_Tag | Qty_Delta | Location_Holder | Ref_Order_ID | Shipment_ID | Assembly_Batch_ID | Source_Channel | Notes |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `LED-001` | `2026-12-05` | `101_PO_IN` | `ITM-002` | `Addr-A` | `20` | 主仓库 | `ORD-202612-003` | `SHP-001` | — | 供应商 Y | 首批到货 |
| `LED-002` | `2026-12-11` | `201_DIRECT_OUT` | `ITM-001` | `标准组装版` | `-10` | 主仓库 | `ORD-202612-001` | `SHP-002` | — | 正式订单发货 | 客户 X 整机交付 |

---

## 五、权限表与只读自动视图（3 张表/视图）

### 9. `Viewer_Access`（只读访问权限表）
| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Google_Email` | String | 是 | 授权查看的 Google 邮箱 |
| `Project_ID` | String | 是 | 允许查看的项目 ID（填 `*` 表示全部项目） |
| `Enabled` | Boolean | 是 | `TRUE` 启用 / `FALSE` 禁用 |

**默认样例数据**：
| Google_Email | Project_ID | Enabled |
| :--- | :--- | :---: |
| `viewer@example.com` | `Project-Alpha` | `TRUE` |

### 10. 只读自动视图（切勿手工修改数值区）
- **`View_Stock_Summary`**：实时联动 `Item_Master` 与 `Inventory_Ledger` 自动汇总各料号当前总库存。
- **`View_Order_Fulfillment`**：自动汇总未归档单据的状态、开票情况与金额。

## 六、委外加工（GAS 2.2）

在原有表尾追加 BOM_Recipe.G Supply_Mode（空值按 COMPANY，SUPPLIER 自备）和 Inventory_Ledger.Q Custodian_Partner_ID、R Related_Ledger_ID。保留原有列序。线上 View_Stock_Summary 的 L、M 为委外与本地库存，K 按 M 预警。外部及实验室库存 I 已包含委外量，不要重复相加。

1. 在 BOM 标明供应商自备件。创建 SUBCONTRACT 单，明细填加工成品。每个订单行独立核销，保存委外明细时冻结当时的配方，变更用料请另建明细。
2. 从订单的委外管理按规格与本地库位发料。501 成对转移，正行作为发料来源。收货按登记顺序核销同一订单行的我司必选件（502），只对直接子件计算。503 增加成品并更新履约数量。选配件不自动核销。
3. 504 成对退料，505 登记损耗并注明原因。已完成订单仍可处理余料。委外流水不可单行修改或冲销。历史普通出库不自动转委外。
4. 首先更新原 GAS 项目的 Code.gs，启用 Sheets API v4，更新原 Web 应用部署至新版本，再发布静态站点。运行 node --test tests/*.test.mjs。线上委外操作等待服务端确认，网络中断先核对流水。前端和 GAS 的 planSubcontract 必须同步更新。

## 七、2.2 版本新增工作表

- Subcontract_BOM 按 Order_Line_ID 唯一保存 Item_ID、Recipe_JSON 和 Created_At。创建委外明细时写入一次。已有发料记录但没有快照的订单应先人工核对，不以最新配方回填。已冻结的行继续按原用量核销。
- Delivery_Note 按 Note_ID 存储 Request_ID、Partner_ID、Print_Date、Document_JSON 和 Created_At。服务端加锁重新校验订单、收件人与数量，按上海日期分配序号。同一请求重试返回原记录。
- 只允许未完成的正式客户订单、研发寄送生成出货通知。不同客户、收件人或地址拆开核对。无收件人时按订单拆分。草稿可编辑，归档后只读。三联打印各自起页。合计按单位分别计算。
- 通知单不预占库存，也不会更新交付数量。同一需求在实际出库前仍可另开通知单，发货前应核对归档记录。补打实际出库单请从包裹详情进入，数量读取未冲销的 201 流水。
- 旧版离线任务没有目标标识，只保留供人工核对，不自动重放。仅当 GAS 地址与表格 ID 都相符才允许重试。切换连接前等待同步完成。
