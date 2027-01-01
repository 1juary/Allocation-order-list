# Allocation Workbench — 数据库表结构设计原则与字段字典（Schema V2.9）

> 历史字段字典的核对基准为 Schema V2.9。当前代码目标已到 GAS 5.1（20 张逻辑表、247 个字段）；本文保留原有业务移动与库存模型说明，新增的客户 PO、白名单、变更审计，以及 `Order_Master.PO_ID / Contract_Company_ID` 与 `Order_Line.PO_Line_ID` 以[客户 PO / TMP 履约](CUSTOMER_PO.md)和[建表核对清单](SHEET_SCHEMA.md)为准。

本文档说明 Allocation Workbench 底层 Google Sheets 数据库的设计原则、全部 **13 张底层数据表 + 2 张只读自动汇总视图（共 15 张工作表）** 的完整字段规范、业务移动类型（`101–605`）闭环逻辑、工作簿统一排版规范，以及部分业务样例。

---

## 一、数据库核心设计原则

1. **单据与流水解耦（轻量化 SAP MM/SD/PP 模型）**
   - **单据层（`Order_Master` + `Order_Line`）** 负责记录“需求来源、往来对象、逐行计划交期、合同开票与回款进度”；
   - **台账层（`Shipment_Header` + `Inventory_Ledger`）** 负责记录“实际收发数量、快递单号、批次规格、仓位与代管权属变化”。
   - 同一笔单据支持分批收发或分批领退（`Order_Line` 保持 1 行，每次收发在流水表追加记录并通过 `Ref_Order_Line_ID` 关联），同一票包裹支持一票多料（多条流水共享同一个 `Shipment_ID`）。

2. **数量变动追加记账与仓位权属隔离**
   - `Inventory_Ledger` 是全系统唯一库存真相源。任何库存变动均以带移动类型（`Movement_Type`）的新行追加，**严禁手工直接覆盖历史数量**；录错时通过前端「红字冲销」生成带 `Related_Ledger_ID` 的反向冲正行，或使用 `401_ADJUST` 盘点调整。
   - 实时库存按 `[Item_ID, Location_Holder, Lot_Spec_Tag]` 聚合；`Location_Holder = 个人借用仓` 时再按 `Holder_Person` 分人核算，调入与调出必须填写同一领用人。常规业务只允许使用启用的固定标准仓位，不把同事姓名写进仓位列。
   - 库存口径严格区分：
     - **本地可用仓位**（如 `主仓库`，参与自由分配 ATP 与安全库存预警）；
     - **隔离在制 / 代管 / 借测仓位**（`产线仓`、`委外仓·*`、`实验室`、`个人借用仓`，不混入主仓自由可发余量）。

3. **标准料号、微变体批次与虚拟材料包（`KIT`）分离**
   - `Item_Master` 中：`Part_Number`（程序内部 `Item_ID`）全局唯一；启用态（`Active`）下 `Item_Name` 唯一；`Drawing_Number` 允许留空（临时散料/打样件）或跨项目共享并配合 `Alias_Names` 检索。
   - **微变体走 `Spec_Variant` / `Lot_Spec_Tag`**：同一物理硬件仅固件/寄存器地址（如 `Addr-A` / `Addr-B`）或校准状态不同，不拆新料号；PCB 引脚/结构不兼容（如 V01 → V02）或独立核算安全库存时必须新建 `Item_Master`。
   - **虚拟材料包走 `Item_Type = KIT`**：仅作为打包收发、建单、配 BOM 或产线完工耗料推算的「组合模板」，本身**不计物理库存、不产生 `KIT` 自身流水**，业务执行时自动递归展开为底层实物子件。

4. **单次批处理原子事务、并发乐观锁与请求幂等**
   - 后端启用 Google Sheets API v4（`Sheets` 服务）后，单次请求通过 `batchGet` 读入内存、完成余额与版本校验，再以单次 `batchUpdate` 原子提交所有表变更并直接回传最新全量快照（零二次往返）。
   - 主表保留 `Created_At`、`Created_By`、`Updated_At`、`Updated_By`（默认 `WebWorkbench`）、`Record_Version`（乐观锁防并发覆盖）与 `Is_Archived`（软删除归档）；写接口配合 `LockService` 与 `requestId` 缓存实现幂等防重。

5. **跨表主键规范**
   - 采用可读前缀 + 序号/日期流水：`ITM-`（物料）、`PRT-` / `PTN-`（伙伴）、`CNT-`（联系人）、`BOM-`（配方）、`LOC-`（仓位）、`ORD-`（单据）、`OL-` / `ORL-`（单据行）、`SHP-`（物流单）、`LED-` / `LDG-`（库存流水）、`ASSY-`（组装批次）、`SUB-`（委外事务批次）、`PROD-`（生产事务组）、`DN-`（归档出货通知单）。

---

## 二、主数据与仓位层（Master Data — 5 张表）

### 1. `Item_Master`（物料与虚拟材料包主数据表 — 17 列 `A:Q`）
**定位**：统一管理成品、半成品/模组、原材料/散料、开发板治具及虚拟材料包模板。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Part_Number` | String (`ITM-xxx`) | 是 | 系统主键，创建后不可修改 |
| B | `Drawing_Number` | String | 否 | 图号（可重复，每行一个）；临时散料、成品或虚拟材料包可留空 |
| C | `Item_Name` | String | 是 | 标准名称，启用态下全局唯一 |
| D | `Alias_Names` | String | 否 | 斜杠或逗号分隔的常用别名/俗称，支持全站多词模糊搜索 |
| E | `Item_Type` | Enum | 是 | `FG`（成品）/ `SEMI`（半成品/模组）/ `RAW`（原材料/散料）/ `DEV_KIT`（开发板/治具）/ `KIT`（虚拟材料包，不计物理库存） |
| F | `Unit` | String | 是 | 计量单位：`pcs` / `套` / `根` / `台` 等 |
| G | `Project_Code` | String | 否 | 归属项目代号（如 `Project-Alpha`），跨项目通用填 `Common` |
| H | `Is_Key_Focus` | Boolean | 是 | `TRUE` 表示进入总览驾驶舱重点物料看板并参与安全库存预警（`KIT` 不参与） |
| I | `Safety_Stock` | Number | 否 | 安全库存阈值，本地可用余量 ≤ 该值时触发预警 |
| J | `Status` | Enum | 是 | `Active`（启用）/ `Deprecated`（停用） |
| K | `Notes` | String | 否 | 选型说明、常见批次变体提示 |
| L–Q | 审计与版本字段 | — | 系统 | `Created_At`, `Created_By`, `Updated_At`, `Updated_By`, `Record_Version`, `Is_Archived` |

**默认样例数据（已脱敏）**：
| Part_Number | Drawing_Number | Item_Name | Alias_Names | Item_Type | Unit | Project_Code | Is_Key_Focus | Safety_Stock | Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `ITM-001` | — | Alpha 智能终端整机（组装成品） | Alpha整机 / 终端成品 | `FG` | 套 | `Project-Alpha` | `TRUE` | `5` | `Active` | 由核心模组 + 接口板 + 外壳组装 |
| `ITM-002` | `PN-SEN-101` | 核心传感模组 A1 | 传感板 / PN-SEN-102 | `SEMI` | pcs | `Project-Alpha` | `TRUE` | `10` | `Active` | 区分 Addr-A / Addr-B 配置批次 |
| `ITM-010` | — | Alpha 联调线材与结构材料包 | Alpha结构包 | `KIT` | 套 | `Project-Alpha` | `FALSE` | `0` | `Active` | 虚拟材料包模板，展开为底层结构与线束子件 |

---

### 2. `Partner_Master`（客户与供应商主数据表 — 12 列 `A:L`）
**定位**：统一管理客户、供应商、代工厂与内部关联对象。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Partner_ID` | String (`PRT-xxx`) | 是 | 系统主键 |
| B | `Partner_Name` | String | 是 | 公司、供应商或内部部门名称 |
| C | `Partner_Type` | Enum | 是 | `Customer`（客户）/ `Supplier`（供应商）/ `Both`（双向伙伴）/ `Internal_Loc`（内部部门/库位） |
| D | `Category` | String | 否 | 业务分类：整机客户 / 模组代工厂 / 研发方案商 / 电商零采 / 内部实验室 |
| E | `Our_Account_DRI` | String | 否 | 我司商务或项目负责人 |
| F | `Notes` | String | 否 | 合作背景与收发说明 |
| G–L | 审计与版本字段 | — | 系统 | `Created_At`, `Created_By`, `Updated_At`, `Updated_By`, `Record_Version`, `Is_Archived` |

**默认样例数据（已脱敏）**：
| Partner_ID | Partner_Name | Partner_Type | Category | Our_Account_DRI | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PRT-001` | 客户 X（智能装备） | `Customer` | 整机客户 | 张经理 | 核心正式订单客户 |
| `PRT-002` | 供应商 Y（精密制造） | `Both` | 模组代工厂 | 李工 | 供货核心板卡并承接委外加工 |

---

### 3. `Contact_Master`（联系人与常用地址簿 — 14 列 `A:N`）
**定位**：维护伙伴收件人与地址簿，支持单伙伴唯一默认联系人自动带出与跨伙伴地址隔离。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Contact_ID` | String (`CNT-xxx`) | 是 | 系统主键 |
| B | `Partner_ID` | String | 是 | 外键，关联 `Partner_Master.Partner_ID` |
| C | `Contact_Name` | String | 是 | 收件人/对接人姓名 |
| D | `Role_Title` | String | 否 | 部门与岗位（如 `研发部-硬件组`） |
| E | `Phone` | String | 否 | 联系电话（纯文本存储） |
| F | `Shipping_Address` | String | 是 | 完整收件地址 |
| G | `Is_Default` | Boolean | 否 | 是否为该伙伴默认联系人（保存时自动保证同伙伴内唯一） |
| H | `Notes` | String | 否 | 签收要求或备注 |
| I–N | 审计与版本字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

---

### 4. `BOM_Recipe`（组装配方与材料包结构表 — 7 列 `A:G`）
**定位**：维护成品/半成品（`FG / SEMI`）及虚拟材料包（`KIT`）的父子组成关系，内置直接与多层循环引用拦截。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Recipe_ID` | String (`BOM-xxx`) | 是 | 系统主键 |
| B | `Parent_Item_ID` | String | 是 | 父项成品/模组/虚拟材料包 ID（关联 `Item_Master`） |
| C | `Child_Item_ID` | String | 是 | 子项物料或子材料包 ID（关联 `Item_Master`） |
| D | `Qty_Per_Unit` | Number | 是 | 每 1 单位父项所需的子项用量 |
| E | `Is_Optional` | Boolean | 否 | `TRUE` 为选配件（不计入强制齐套短板与委外自动核销），默认 `FALSE` |
| F | `Notes` | String | 否 | 装配位置或推荐批次提示 |
| G | `Supply_Mode` | Enum | 否 | `COMPANY`（我司供料，空值默认）/ `SUPPLIER`（委外供应商自备料，委外收货与本地齐套预估时不扣减我司库存） |

**默认样例数据（已脱敏）**：
| Recipe_ID | Parent_Item_ID | Child_Item_ID | Qty_Per_Unit | Is_Optional | Notes | Supply_Mode |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `BOM-001` | `ITM-001` | `ITM-002` | `1` | `FALSE` | 核心传感模组 | `COMPANY` |
| `BOM-002` | `ITM-001` | `ITM-006` | `1` | `FALSE` | 代工厂自备辅材外壳 | `SUPPLIER` |

---

### 5. `Location_Master`（标准仓位与产线仓主数据表 — 5 列 `A:E`，V2.4 新增）
**定位**：定义系统受控仓位属性，支撑生产工单对合法启用态 `PRODUCTION` 产线仓的服务端强校验及可用库存口径划分。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Location_ID` | String (`LOC-xxx`) | 是 | 仓位主键 |
| B | `Location_Name` | String | 是 | 仓位标准名称（与 `Inventory_Ledger.Location_Holder` 及 `Order_Master.Production_Location` 对应，产线仓固定为 `产线仓`） |
| C | `Location_Type` | Enum | 是 | `MAIN`（主仓库）/ `LAB`（实验室）/ `PRODUCTION`（产线在制仓）/ `SUBCONTRACT`（委外代管仓）/ `PERSONAL`（个人借用仓） |
| D | `Is_Available` | Boolean | 是 | 仓位可用性标记。当前主仓库存按仓名计算，仅修改此标记不会改变汇总结果 |
| E | `Enabled` | Boolean | 是 | `TRUE` 启用 / `FALSE` 停用（`recordProduction` 仅允许向 `Location_Type = PRODUCTION` 且 `Enabled = TRUE` 的仓位领料） |

**默认样例数据**：
| Location_ID | Location_Name | Location_Type | Is_Available | Enabled |
| :--- | :--- | :--- | :---: | :---: |
| `LOC-001` | `主仓库` | `MAIN` | `TRUE` | `TRUE` |
| `LOC-002` | `实验室` | `LAB` | `FALSE` | `TRUE` |
| `LOC-003` | `产线仓` | `PRODUCTION` | `FALSE` | `TRUE` |
| `LOC-004` | `个人借用仓` | `PERSONAL` | `FALSE` | `TRUE` |

`LOC-004` 为 GAS 2.9 新增的固定标准仓位。已有工作簿若已自行维护同义个人借用仓行，应先核对名称并停用旧名称，避免同一业务出现两个个人仓口径；领用人始终记录在流水的 `Holder_Person`。

---

## 三、单据、生产与快照层（Orders & Snapshots — 4 张表）

### 6. `Order_Master`（统一业务单据头表 — 27 列 `A:AA`）
**定位**：统一承载 **7 类业务单据**，覆盖销售交付、研发寄样、采购入库、委外加工、产线领料生产与内部领用。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Order_ID` | String (`ORD-xxx`) | 是 | 系统主键 |
| B | `Order_Category` | Enum | 是 | `SO_FORMAL` / `RD_SAMPLE` / `PO_SUPPLIER` / `PO_ADHOC` / `SUBCONTRACT` / `PRODUCTION` / `INTERNAL` |
| C | `Project_ID` | String | 否 | 归属项目代号（如 `Project-Alpha`） |
| D | `Partner_ID` | String | 否 | 关联客户/供应商/内部对象（`PRODUCTION` 单以 `Production_Location` 为准） |
| E | `Contact_ID` | String | 否 | 默认收件或对接联系人 |
| F | `Our_DRI` | String | 否 | 我司负责人 / 领料负责人 |
| G | `Stage` | Enum | 否 | 研发/量产阶段：`Proto1.0` / `Proto1.1` / `EVT1.0` / `EVT1.1` / `DVT` / `PVT` / `MP`，新建默认 `EVT1.0` |
| H | `External_Order_No` | String | 否 | 客户 PO 号、合同号或供应商采购单号 |
| I | `Attachment_URL` | String | 否 | 合同或需求单附件链接 |
| J | `Purpose_Background` | String | 否 | 业务背景、分配用途或生产结案说明 |
| K | `Status` | Enum | 是 | `Open`（待执行）/ `Partial`（部分交付/执行中）/ `Done`（已完结）/ `Cancelled`（已取消） |
| L | `Invoice_Status` | Enum | 否 | `Not_Required` / `Pending` / `Invoiced` / `Paid` |
| M | `Invoice_No` | String | 否 | 发票号码 |
| N | `Expected_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 预计回款/付款日期 |
| O | `Actual_Payment_Date` | Date (`YYYY-MM-DD`) | 否 | 实际回款/付款日期 |
| P | `Payment_Amount` | Number | 否 | 单据金额（元） |
| Q–V | 审计与版本字段 | — | 系统 | `Created_At`, `Created_By`, `Updated_At`, `Updated_By`, `Record_Version`, `Is_Archived` |
| W | `Production_Location` | String | 条件 | `PRODUCTION` 专用：目标产线仓名称（如 `产线仓`，须在 `Location_Master` 中启用） |
| X | `Output_Item_ID` | String | 否 | `PRODUCTION` 可选：预计完工入主仓的半成品/成品 `Item_ID` |
| Y | `Production_Status` | String | 否 | `PRODUCTION` 生产进度标签：`待领料` / `部分领料` / `已领齐` / `已结案` |
| Z | `Closed_Date` | Date (`YYYY-MM-DD`) | 否 | `PRODUCTION` 工单结案日期 |
| AA | `Default_Sender_Employee_ID` | String | 出货类必填 | 订单默认发货人，引用 `Employee_Master.Employee_ID`；与 `Our_DRI` 订单负责人分开，实际出库时带入并形成本次包裹快照 |

**7 类 `Order_Category` 业务边界矩阵**：

| 单据类型 | 名称 | 物流/库位方向 | 核心执行与核销方式 |
| :--- | :--- | :---: | :--- |
| `SO_FORMAL` | 正式客户订单 | 主仓 → 客户 | 支持出货通知单归档、`201_DIRECT_OUT` 分批发货、开票与回款追踪 |
| `RD_SAMPLE` | 研发寄送需求 | 主仓 → 客户/伙伴 | 非商业寄样（免开票），后续若转商业购买可一键转为 `SO_FORMAL` |
| `PO_SUPPLIER` | 供应商正式采购 | 供应商 → 主仓 | 追踪外部 PO、支持采购催交单打印与 `101_PO_IN` 分批收货入库 |
| `PO_ADHOC` | 自由零采需求 | 电商/零采 → 主仓 | 零星辅料或打样采购需求，到货走 `101_PO_IN` 或 `102_FREE_IN` |
| `SUBCONTRACT` | 委外加工单 | 本地仓 ⇄ 委外代管仓 → 主仓 | 保存时冻结 `Subcontract_BOM`；通过「委外管理」执行 `501` 发料、`502+503` 收货核销、`504` 退料、`505` 损耗 |
| `PRODUCTION` | 产线领料生产单 | 主仓库 ⇄ 产线仓 → 主仓 | 支持打印领料单 PDF；通过「生产管理」执行 `601` 领料、`603+604(+602)` 完工入库及余料退仓、`605` 损耗与结案 |
| `INTERNAL` | 内部领用单 | 主仓 → 实验室 / 个人借用仓 | 内部测试或同事借领，必须指定领用人；通过 `202_INTERNAL_MOVE` 调拨履约并可打印内部物料移交单 |

---

### 7. `Order_Line`（单据明细行表 — 9 列 `A:I`）
**定位**：记录单据下的具体实物物料（导入 `KIT` 材料包时自动展开为实物子件明细）、规格要求、逐行独立交期与履约进度。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Order_Line_ID` | String (`OL-xxx`) | 是 | 系统主键 |
| B | `Order_ID` | String | 是 | 外键，关联 `Order_Master.Order_ID` |
| C | `Item_ID` | String | 是 | 外键，关联 `Item_Master.Item_ID` |
| D | `Spec_Variant` | String | 否 | 要求的批次/微变体规格 |
| E | `Requested_Qty` | Number | 是 | 需求/下单/计划领料数量 |
| F | `Fulfilled_Qty` | Number | 是 | 已收/已发/已领数量（由关联流水自动累加维护） |
| G | `Planned_Date` | Date (`YYYY-MM-DD`) | 否 | 该明细行独立的计划交付/期望到货日期 |
| H | `Line_Status` | Enum | 是 | `Open` / `Partial` / `Done` / `Cancelled` |
| I | `Notes` | String | 否 | 行级备注 |

---

### 8. `Subcontract_BOM`（委外订单行配方冻结快照表 — 4 列 `A:D`）
**定位**：创建委外加工明细行时一次性写入当时的子件配方快照，后续配方演进不影响在途委外单的原定核销比例。

| 列序 | 字段名 | 类型 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Order_Line_ID` | String (`OL-xxx`) | 是 | 唯一键，对应委外单明细行 ID |
| B | `Item_ID` | String (`ITM-xxx`) | 是 | 委外加工产出的目标父项物料 ID |
| C | `Recipe_JSON` | JSON String | 是 | 冻结的子件用量、选配标记与 `Supply_Mode` 数组快照 |
| D | `Created_At` | ISO Timestamp | 是 | 快照冻结时间 |

---

### 9. `Delivery_Note`（出货通知单服务端归档表 — 6 列 `A:F`）
**定位**：为客户正式订单与研发寄送生成带上海时区当日顺序编号的正式归档出货通知单快照（幂等防重，不直接扣减库存）。

| 列序 | 字段名 | 类型 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Note_ID` | String (`DN-YYYYMMDD-xx`) | 是 | 服务端加锁按上海日历日顺序分配的通知单编号 |
| B | `Request_ID` | String | 是 | 前端请求幂等键，网络重试直接返回同一归档单 |
| C | `Partner_ID` | String | 否 | 收货客户/伙伴 ID |
| D | `Print_Date` | Date (`YYYY-MM-DD`) | 是 | 制单日期 |
| E | `Document_JSON` | JSON String | 是 | 完整的三联出货单表头、收件快照与明细行内容（归档后只读可随时重打） |
| F | `Created_At` | ISO Timestamp | 是 | 归档时间戳 |

---

## 四、核心物流、库存台账与权限层（Ledger & Access — 3 张表）

### 10. `Shipment_Header`（物流/快递包裹单头表 — 16 列 `A:P`）
**定位**：管理每一票收发包裹（支持一票多料与运单号后补录入），保留发货当时的收件地址快照及可基于未冲销 `201` 流水补打实际出库单。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Shipment_ID` | String (`SHP-xxx`) | 是 | 系统主键 |
| B | `Direction` | Enum | 是 | `INBOUND`（收货）/ `OUTBOUND`（发货） |
| C | `Carrier` | String | 是 | 物流方式：`顺丰` / `跨越` / `闪送` / `自提/面交` / `其他` |
| D | `Tracking_No` | String | 否 | 快递运单号（支持后续在包裹详情中回填或修正） |
| E | `Ship_Date` | Date (`YYYY-MM-DD`) | 是 | 寄出或签收日期 |
| F | `Partner_ID` | String | 否 | 往来公司 ID |
| G | `Contact_ID` | String | 否 | 收件/寄件联系人 ID |
| H | `Shipping_Address_Snapshot` | String | 否 | 发货当时的完整地址快照 |
| I | `Logistics_Status` | Enum | 是 | `Pending` / `In_Transit` / `Delivered` |
| J | `Notes` | String | 否 | 包裹备注 |
| K–P | 审计与版本字段 | — | 系统 | `Created_At` ~ `Is_Archived` |

---

### 11. `Inventory_Ledger`（库存流水总账 — 20 列 `A:T`）
**定位**：借鉴 SAP MSEG 物料凭证，承载全系统 **18 种细分移动类型**，正数增加、负数减少，服务端与前端双重执行批次级余额校验；个人借用仓的余额键还包含 `Holder_Person`。

| 列序 | 字段名 | 类型/枚举 | 必填 | 设计规范与原则 |
| :---: | :--- | :--- | :---: | :--- |
| A | `Ledger_ID` | String (`LED-xxx`) | 是 | 系统主键 |
| B | `Txn_Date` | Date (`YYYY-MM-DD`) | 是 | 业务发生日期 |
| C | `Movement_Type` | Enum | 是 | 见下方「全量移动类型字典（`101–605`）」 |
| D | `Item_ID` | String | 是 | 关联 `Item_Master.Item_ID`（严禁写入 `KIT` 虚拟材料包） |
| E | `Lot_Spec_Tag` | String | 是 | 批次/微变体标签（扣库时前端自动带出在库真实批次并校验该批次可用余量） |
| F | `Qty_Delta` | Number | 是 | 库存增减量：入库/调入/产出为 `+N`，出库/调出/耗用/损耗为 `-N` |
| G | `Location_Holder` | String | 是 | 主仓库、实验室、产线仓、个人借用仓或系统生成的委外仓 |
| H | `Ref_Order_ID` | String | 否 | 关联单据号 `Order_ID` |
| I | `Ref_Order_Line_ID` | String | 否 | 关联单据明细行号 `Order_Line_ID` |
| J | `Shipment_ID` | String | 否 | 关联包裹单号 `Shipment_ID` |
| K | `Assembly_Batch_ID` | String | 否 | 组装或委外事务批次号（`ASSY-*` / `SUB-*`） |
| L | `Unit_Cost` | Number | 否 | 选填，单位成本 |
| M | `Source_Channel` | String | 否 | 业务来源渠道描述 |
| N | `Notes` | String | 否 | 业务备注或红字冲销原因 |
| O–P | `Created_At` / `Created_By` | — | 系统 | 写入时间戳与操作人 |
| Q | `Custodian_Partner_ID` | String | 条件 | 委外代管专用：持有该批物料的委外供应商 `Partner_ID`（本地仓为空） |
| R | `Related_Ledger_ID` | String | 条件 | 配对流水或红字冲销关联的原 `Ledger_ID` |
| S | `Movement_Group_ID` | String | 条件 | 生产工单（`PROD-*`）或成组库存移动的原子事务组 ID，用于幂等去重与整批领/退料单补打 |
| T | `Holder_Person` | String | 条件 | GAS 2.9 新增。个人借用仓调入和调出必填，同一笔调拨两侧填写相同领用人；按领用人、料号和批次计算余额。红字冲销沿用原领用人，个人借用的领用人或批次不可直接改写 |

**全量 `Movement_Type` 字典（18 类）**：
- **入库（`10x`）**：`101_PO_IN`（关联采购单收货）、`102_FREE_IN`（无单自由入库 / 直发自动补齐）、`103_RETURN_IN`（客户或外部退回入库）。
- **出库与调拨（`20x`）**：`201_DIRECT_OUT`（客户订单 / 研发寄送发货出库）、`202_INTERNAL_MOVE`（内部跨仓调拨，一负一正成对写入）。
- **内部组装（`30x`）**：`301_ASSY_CONSUME`（组装消耗子件 `-N`）、`302_ASSY_PRODUCE`（组装产出父项 `+N`，共享 `Assembly_Batch_ID`）。
- **盘点与冲销（`40x`）**：`401_ADJUST`（盘点盈亏修正，以及普通流水的红字冲销）。
- **委外加工（`50x`）**：`501_SUB_SEND`（本地仓发往委外代管仓，一负一正成对转移）、`502_SUB_CONSUME`（委外收货按 FIFO 自动核销代管仓我司必选原料 `-N`）、`503_SUB_RECEIVE`（委外加工成品收货入本地仓 `+N`）、`504_SUB_RETURN`（委外余料退回本地仓，一负一正成对转移）、`505_SUB_LOSS`（委外代管原料报损 `-N`）。
- **产线生产（`60x`）**：`601_PROD_ISSUE`（主仓库向产线仓按单领料，一负一正成对转移）、`602_PROD_RETURN`（产线余料退回主仓库，一负一正成对转移）、`603_PROD_USE`（生产完工扣减产线在制原料 `-N`）、`604_PROD_IN`（生产完工半成品/成品入主仓库 `+N`）、`605_PROD_LOSS`（产线在制物料损耗核销 `-N`）。

---

### 12. `Viewer_Access`（预留访问配置）

`Google_Email` 记录邮箱，`Project_ID` 指定项目，`Enabled` 表示配置是否启用。当前 GAS 声明了这张表，但没有按邮箱和项目过滤返回数据。不能依赖这些记录隔离项目，分享前需核实 Web 应用和表格本身的访问权限。

### 13. Attachment_Master（附件索引，A:N）

| 列 | 字段 | 含义 |
|---|---|---|
| A | Attachment_ID | 唯一图片记录编号 |
| B、C | Entity_Type、Entity_ID | 关联物料、伙伴、订单或同一业务组 |
| D–F | File_ID、File_URL、File_Name | Drive 文件标识、链接、名称 |
| G、H | Image_Type、Description | 图片用途和单图备注 |
| I、J | Sort_Order、Is_Cover | 按 1 起排，首张为封面 |
| K、L | Created_At、Created_By | 创建时间与应用来源 |
| M、N | Record_Version、Is_Archived | 并发校验版本和归档标记 |

详见[物料图册与业务图片](../guides/PHOTOS.md)。附件上传不创建库存流水。

## 五、只读自动汇总视图

两张视图均使用 A3:P3 表头和 A4:P4 公式。详见[逐列表头及公式](SHEET_SCHEMA.md)。

### View_Stock_Summary

每个非空物料 ID 对应一行，未按启用状态过滤。以下各列按物料汇总带正负号的流水数量。

| 列 | 计算与解读 |
|---|---|
| G、H、I | G 为全部仓位，H 精确匹配「主仓库」，I 为 G − H。I 已包含非主仓库存，不能再叠加各分仓。 |
| J、K、M | J 为安全库存，M 等于 H。重点物料在 M ≤ J 时预警。网页计算可自由分配量时另扣未关闭、未取消的正式订单与研发寄送需求，每行待发量最低取 0。 |
| L | 流水 Q 列有非空文本的委外代管余额，按代管标记统计。 |
| N、O | N 匹配名称包含「实验室」的仓位，O 匹配名称以「产线仓」开头的仓位。 |
| P | 个人借用仓汇总按 I − L − N − O 倒算，仅反映该物料在个人借用仓的合计；分人余额在工作台查看 `Holder_Person`。未识别仓位或分类重叠会影响结果，异常时应核对流水仓位与代管标记。 |

主仓总量为正时，某个批次仍可能为负。请按相同物料、仓位和批次逐笔核对收发，避免用其他批次的正余额掩盖差异。

### View_Order_Fulfillment

以 `Order_Line` 的非空明细 ID 为准，包含已取消行。通过订单 ID 关联单头，再查联系人和往来单位。生产单 E 列直接读取单头 W 列的产线仓名。H 列按物料 ID 查名称。

L 列待执行量直接计算 J 列需求量减 K 列已执行量，超额执行可出现负值。统计待办时应先筛选状态。生产单 K 列表示累计领料，核实完工数量应查看完工入库流水。

---

## 六、Google Sheets 工作簿排版与样式规范

为保证人工查阅表格美观统一，且完全不影响 GAS `Sheets.Spreadsheets.batchUpdate (appendCells)` 的追加定位与性能，建议对工作簿的 **15 张工作表** 采用以下排版：

1. **单条无边界（Open-Ended）整表斑马纹**：每张表仅保留 1 条直通工作表底部、覆盖全部最新列的 `BandedRange`（表头 `#3C4E80` 深靛蓝配 `Montserrat 10pt Bold` 白字，数据行 `#FFFFFF` 与 `#F4F7FD` 极浅冰蓝交替），新增行及扩容行自动落入表格底色。
2. **工作簿级默认排版与空白行零残留元数据**：通过工作簿 `defaultFormat` 统一设定 `Roboto` 无衬线字体、垂直居中与内边距，不在数据行与下方空白行铺设单元格级下拉胶囊或硬编码边框，确保空白行零残留 `CellData`，降低追加写入时跳行的风险。
3. **冻结与舒适行高**：13 张数据表统一首行冻结（表头 `36px`、数据行 `30px`）；2 张只读看板统一前 3 行冻结。
