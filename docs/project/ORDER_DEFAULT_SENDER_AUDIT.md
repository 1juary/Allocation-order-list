# 单据方向与默认发货人评估

- 评估日期：2026-12-31
- 代码基线：`e2da028`（`Align detail stock column and auto-expand risky orders`）
- 当前状态：**评估完成，代码与本轮数据均未修改，待实施**
- 触发场景：新建“供应商采购单（`PO_SUPPLIER`）”时，表单显示了“默认发货人”并自动带出一名我司员工。

## 一、结论

只有真正对外发货的两类单据需要订单级“默认发货人”：

1. `SO_FORMAL` 正式客户订单
2. `RD_SAMPLE` 研发寄送需求

其余五类分别是收料、委外收发、内部领料或内部调拨，不应出现“默认发货人”，也不应把员工写入 `Order_Master.Default_Sender_Employee_ID`。当前前端与后端确实存在错误展示和错误保存路径，属于需要修复的业务语义问题；它不会直接改变库存，但会污染订单主表并误导录单人。

## 二、七类单据逐项核对

| 单据类型 | 代码方向 | 实际库存逻辑 | 执行入口 | 默认发货人 |
| --- | --- | --- | --- | --- |
| `SO_FORMAL` 正式客户订单 | `OUTBOUND` | 我司成品出库交付客户 | 发货出库；仅这类与研发寄送进入正式送货单与默认发货人流程 | **需要，必填** |
| `RD_SAMPLE` 研发寄送需求 | `OUTBOUND` | 样品或物料寄给客户、供应商联调 | 发货出库 | **需要，必填** |
| `PO_SUPPLIER` 供应商采购单 | `INBOUND` | 供应商送货，我司按采购单收料入库 | 收料入库 `101_PO_IN` | **不需要** |
| `PO_ADHOC` 自由零采申请 | `INBOUND` | 零采到货直接入库 | 收料入库 `102_FREE_IN` | **不需要** |
| `SUBCONTRACT` 委外加工 | `INBOUND`（仅表示待收回成品） | 我司先向加工商发料，加工后收回成品、余料并核销原料 | 委外管理：发料、收货、退料、损耗 | **不需要订单级默认发货人**；实际发料经办属于执行流水，不应复用对外快递的订单默认发货人 |
| `PRODUCTION` 产线领料单 | `INTERNAL` | 主仓发到产线仓，供生产领用与消耗 | 生产管理 | **不需要** |
| `INTERNAL` 内部领用单 | `INTERNAL` | 内部仓位或个人之间的调拨 | 内部调拨 | **不需要**；表单说明本身已写明不涉及外部快递 |

补充说明：

- `PO_SUPPLIER`、`PO_ADHOC` 的下一步是“到货入库”，不是“默认发货”。如果未来需要减少收货录入量，应另议“默认收货仓”等执行层默认值，不能拿我司员工的默认发货人代替。
- `SUBCONTRACT` 虽然 `ORDER_CATEGORY_META.dir` 标为 `INBOUND`，实际是双向往返业务流程；这个方向字段用于父行“待收”等汇总没有错，但不能据此推导出需要一个统一的外部发货人。
- 当前出库执行抽屉只允许关联 `SO_FORMAL`、`RD_SAMPLE`；收料抽屉只关联 `PO_SUPPLIER`、`PO_ADHOC`；委外加工与生产分别有独立入口。业务执行层本身已经区分方向，问题集中在“新建／编辑单据”弹窗与保存层。

## 三、当前实现发现的问题

### 1. 所有单据类型都渲染默认发货人区块（高优先级）

位置：[src/components/orderModal.js](../../src/components/orderModal.js)

- `renderOrderModalHtml` 对七类单据都输出 `#ord-default-sender`，只在必填星号上区分 `meta.dir === 'OUTBOUND'`。
- 只要 `Employee_Master` 里只有一个启用员工，无论单据类型都会把该员工设为 `defaultSenderId`，于是供应商采购、自由零采、委外、产线领料、内部领用都会出现已选员工及公司、电话、地址预览。
- 多个启用员工时，非出库类型仍显示该区块；没有有效员工时还会提示先建立“物流发货人”，对采购收料场景属于错误引导。
- 实测 mock 数据下七类调用 `renderOrderModalHtml` 都会同时出现 `id="ord-default-sender"`、已选 `EMP-001` 和默认发货人摘要。截图中的 `PO_SUPPLIER` 即由这一规则触发。

### 2. 非出库类型仍会提交并保存默认发货人（高优先级）

涉及位置：

- [src/components/orderModal.js](../../src/components/orderModal.js) 的 `orderPayload`
- [gas/Code.gs](../../gas/Code.gs) 的 `saveOrder_`
- [src/store.js](../../src/store.js) 的本地演示 `saveOrder`

现状：

1. 弹窗提交时无条件携带 `Default_Sender_Employee_ID: (d.Default_Sender_Employee_ID || '').trim()`。
2. GAS 只对 `SO_FORMAL`、`RD_SAMPLE` 强制要求该字段非空；对其他类型如果传入了一个有效员工 ID，会通过有效性校验并写入；只有传入空值时才保存为空。
3. 本地演示模式直接合并 `orderPayload`，没有按类型归一化。
4. 结果是收料或内部单据也可能在 `Order_Master.Default_Sender_Employee_ID` 留下一个看似合法的员工引用，后续统计或复用难以分辨它是否具有业务意义。

### 3. 切换单据类型时不会隐藏或清空已选员工（中优先级）

位置：[src/components/orderModal.js](../../src/components/orderModal.js) 的 `syncDefaultSender` 与 `catSel` 的 `change` 监听。

- 从 `SO_FORMAL`／`RD_SAMPLE` 切换为采购、委外、生产或内部领用时，仅取消必填星号，不隐藏区块、不清空下拉值。
- 从非出库类型切换为出库类型时，如果此前因为“唯一启用员工”被自动带出，该员工会继续作为默认发货人，用户未必意识到这是自动建议值。

### 4. 收料与委外单据的联系人措辞仍是“收件人”（中优先级）

位置：[src/components/orderModal.js](../../src/components/orderModal.js)

- `PO_SUPPLIER`、`SUBCONTRACT` 的联系人标签仍为“收件 / 对接联系人”，按钮为“＋ 新收件人”。
- 快捷新增联系人面板仍显示 `NEW RECIPIENT`、“新收件人姓名”“详细收件地址”。
- 对采购单而言该联系人是供货商对接人，对委外单是加工商对接人，并非我司收件人；地址也不是必须的收件地址。
- `PO_ADHOC`、`PRODUCTION`、`INTERNAL` 已隐藏联系人区块，这部分方向正确。

### 5. 文档与测试仍固化了“始终显示默认发货人”的旧口径（随主问题一并更新）

- [tests/senderInfo.test.mjs](../../tests/senderInfo.test.mjs) 有一条“订单弹窗始终包含默认发货人模块”的断言，与目标规则冲突。
- [tests/fixedWarehouses.test.mjs](../../tests/fixedWarehouses.test.mjs) 只验证了出库类必填与有效员工校验，没有覆盖“非出库类不得保存员工”。
- [PROJECT_STATUS.md](PROJECT_STATUS.md) 仍写“订单弹窗始终有默认发货人模块”。
- [DATABASE_DESIGN.md](../reference/DATABASE_DESIGN.md) 对该列写了“出货类必填”，实施后建议进一步明确为仅 `SO_FORMAL`、`RD_SAMPLE` 可持有值。

## 四、本地 V1.2 数据库副本核查

只读检查文件：[docs/data/20261231_Allocation-order-list-物料追踪_V1.2.xlsx](../data/20261231_Allocation-order-list-物料追踪_V1.2.xlsx)

`Order_Master` 共 47 张有效订单，`Default_Sender_Employee_ID` 分布如下：

| 单据类型 | 订单数 | 已填默认发货人 |
| --- | ---: | ---: |
| `SO_FORMAL` | 11 | 1 |
| `RD_SAMPLE` | 3 | 0 |
| `PO_SUPPLIER` | 11 | 0 |
| `PO_ADHOC` | 0 | 0 |
| `SUBCONTRACT` | 0 | 0 |
| `PRODUCTION` | 13 | 0 |
| `INTERNAL` | 9 | 0 |

核查结论：

- 在这份 V1.2 副本里，只有出库类 `SO_FORMAL` 有 1 张订单填写了默认发货人，非出库类型目前全部为空，**暂不需要为这份副本清理数据**。
- `Employee_Master` 只有 1 名启用员工；这正是新建任意类型单据时都会被自动预选同一个人的直接原因，与截图现象一致。
- V1.2 可能不是最新线上表。实施前仍需只读检查线上 `Order_Master` 是否存在非出库类型的非空值；若存在，只清空这些行的 `Default_Sender_Employee_ID`，不删除订单、不修改明细或库存。

## 五、建议实施方案（尚未执行）

### 统一业务规则

定义唯一白名单：

```text
需要默认发货人的类型 = ['SO_FORMAL', 'RD_SAMPLE']
```

不要再用“单一启用员工自动带入”覆盖非出库类型；不要仅根据 `dir === 'OUTBOUND'` 以外的地方各写一套列表，前端渲染、保存归一化、GAS 校验与测试应保持同一口径。

### 1. 前端建单／编辑弹窗

文件：[src/components/orderModal.js](../../src/components/orderModal.js)

- 只有 `SO_FORMAL`、`RD_SAMPLE` 渲染 `#ord-default-sender`。
- 非出库类型初始不计算 `defaultSenderId`、不展示摘要、不显示预览，也不出现“请先建立物流发货人”的提示。
- 出库类型仍保留：有有效历史默认值时回填；没有历史值时，只有一名启用员工可自动建议；多名时必须选择；没有员工时提示维护档案。
- 当用户把类型从出库切到非出库时，隐藏区块并清空下拉选择，避免旧值继续参与提交。
- `orderPayload` 仅在出库类型写入 `Default_Sender_Employee_ID`；非出库不携带该字段或明确传空字符串。
- 编辑历史非出库单时，即使旧数据里有员工 ID，也不显示该区块；保存时应被归一化为空。

### 2. GAS 保存兜底

文件：[gas/Code.gs](../../gas/Code.gs) 的 `saveOrder_`

建议后端采用“强制归一化”而不是仅报错：

- `outboundDispatch === true`：仍要求必须有有效、启用、未归档的员工 ID，否则拒绝保存。
- 非出库类型：无论旧缓存页面或手工请求是否携带 `Default_Sender_Employee_ID`，写入前一律置为空字符串，避免旧前端上线过渡期产生脏数据。
- 保留现有有效性校验只作用于需要该字段的出库类型。

这样即便用户暂时只更新了前端或只更新了 GAS 中的一端，也不会把员工写进非出库订单。

### 3. 本地演示保存与读取兜底

- [src/store.js](../../src/store.js) 本地 `saveOrder`：与 GAS 相同，非白名单类型保存前清空该字段。
- [src/senderInfo.js](../../src/senderInfo.js) 的聚合读取可考虑只读取白名单类型，防止未来误把收料单传进送货单聚合时带出无意义值。

### 4. 收料类联系人措辞

建议建立按类型文案：

| 类型 | 联系人标签 | 新增按钮 | 新增表单标题 |
| --- | --- | --- | --- |
| `SO_FORMAL`、`RD_SAMPLE` | 收件 / 对接联系人 | ＋ 新收件人 | NEW RECIPIENT / 新收件人 |
| `PO_SUPPLIER` | 供货商对接联系人 | ＋ 新联系人 | NEW CONTACT / 新联系人 |
| `SUBCONTRACT` | 加工商对接联系人 | ＋ 新联系人 | NEW CONTACT / 新联系人 |

日期文案可作为后续小优化：出库显示“计划交付日”，采购与零采显示“期望到货日”，委外显示“期望回货日”，生产与内部领用使用“计划执行日”。此项不影响数据和校验，优先级低于默认发货人修复。

### 5. 测试调整

- 修改 [tests/senderInfo.test.mjs](../../tests/senderInfo.test.mjs)：
  - `SO_FORMAL`、`RD_SAMPLE` 必须有默认发货人模块、必填标记和员工预览。
  - 其余五类均不出现 `#ord-default-sender`，不出现默认选中的员工。
- 为 `orderModal.js` 的类型切换行为增加可测入口或渲染后脚本测试：出库切到非出库后选择被清空。
- 修改 [tests/fixedWarehouses.test.mjs](../../tests/fixedWarehouses.test.mjs)：GAS 非出库类型即使请求里带有效员工 ID，保存结果也必须为空；出库必填与员工失效校验保持通过。
- 增加本地演示保存测试：非出库类型不得持有默认发货人。
- 更新 [PROJECT_STATUS.md](PROJECT_STATUS.md) 与 [DATABASE_DESIGN.md](../reference/DATABASE_DESIGN.md) 的旧口径。
- 实施完成后运行完整 `node --test`，确认原默认发货人、出库带入、打印快照、所有订单类型测试均通过。

## 六、数据清理评估

- V1.2 本地副本：不需要清理。
- 线上表：实施前只读检查 `Order_Master`，条件为 `Default_Sender_Employee_ID` 非空且 `Order_Category` 不属于 `SO_FORMAL`、`RD_SAMPLE`。
- 若线上存在命中行：推荐在确认清单后，用一次性 GAS 维护函数仅把命中行的 `Default_Sender_Employee_ID` 清空，保留 `Our_DRI`、交期、明细、库存、审计与其他字段。
- 截至本文档完成，尚未连接线上数据库，也尚未新增或运行任何清理函数。

## 七、未完成清单

- [ ] 前端仅对 `SO_FORMAL`、`RD_SAMPLE` 渲染默认发货人区块
- [ ] 非出库类型取消“唯一启用员工”自动预选与预览
- [ ] 切换为收料／内部类型时隐藏并清空默认发货人
- [ ] 非出库类型提交时不再携带有效员工 ID
- [ ] GAS `saveOrder_` 对非出库类型强制归一化为空
- [ ] 本地演示 `store.saveOrder` 同步归一化
- [ ] 评估并加固 `defaultSenderForOrders` 的类型过滤
- [ ] 修正供应商采购、委外加工的联系人标签与快捷新增措辞
- [ ] 将“始终显示默认发货人”的旧测试改为七类矩阵测试
- [ ] 增加 GAS 与本地演示的非出库归一化测试
- [ ] 更新 `PROJECT_STATUS.md`、`DATABASE_DESIGN.md` 等旧口径
- [ ] 只读检查线上表是否存在非出库类型脏值；仅在确有命中时设计并运行一次性清理
- [ ] 用户更新并部署 GAS 后，复核线上新建采购单不再显示默认发货人

## 八、验收标准

1. 新建或编辑 `SO_FORMAL`、`RD_SAMPLE`：默认发货人区块存在；必填规则、员工有效性、出库带入与历史包裹快照逻辑保持不变。
2. 新建或编辑 `PO_SUPPLIER`、`PO_ADHOC`、`SUBCONTRACT`、`PRODUCTION`、`INTERNAL`：页面完全不出现默认发货人；只有一名启用员工时也不出现；保存后的 `Default_Sender_Employee_ID` 必须为空。
3. 非出库类型即使通过旧页面或直接请求携带有效员工 ID，GAS 保存结果仍为空且不会报“默认发货人无效”之类的无关错误。
4. 供应商采购显示“供货商对接联系人”，委外加工显示“加工商对接联系人”；出库类仍显示收件人。
5. 不改变任何订单的方向、库存执行规则、收料／发货数量校验、默认日期建议或其他字段。

## 九、明确不在本次方案内的内容

- 不新增“默认收货人”或“默认收货仓”字段；实际收料仓位与经办继续在收料入库执行时选择并留痕。
- 不为委外订单保存统一“默认发货人”；实际委外发料如未来需要登记经办人，应在委外执行流水层单独设计。
- 不在本次修复中改动线上库存或迁移历史流水。
