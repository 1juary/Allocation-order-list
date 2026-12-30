# 一次性订单物理清理 V1

这是只允许在 Apps Script 编辑器手工执行的数据维护功能，不注册为 Web action，也不由网页按钮调用。目标订单号放在脚本属性中，不在源码或公开页面写入业务数据。

## 使用步骤

1. 备份工作簿，先在不含生产数据的副本验证。Apps Script 项目保持最新 `gas/Code.gs`，脚本属性已有 `SPREADSHEET_ID`，并启用 Sheets API v4。
2. 在“项目设置 → 脚本属性”临时添加 `ORDER_REMOVAL_V1_IDS`。值可为逗号分隔订单号或 JSON 数组，每个号必须是完整 `ORD-YYMMDD-NNN`：

   ```text
   ORD-YYMMDD-001,ORD-YYMMDD-002
   ```

3. 在编辑器选择 `previewApprovedOrderRemovalV1` 运行。它只读，不写表；日志输出找到/缺失订单、各表拟删除数、排序偏好修订、回执、阻断项和库存影响。
4. 核对预览与业务要求完全一致后再运行 `removeApprovedOrdersV1`。函数持有脚本锁，使用一次 Sheets `batchUpdate`；发现阻断项时不写入任何内容。
5. 执行后查看日志、刷新工作台并核对目标订单不可见、其他订单和库存余额未变。删除临时脚本属性，防止以后误运行。

## 清理范围

- 物理删除 `Order_Master` 中精确匹配的目标订单。
- 删除这些订单的全部 `Order_Line`，包括已取消行，以及通过 `Parent_Order_Line_ID` 关联到目标行的子行。
- 删除直接指向目标订单或目标明细的 `Attachment_Master` 索引；此操作不删除 Drive 中的原始文件。
- 删除目标订单行的 `Subcontract_BOM` 快照。
- 删除只属于目标订单的 `UI_Sort_Preference`；共享排序列表只剔除目标 ID、保留其他 ID，并递增版本。
- 删除 `Write_Receipts` 中结果包含目标订单号或目标明细 ID 的技术回执。回执不是业务账，但若旧浏览器仍有待重放请求，清理前应先停止旧页面同步。
- `View_Order_Fulfillment`、`View_Stock_Summary` 等公式视图不直接删行，由 Google Sheets 在基础表删除后重算。

## 安全边界

V1 面向已取消、没有实际库存流水的错误订单。若目标引用 `Inventory_Ledger`，会同时检查 `Inventory_Allocation`、`Loan_Change_Log` 并阻断整次操作；不会把有待冲销或分摊的库存历史直接删掉。若 `PO_Change_Log.Details_JSON`、`Delivery_Note.Document_JSON` 等审计快照仍含目标 ID，也会阻断并要求人工确认，避免悄悄破坏别的业务记录。

函数不删除 Drive 文件，不修改其他订单、PO/TMP 白名单、联系人、仓库主数据或库存数量。物理删除不可从表内恢复，恢复只能依赖事先备份。

## 代码与测试

- `approvedOrderRemovalIdsV1_`：读取并校验脚本属性。
- `planOrderRemovalV1_`：纯规划，不修改数据库。
- `previewApprovedOrderRemovalV1`：只读预览。
- `removeApprovedOrdersV1`：锁内批量执行，可重复运行；已删目标第二次显示为缺失且不产生写入。
- `tests/gasOrderCleanup.test.mjs`：覆盖精确匹配、共享排序修订、回执删除、库存/审计阻断、单次批处理和重复运行。
