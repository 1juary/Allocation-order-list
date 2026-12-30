# 一次性履约归集 V1

这是从 Apps Script 编辑器手工运行的数据维护事务，不注册为 Web action。它把一个已经存在的历史混合履约场景一次归一：正式合同继续由正式 PO 承载，附带物料各自进入临时订单，重复错发沿用已经发生的退回入库作为冲销。

## 输入

临时在脚本属性设置 `FULFILLMENT_RECONCILIATION_V1`，值为 JSON。受控业务清单不放入公开仓库；结构如下：

```json
{
  "contractPoId": "CPO-xxx",
  "companyId": "PRT-xxx",
  "projectId": "project",
  "cancelPoLineIds": ["CPL-xxx"],
  "wholeFormalOrderIds": ["ORD-xxx", "ORD-xxx"],
  "splits": [
    {
      "sourceOrderId": "ORD-xxx",
      "formalLineIds": ["OL-xxx"],
      "derivedOrderId": "ORD-xxx",
      "tempPoId": "CPO-xxx",
      "tempPoNo": "TMP-xxxx-xx"
    }
  ],
  "returnReversal": {
    "orderId": "ORD-xxx",
    "lineId": "OL-xxx",
    "outboundLedgerId": "LED-xxx",
    "returnLedgerId": "LED-xxx",
    "shipmentId": "SHP-xxx"
  }
}
```

每个 `splits` 元素生成一张独立 TMP 和一张历史派生执行单，严格按提供清单执行，不根据名称猜测。仓库 `.local/fulfillment_reconciliation_v1.json` 如存在，仅是受控本机清单，不进入公开页面。

## 运行

1. 备份工作簿，关闭或刷新其他工作台页面。
2. 用最新 `gas/Code.gs`，在脚本属性设置清单 JSON。
3. 运行 `previewFulfillmentReconciliationV1`。它复制内存数据库后演练，不写表；日志列出正式绑定、每个 TMP、派生单与原单的明细归属、改挂流水数、返库冲销和是否已经执行。
4. 核对预览无误后运行 `applyFulfillmentReconciliationV1`。它持有脚本锁，在真实库的一次 `batchUpdate` 中提交全部变更；校验失败不落盘。完成后写 `RECONCILE_FULFILLMENT_V1` 事件，重复运行返回 `alreadyApplied`。
5. 删除临时脚本属性，刷新工作台核对正式/TMP进度、包裹与库存。

## 事务内容

- 校验正式 PO 有效、公司项目一致、现有剩余有效白名单为三项各 10；被取消的旧白名单行不得被任何订单引用。
- 整单正式 ORD 绑定正式 PO：写 `PO_ID / Contract_Company_ID / External_Order_No`，明细写 `PO_Line_ID`，不改交付伙伴、联系人、数量、状态和原商务字段。
- 混合历史 ORD：保留正式明细在原 ORD；把指定附带明细移动到清单给出的派生 ORD，复用原 `Order_Line` ID；相应库存流水的 `Ref_Order_ID` 改挂派生单，`Ref_Order_Line_ID`、数量、日期、包裹 ID 不变。
- 每个派生临时单：新建 Active/TEMP 客户 PO，弱参考正式 PO，授权量按归集数量聚合；派生 ORD 保留原交付对象、负责人、项目及履约事实，商务字段设为 `Invoice_Status=Pending`、发票号/预计与实际日期为空、金额 0，表示未结算。
- 错发退回：不新增库存行。把现有 `103_RETURN_IN` 正数量流水关联到原出库，标为 `REVERSAL` 红字来源；原出库追加 `[已冲销]`。原明细需求/已发归零、保留原需并取消，订单取消并留误操作说明，包裹保留审计备注。库存净变动为 0。
- 写 `PO_Change_Log` 的 TMP 创建与最终归集事件，不修改技术请求回执的历史快照。

## 边界

函数只接受清单列出的精确 ID，要求当前数据仍处于迁移前状态。已执行或已被人工改动时停止，不猜测修复。它不会删除或新建库存流水，也不会把配置级 SKU 规格约束加入白名单；当前白名单仍按 `Item_ID` 管理。
