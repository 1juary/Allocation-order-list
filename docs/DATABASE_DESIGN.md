# Allocation Workbench — 数据库表结构设计原则与字段字典（V1.0）

本文档说明 Allocation Workbench 底层 Google Sheets 数据库的设计原则、全部 **9 张底层数据表 + 2 张只读自动视图** 的字段规范，以及每张表的 **1–2 条默认样例数据**（可直接用于手工建表或核对初始化结果）。

---

## 一、数据库核心设计原则

1. **单据与流水解耦（轻量化 SAP MM/SD/PP 模型）**
   - **单据层（`Order_Master` + `Order_Line`）** 负责记录“为什么要发/收、发给谁、合同号与回款进度”；
   - **台账层（`Shipment_Header` + `Inventory_Ledger`）** 负责记录“实际发/收了多少、顺丰单号、库位与保管人变化”。
   - 同一笔订单支持分批发货，同一票顺丰包裹支持混装多款物料，彻底解决“收发同行拼接”导致的账实不符。

2. **流水只追加、不覆盖（Immutable Ledger）**
   - `Inventory_Ledger` 是全系统唯一库存真相源。任何库存变动都以带移动类型（`Movement_Type`）的新行追加，**严禁直接修改历史数量**；若录错则新增一条相反方向的冲正行或 `401_ADJUST` 盘点修正行。
   - 实时库存由流水按 `Item_ID + Lot_Spec_Tag + Location_Holder` 实时聚合得出。

3. **标准料号与研发微变体分离**
   - `Item_Master` 存放规范料号（如 `FL-CF005R001`）与常用别名（如 `sensor板, OG05B20`）；
   - 研发试产阶段的细微版本差异（如 `0x6c` / `0x20`、`IMU-56685`、`未AA` / `已AA`、`130°广角` / `182°鱼眼`）通过 `Spec_Variant`（订单行）与 `Lot_Spec_Tag`（库存流水）承载，避免料号爆炸。

4. **统一审计与并发乐观锁**
   - 核心主表统一保留 `Created_At`、`Created_By`、`Updated_At`、`Updated_By`（默认 `WebWorkbench`）、`Record_Version`（防多人同时编辑覆盖）与 `Is_Archived`（软删除标记，`TRUE` 表示归档不展示）。

5. **跨表主键规范**
   - 所有主键采用可读前缀 + 序号/时间戳：`ITM-`（物料）、`PTN-`（伙伴）、`CNT-`（联系人）、`BOM-`（配方）、`ORD-`（单据）、`ORL-`（单据行）、`SHP-`（物流单）、`LDG-`（流水）、`ASSY-`（组装批次）。
   - `Project_ID` / `Project_Code` 直接复用参考项目规范（如 `P001` Cascade、`P002` Bolt），便于跨系统打通。

---

## 二、主数据层（Master Data — 4 张表）

### 1. `Item_Master`（物料主数据表）
**定位**：统一管理成品、半成品/模组、原材料/散料与开发板；解决别名混用与重点库存看板筛选。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Item_ID` | String (`ITM-xxx`) | 是 | 系统主键，创建后不可修改 |
| `Part_Number` | String | 否 | 公司规范料号（如 `FL-CF005R001`）；临时散料可留空 |
| `Item_Name` | String | 是 | 标准中文/英文名称，用于界面主展示 |
| `Alias_Names` | String | 否 | 逗号分隔的日常俗称/别名（如 `sensor板, OG05B20`），用于前端模糊搜索 |
| `Item_Type` | Enum | 是 | `FG`（成品）/ `SEMI`（半成品/模组）/ `RAW`（原材料/散料）/ `DEV_KIT`（开发板/治具） |
| `Unit` | String | 是 | 计量单位：`pcs` / `套` / `根` / `片` |
| `Project_Code` | String | 否 | 所属项目代号（如 `P001`、`P002`），跨项目通用料可填 `COMMON` |
| `Is_Key_Focus` | Boolean | 是 | `TRUE` 表示进入总览页“重点物料实时库存看板”并参与安全库存预警 |
| `Safety_Stock` | Number | 否 | 安全库存阈值，总余量 ≤ 该值时触发红色预警 |
| `Status` | Enum | 是 | `Active`（启用）/ `Deprecated`（停用） |
| `Notes` | String | 否 | 选型说明、常见微变体提示 |
| 审计字段 | — | 系统 | `Created_At`, `Created_By`, `Updated_At`, `Updated_By`, `Record_Version`, `Is_Archived` |

**默认样例数据**：
| Item_ID | Part_Number | Item_Name | Alias_Names | Item_Type | Unit | Project_Code | Is_Key_Focus | Safety_Stock | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `ITM-001` | `FL-BLT-MOD01` | Bolt 整机模组 | Bolt模组, Bolt Camera | `FG` | 套 | `P002` | `TRUE` | `5` | `Active` | 含 MIPI 模组 + 串编板 + FAKRA + 外壳 |
| `ITM-002` | `FL-CF005R001` | Comet MIPI 模组 | sensor板, OG05B20 | `SEMI` | pcs | `P001` | `TRUE` | `8` | `Active` | 区分 未AA/已AA、130°广角/182°鱼眼 |

---

### 2. `Partner_Master`（客户与供应商主数据表）
**定位**：统一管理客户、供应商与双向伙伴（如大禾、爱芯既供货又收货）。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Partner_ID` | String (`PTN-xxx`) | 是 | 系统主键 |
| `Partner_Name` | String | 是 | 公司/机构全称或常用简称 |
| `Partner_Type` | Enum | 是 | `Customer`（客户）/ `Supplier`（供应商）/ `Both`（双向）/ `Internal_Loc`（内部库位） |
| `Category` | String | 否 | 业务分类：整机客户 / 模组厂 / 芯片方案商 / 电商打样 |
| `Our_Account_DRI` | String | 否 | 我司商务或项目对接人 |
| `Notes` | String | 否 | 合作背景与注意事项 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据**：
| Partner_ID | Partner_Name | Partner_Type | Category | Our_Account_DRI | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PTN-001` | 仙工智能 (SEER) | `Customer` | 整机客户 | 胡舟文 | Bolt 重点客户，正式订单追踪 |
| `PTN-002` | 大禾光学 | `Both` | 模组厂/供应商 | 王奇致 | 既供货镜头/sensor板，也接收我司寄回加工件 |

---

### 3. `Contact_Master`（联系人与常用地址簿）
**定位**：沉淀高频收件人信息，发货时一键带出地址快照，避免反复查找微信聊天记录。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Contact_ID` | String (`CNT-xxx`) | 是 | 系统主键 |
| `Partner_ID` | String | 是 | 外键，关联 `Partner_Master.Partner_ID` |
| `Contact_Name` | String | 是 | 收件人/对接人姓名 |
| `Role_Title` | String | 否 | 部门与岗位（如 `仙工-研发`） |
| `Phone` | String | 否 | 联系电话（建议纯文本格式防科学计数法） |
| `Shipping_Address` | String | 是 | 完整收件地址 |
| `Is_Default` | Boolean | 否 | 是否为该公司默认收件人 |
| `Notes` | String | 否 | 签收要求或偏好 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据**：
| Contact_ID | Partner_ID | Contact_Name | Role_Title | Phone | Shipping_Address | Is_Default | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| `CNT-001` | `PTN-001` | 朱伟 | 仙工-研发 | `18516015220` | 上海市浦东新区张江镇丹桂路799号张江国创中心 | `TRUE` | Bolt 模组收货人 |
| `CNT-002` | `PTN-003` | 李先生 | 爱芯-上海研发 | `18838136163` | 上海市浦东新区张江路505号展想中心504 | `TRUE` | Comet MIPI 板送样 |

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
| `Notes` | String | 否 | 推荐版本提示（如 `需选 0x6c 版本`） |

**默认样例数据**：
| Recipe_ID | Parent_Item_ID | Child_Item_ID | Qty_Per_Unit | Is_Optional | Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `BOM-001` | `ITM-001` | `ITM-003` | `1` | `FALSE` | 需选 0x6c 版本 Orbit Sensor 板 |
| `BOM-002` | `ITM-001` | `ITM-004` | `1` | `FALSE` | 默认 IMU-56685 串编板 |

---

## 三、单据与需求层（Orders & Requests — 2 张表）

### 5. `Order_Master`（统一单据头表）
**定位**：统一承载正式客户订单、研发寄送需求、供应商采购单与内部领用，兼顾仓库交付与商务回款追踪。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Order_ID` | String (`ORD-xxx`) | 是 | 系统主键 |
| `Order_Category` | Enum | 是 | `SO_FORMAL`（正式客户订单）/ `RD_SAMPLE`（研发寄送需求）/ `PO_SUPPLIER`（正式供应商采购单）/ `PO_ADHOC`（零星/电商自由采购）/ `INTERNAL`（内部领用） |
| `Project_ID` | String | 否 | 关联项目（如 `P002 (Bolt)`、`P001 (Cascade)`） |
| `Partner_ID` | String | 否 | 关联客户/供应商 |
| `Contact_ID` | String | 否 | 默认收件联系人 |
| `Our_DRI` | String | 否 | 我司负责人 |
| `Stage` | Enum | 否 | 项目阶段：`EVT` / `DVT` / `PVT` / `MP` |
| `External_Order_No` | String | 否 | 客户 PO 号、合同号或供应商采购单号 |
| `Attachment_URL` | String | 否 | 合同/需求单 Google Drive 链接 |
| `Purpose_Background` | String | 否 | 研发背景、分配用途或紧急度说明 |
| `Status` | Enum | 是 | `Open`（待执行）/ `Partial`（部分完成）/ `Done`（已完结）/ `Cancelled`（已取消） |
| `Invoice_Status` | String | 否 | `无需开票` / `待开票` / `已开票` / `待收票` |
| `Invoice_No` | String | 否 | 发票号码 |
| `Expected_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 预计回款/付款日期 |
| `Actual_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 实际回款/付款日期（为空且有金额时计入待回款 KPI） |
| `Payment_Amount` | Number | 否 | 单据金额（人民币元） |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**`Order_Category` 业务边界与前端条件必填规则（按「方向 + 性质」划分）**：

| 业务场景（已脱敏） | `Order_Category` | 方向 | 适用说明 | 前端表单条件必填与显隐规则 |
| :--- | :--- | :---: | :--- | :--- |
| **客户下正式商业订单**（如项目 A / B 正式采购） | `SO_FORMAL` | 发出 | 需严肃追踪合同号、交付进度、开票与回款 | **必填**：项目、客户、联系人、DRI、外部订单号；**展开**开票与回款区块 |
| **研发非正式寄送需求**（寄给客户联调或寄给供应商测试） | `RD_SAMPLE` | 发出 | 只要是往外寄且不开票，无论对方是客户还是供应商均用此项 | **必填**：收件方、联系人、研发背景；**隐藏**合同号、开票与回款区块 |
| **向供应商下正式采购单**（如核心模组/板卡/芯片采购） | `PO_SUPPLIER` | 收入 | 需追踪供应商 PO 号、分批到货进度与收票对账 | **必填**：供应商、DRI、采购单号；**隐藏**收件地址，保留金额与收票状态 |
| **零星 / 电商自由采购**（如淘宝买外壳/线材、打样件） | `PO_ADHOC` | 收入 | 与正式 PO 隔离；若需提前登记采购需求用 `PO_ADHOC`，若随买随到也可不建单，到货直接走 `102_FREE_IN` 入库 | **必填**：采购渠道/供应商、用途说明；**隐藏**合同号与开票回款区块 |
| **内部实验室 / 同事领用** | `INTERNAL` | 内部 | 内部库位与保管人流转，不涉及外部快递与商务 | **必填**：领用人/位置、用途说明；**隐藏**外部收件与商务字段 |

**默认样例数据**：
| Order_ID | Order_Category | Project_ID | Partner_ID | Contact_ID | Our_DRI | Stage | External_Order_No | Purpose_Background | Status | Invoice_Status | Payment_Amount |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `ORD-202612-001` | `SO_FORMAL` | `P002 (Bolt)` | `PTN-001` | `CNT-001` | 胡舟文 | `DVT` | `SEER-PO-20261201` | 仙工 DVT 正式采购 10 套 Bolt 模组 | `Done` | `已开票` | `38000` |
| `ORD-202612-002` | `RD_SAMPLE` | `P001 (Cascade)` | `PTN-003` | `CNT-002` | 胡舟文 | `EVT` | — | 上海爱芯调测鱼眼模组，先发 4 套 | `Partial` | `无需开票` | `0` |

---

### 6. `Order_Line`（单据明细行表）
**定位**：记录单据下的具体物料、微变体要求与执行进度（支持一单多料、分批交付）。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Order_Line_ID` | String (`ORL-xxx`) | 是 | 系统主键 |
| `Order_ID` | String | 是 | 外键，关联 `Order_Master.Order_ID` |
| `Item_ID` | String | 是 | 外键，关联 `Item_Master.Item_ID` |
| `Spec_Variant` | String | 否 | 要求的微变体规格（如 `182°鱼眼 / 已AA`） |
| `Requested_Qty` | Number | 是 | 需求/下单数量 |
| `Fulfilled_Qty` | Number | 是 | 已收/已发数量（由出入库接口自动累加） |
| `Planned_Date` | Date (`YYYY-MM-DD`) | 否 | 计划交付日期 |
| `Line_Status` | Enum | 是 | `Open` / `Partial` / `Done` |
| `Notes` | String | 否 | 变更记录（如 `数量 1→2 变更`） |

**默认样例数据**：
| Order_Line_ID | Order_ID | Item_ID | Spec_Variant | Requested_Qty | Fulfilled_Qty | Planned_Date | Line_Status | Notes |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `ORL-001` | `ORD-202612-001` | `ITM-001` | `0x6c / IMU-56685` | `10` | `10` | `2026-12-11` | `Done` | 已随顺丰发出 |
| `ORL-002` | `ORD-202612-002` | `ITM-002` | `182°鱼眼 / 已AA` | `10` | `4` | `2026-12-15` | `Partial` | 剩余 6 套待 AA 完成后发 |

---

## 四、核心台账层（Logistics & Inventory Ledger — 2 张表）

### 7. `Shipment_Header`（物流/快递单头表）
**定位**：独立管理每一票快递单号，解决“一票顺丰混装多款物料”问题，并保留历史地址快照。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Shipment_ID` | String (`SHP-xxx`) | 是 | 系统主键 |
| `Direction` | Enum | 是 | `INBOUND`（收货）/ `OUTBOUND`（发货） |
| `Carrier` | String | 是 | 物流方式：`顺丰` / `闪送` / `自提/面交` / `京东/其他` |
| `Tracking_No` | String | 否 | 快递单号（如 `SF1574577250155`） |
| `Ship_Date` | Date (`YYYY-MM-DD`) | 是 | 寄出或签收日期 |
| `Partner_ID` | String | 否 | 关联公司 |
| `Contact_ID` | String | 否 | 关联联系人 |
| `Shipping_Address_Snapshot` | String | 否 | 发货时的地址文本快照（防止后续修改联系人地址污染历史记录） |
| `Logistics_Status` | Enum | 是 | `Pending` / `In_Transit` / `Delivered` |
| `Notes` | String | 否 | 包裹备注 |
| 审计字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

**默认样例数据**：
| Shipment_ID | Direction | Carrier | Tracking_No | Ship_Date | Partner_ID | Contact_ID | Shipping_Address_Snapshot | Logistics_Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `SHP-001` | `INBOUND` | 顺丰 | `SF1574500112233` | `2026-12-06` | `PTN-002` | `CNT-005` | 我司主仓库 | `Delivered` | 大禾首批来料 |
| `SHP-002` | `OUTBOUND` | 顺丰 | `SF1574577250155` | `2026-12-11` | `PTN-001` | `CNT-001` | 上海市浦东新区张江镇丹桂路799号 | `Delivered` | 仙工 10 套 Bolt 模组 |

---

### 8. `Inventory_Ledger`（库存流水总账 — 全系统核心）
**定位**：借鉴 SAP MSEG 物料凭证，记录所有出入库、组装、调拨与盘点，**正数代表增加、负数代表减少**。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Ledger_ID` | String (`LDG-xxx`) | 是 | 系统主键 |
| `Txn_Date` | Date (`YYYY-MM-DD`) | 是 | 业务发生日期 |
| `Movement_Type` | Enum | 是 | `101_PO_IN` / `102_FREE_IN` / `103_RETURN_IN` / `201_DIRECT_OUT` / `202_INTERNAL_MOVE` / `301_ASSY_CONSUME` / `302_ASSY_PRODUCE` / `401_ADJUST` |
| `Item_ID` | String | 是 | 关联 `Item_Master.Item_ID` |
| `Lot_Spec_Tag` | String | 是 | 批次/微变体标签（无特殊变体填 `标准版`） |
| `Qty_Delta` | Number | 是 | 数量变动：入库/完工/调入为 `+N`，出库/耗料/调出为 `-N` |
| `Location_Holder` | String | 是 | 实物位置或保管人：`主仓库` / `实验室` / `王奇致` / `夏工` 等 |
| `Ref_Order_ID` | String | 否 | 关联单据号 |
| `Ref_Order_Line_ID` | String | 否 | 关联单据行号 |
| `Shipment_ID` | String | 否 | 关联物流单号 |
| `Assembly_Batch_ID` | String | 否 | 组装批次号（如 `ASSY-20261210-01`），串联 `301` 耗料与 `302` 成品 |
| `Unit_Cost` | Number | 否 | 选填，采购单价 |
| `Source_Channel` | String | 否 | 来源渠道（大禾/淘宝/嘉立创免费/爱芯退回/无源直发自动补录） |
| `Notes` | String | 否 | 业务备注 |
| `Created_At` / `Created_By` | — | 系统 | 写入时间戳与操作者 |

**默认样例数据**：
| Ledger_ID | Txn_Date | Movement_Type | Item_ID | Lot_Spec_Tag | Qty_Delta | Location_Holder | Ref_Order_ID | Shipment_ID | Assembly_Batch_ID | Source_Channel | Notes |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `LDG-001` | `2026-12-06` | `101_PO_IN` | `ITM-005` | `130°广角` | `+20` | 主仓库 | `ORD-202612-004` | `SHP-001` | — | 大禾光学 | 首批到货 |
| `LDG-010` | `2026-12-11` | `201_DIRECT_OUT` | `ITM-001` | `0x6c / IMU-56685` | `-10` | 主仓库 | `ORD-202612-001` | `SHP-002` | — | — | 发给仙工朱伟 |

---

## 五、权限表与只读自动视图（3 张表/视图）

### 9. `Viewer_Access`（只读访问权限表）
**定位**：沿用参考项目结构，控制外部只读同事可见的项目范围。

| 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :--- | :--- | :---: | :--- |
| `Google_Email` | String | 是 | 授权查看的 Google 邮箱 |
| `Project_ID` | String | 是 | 允许查看的项目 ID（填 `*` 表示全部项目） |
| `Enabled` | Boolean | 是 | `TRUE` 启用 / `FALSE` 禁用 |

**默认样例数据**：
| Google_Email | Project_ID | Enabled |
| :--- | :--- | :---: |
| `pm.viewer@example.com` | `P002` | `TRUE` |

### 10. 只读自动视图（由 `initSchema` 自动写入公式，切勿手工编辑数据区）
- **`View_Stock_Summary`**：通过 `QUERY(Inventory_Ledger!A2:P, ...)` 按 `Item_ID + Lot_Spec_Tag + Location_Holder` 自动聚合实时库存与最近变动日期。
- **`View_Order_Fulfillment`**：通过 `QUERY(Order_Master!A2:V, ...)` 自动汇总未归档单据的状态、开票情况与金额。
