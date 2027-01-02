# Google Sheets 建表核对清单

核对日期为 2026-12-30；补充 GAS 5.1 契约公司与客户 PO / TMP 目标结构。已有 4.2 工作簿依次运行 `migrateAllocation50`、`migrateAllocation51` 追加末尾列和新建三张表，已经是 5.0 的工作簿只运行 51，不要重排旧列。以下仅列结构和公式，不含业务记录。[客户 PO 业务规则](CUSTOMER_PO.md) · [字段含义](DATABASE_DESIGN.md) · [项目进度](../project/PROJECT_STATUS.md) · [返回首页](../../README.md)

1. 在空白副本中运行 `setupSheetsManually`，逐张比对底表 A1 起的表头。下方代码块以制表符分隔，可整行复制。已有数据的表请先备份并按字段映射迁移，避免直接覆盖表头造成错列。
2. 维护 `Location_Master`。GAS 2.9 的标准固定仓位为 `主仓库`、`实验室`、`产线仓`、`个人借用仓`；产线仓须启用、类型为 `PRODUCTION` 且名称精确为 `产线仓`。领用人写入 `Inventory_Ledger.Holder_Person`，不新建以姓名为名的仓位。
3. 初始化脚本生成的旧视图从第 1 行开始。在新建副本中先移除旧视图公式和表头，再按下方位置填写两张视图。第 1、2 行可留作说明，第 4 行以下保留足够空行供公式展开，无需向下填充。
4. 在测试副本中验证一次调拨。主仓 7 件发往产线 3 件，若无其他库存，库存视图 G、H、I、M、O 应依次为 7、4、3、4、3。若该行计划领 3 件，履约视图 J、K、L 应为 3、3、0。

## Customer_PO

公司名下的正式 PO 与临时 TMP · 16 列

```text
PO_ID	Company_ID	PO_Type	PO_No	Project_ID	Reference_PO_ID	Resolved_PO_ID	Status	Purpose_Background	Attachment_URL	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

## Customer_PO_Line

PO / TMP 自己的物料白名单与授权量 · 9 列

```text
PO_Line_ID	PO_ID	Item_ID	Ordered_Qty	Planned_Date	Line_Status	Notes	Created_At	Updated_At
```

## PO_Change_Log

创建、修改、独立转正与合并审计 · 7 列

```text
Change_ID	Event_Type	Source_PO_ID	Target_PO_ID	Details_JSON	Created_At	Created_By
```

## Item_Master

物料与安全库存 · 17 列 · 从 A1 粘贴表头

```text
Part_Number	Drawing_Number	Item_Name	Alias_Names	Item_Type	Unit	Project_Code	Is_Key_Focus	Safety_Stock	Status	Notes	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

## Partner_Master

往来单位 · 12 列 · 从 A1 粘贴表头

```text
Partner_ID	Partner_Name	Partner_Type	Category	Our_Account_DRI	Notes	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

## Contact_Master

单位联系人 · 14 列 · 从 A1 粘贴表头

```text
Contact_ID	Partner_ID	Contact_Name	Role_Title	Phone	Shipping_Address	Is_Default	Notes	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

## BOM_Recipe

父件与子件用量、供料方式 · 7 列 · 从 A1 粘贴表头

```text
Recipe_ID	Parent_Item_ID	Child_Item_ID	Qty_Per_Unit	Is_Optional	Notes	Supply_Mode
```

## Order_Master

单据类型和业务状态 · 29 列 · 从 A1 粘贴表头（4.2 追加 AA，5.0 追加 AB=`PO_ID`，5.1 追加 AC=`Contract_Company_ID`）

```text
Order_ID	Order_Category	Project_ID	Partner_ID	Contact_ID	Our_DRI	Stage	External_Order_No	Attachment_URL	Purpose_Background	Status	Invoice_Status	Invoice_No	Expected_Payment_Date	Actual_Payment_Date	Payment_Amount	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived	Production_Location	Output_Item_ID	Production_Status	Closed_Date	Default_Sender_Employee_ID	PO_ID	Contract_Company_ID
```

## Order_Line

逐行需求、交期、配置要求与执行数量 · 15 列。旧表运行 `migrateAllocation56()`，只追加 N、O 两列。历史 `Spec_Variant` 保持只读。配置要求与预留见 [5.6 部署说明](../project/ORDER_RESERVATIONS_56.md)。

```text
Order_Line_ID	Order_ID	Item_ID	Spec_Variant	Requested_Qty	Fulfilled_Qty	Planned_Date	Line_Status	Notes	Original_Requested_Qty	Line_Type	Parent_Order_Line_ID	PO_Line_ID	Config_Mode	Required_Variant_ID
```

## Shipment_Header

包裹与物流信息 · 16 列 · 从 A1 粘贴表头

```text
Shipment_ID	Direction	Carrier	Tracking_No	Ship_Date	Partner_ID	Contact_ID	Shipping_Address_Snapshot	Logistics_Status	Notes	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

## Inventory_Ledger

按物料、批次和仓位记录数量变动 · 20 列 · 从 A1 粘贴表头

```text
Ledger_ID	Txn_Date	Movement_Type	Item_ID	Lot_Spec_Tag	Qty_Delta	Location_Holder	Ref_Order_ID	Ref_Order_Line_ID	Shipment_ID	Assembly_Batch_ID	Unit_Cost	Source_Channel	Notes	Created_At	Created_By	Custodian_Partner_ID	Related_Ledger_ID	Movement_Group_ID	Holder_Person
```

GAS 2.9 使用 T 列 `Holder_Person` 记录领用人。个人借用仓的调入、调出都需要姓名，同一调拨两侧填写相同领用人；余额按物料、批次、领用人分别计算，物料合计仍只统计各流水一次。已有工作簿升级前须备份，并在 `Inventory_Ledger` 末尾追加 T 列表头，不能只替换代码而跳过表结构迁移。

## Viewer_Access

预留的项目访问配置，当前未执行逐用户鉴权 · 3 列 · 从 A1 粘贴表头

```text
Google_Email	Project_ID	Enabled
```

## View_Stock_Summary

按物料汇总库存和预警 · 16 列 · 从 A3 粘贴表头

```text
Part_Number	Drawing_Number	Item_Name	Project_Code	Unit	Is_Key_Focus	Total_Stock	Main_Warehouse_Stock	External_Or_Lab_Stock	Safety_Stock	Stock_Alert	Subcontract_Stock	Local_Available	Lab_Stock	Production_Stock	Personal_Stock
```

| 单元格 | 字段 | 公式 |
|---|---|---|
| A4 | `Part_Number` | `=FILTER(Item_Master!A2:A,Item_Master!A2:A<>"")` |
| B4 | `Drawing_Number` | `=FILTER(Item_Master!B2:B,Item_Master!A2:A<>"")` |
| C4 | `Item_Name` | `=FILTER(Item_Master!C2:C,Item_Master!A2:A<>"")` |
| D4 | `Project_Code` | `=FILTER(Item_Master!G2:G,Item_Master!A2:A<>"")` |
| E4 | `Unit` | `=FILTER(Item_Master!F2:F,Item_Master!A2:A<>"")` |
| F4 | `Is_Key_Focus` | `=FILTER(Item_Master!H2:H,Item_Master!A2:A<>"")` |
| G4 | `Total_Stock` | `=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id))))` |
| H4 | `Main_Warehouse_Stock` | `=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id,Inventory_Ledger!G$2:G,"主仓库"))))` |
| I4 | `External_Or_Lab_Stock` | `=ARRAYFORMULA(IF(A4:A="","",G4:G-H4:H))` |
| J4 | `Safety_Stock` | `=FILTER(Item_Master!I2:I,Item_Master!A2:A<>"")` |
| K4 | `Stock_Alert` | `=ARRAYFORMULA(IF(A4:A="","",IF(F4:F=FALSE,"非重点",IF(M4:M<=J4:J,"⚠️ 低于或等于安全库存","✅ 正常"))))` |
| L4 | `Subcontract_Stock` | `=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id,Inventory_Ledger!Q$2:Q,"?*"))))` |
| M4 | `Local_Available` | `=ARRAYFORMULA(IF(A4:A="","",H4:H))` |
| N4 | `Lab_Stock` | `=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id,Inventory_Ledger!G$2:G,"*实验室*"))))` |
| O4 | `Production_Stock` | `=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id,Inventory_Ledger!G$2:G,"产线仓*"))))` |
| P4 | `Personal_Stock` | `=ARRAYFORMULA(IF(A4:A="","",I4:I-L4:L-N4:N-O4:O))` |

## View_Order_Fulfillment

按订单行汇总履约进度 · 16 列 · 从 A3 粘贴表头

```text
Order_Line_ID	Order_ID	Order_Category	Project_ID	Partner_Name	Contact_Name	Our_DRI	Item_Name	Spec_Variant	Requested_Qty	Fulfilled_Qty	Pending_Qty	Planned_Date	Line_Status	Invoice_Status	Purpose_Background
```

| 单元格 | 字段 | 公式 |
|---|---|---|
| A4 | `Order_Line_ID` | `=FILTER(Order_Line!A2:A,Order_Line!A2:A<>"")` |
| B4 | `Order_ID` | `=FILTER(Order_Line!B2:B,Order_Line!A2:A<>"")` |
| C4 | `Order_Category` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,XLOOKUP(id,Order_Master!A2:A,Order_Master!B2:B,"")))` |
| D4 | `Project_ID` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,XLOOKUP(id,Order_Master!A2:A,Order_Master!C2:C,"")))` |
| E4 | `Partner_Name` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,IF(XLOOKUP(id,Order_Master!A2:A,Order_Master!B2:B,"")="PRODUCTION",XLOOKUP(id,Order_Master!A2:A,Order_Master!W2:W,""),XLOOKUP(XLOOKUP(id,Order_Master!A2:A,Order_Master!D2:D,""),Partner_Master!A2:A,Partner_Master!B2:B,""))))` |
| F4 | `Contact_Name` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,IF(XLOOKUP(id,Order_Master!A2:A,Order_Master!E2:E,"")="","",XLOOKUP(XLOOKUP(id,Order_Master!A2:A,Order_Master!E2:E,""),Contact_Master!A2:A,Contact_Master!C2:C,""))))` |
| G4 | `Our_DRI` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,XLOOKUP(id,Order_Master!A2:A,Order_Master!F2:F,"")))` |
| H4 | `Item_Name` | `=MAP(FILTER(Order_Line!C2:C,Order_Line!A2:A<>""),LAMBDA(item,XLOOKUP(item,Item_Master!A2:A,Item_Master!C2:C,"")))` |
| I4 | `Spec_Variant` | `=FILTER(Order_Line!D2:D,Order_Line!A2:A<>"")` |
| J4 | `Requested_Qty` | `=FILTER(Order_Line!E2:E,Order_Line!A2:A<>"")` |
| K4 | `Fulfilled_Qty` | `=FILTER(Order_Line!F2:F,Order_Line!A2:A<>"")` |
| L4 | `Pending_Qty` | `=ARRAYFORMULA(IF(A4:A="","",J4:J-K4:K))` |
| M4 | `Planned_Date` | `=FILTER(Order_Line!G2:G,Order_Line!A2:A<>"")` |
| N4 | `Line_Status` | `=FILTER(Order_Line!H2:H,Order_Line!A2:A<>"")` |
| O4 | `Invoice_Status` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,XLOOKUP(id,Order_Master!A2:A,Order_Master!L2:L,"")))` |
| P4 | `Purpose_Background` | `=MAP(FILTER(B4:B,A4:A<>""),LAMBDA(id,XLOOKUP(id,Order_Master!A2:A,Order_Master!J2:J,"")))` |

## Subcontract_BOM

委外订单行的配方快照 · 4 列 · 从 A1 粘贴表头

```text
Order_Line_ID	Item_ID	Recipe_JSON	Created_At
```

## Delivery_Note

已归档的正式送货单与历史内部单据 · 6 列 · 从 A1 粘贴表头

```text
Note_ID	Request_ID	Partner_ID	Print_Date	Document_JSON	Created_At
```

## Location_Master

仓位名称、类型及启用状态 · 5 列 · 从 A1 粘贴表头

| Location_ID | Location_Name | Location_Type | Is_Available | Enabled |
| :--- | :--- | :--- | :---: | :---: |
| `LOC-001` | 主仓库 | `MAIN` | TRUE | TRUE |
| `LOC-002` | 实验室 | `LAB` | FALSE | TRUE |
| `LOC-003` | 产线仓 | `PRODUCTION` | FALSE | TRUE |
| `LOC-004` | 个人借用仓 | `PERSONAL` | FALSE | TRUE |

```text
Location_ID	Location_Name	Location_Type	Is_Available	Enabled
```

## Attachment_Master

图片关联索引 · 14 列 · 从 A1 粘贴表头。图片本体保存在 Drive，移除只归档关联。详见[图片说明](../guides/PHOTOS.md)。

```text
Attachment_ID	Entity_Type	Entity_ID	File_ID	File_URL	File_Name	Image_Type	Description	Sort_Order	Is_Cover	Created_At	Created_By	Record_Version	Is_Archived
```
