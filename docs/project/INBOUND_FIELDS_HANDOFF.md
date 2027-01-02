# 来料字段改造交接 · 2027-01-02

> **本地 5.5 / 5.6 更新**　见 [统一库存核算与部署说明](STOCK_MODEL_55.md) 与 [订单配置要求与预留 5.6](ORDER_RESERVATIONS_56.md)。本地已完成按配置/来源/批次分仓核算（5.5）、销售/样品订单配置要求与动态预留（5.6 / P1-03）、同料同批配置转换（P1-04 / `403_CONFIG_CONVERT`），并清理了 `gas/Code.gs` 中过时的 5.0–5.4 迁移与 V1 一次性脚本；`node --test --test-isolation=none` 288 项全部通过。GAS 和前端（`app.js?v=reserve56`）尚未发布，以下早期进度及操作记录按当时版本保留。


本文件供后续维护 agent 接续工作。长期业务台账仍见 [LOT_SPEC_AUDIT.md](LOT_SPEC_AUDIT.md)；本轮实现、用户决策、线上状态和剩余风险以本文件汇总为准。生产备份含真实业务资料，只保存在本地忽略目录，不进入 Git，不在本文抄录人员、客户、供应商或流水明细。

## 当前状态先看这里

| 项目 | 当前状态 |
|---|---|
| 前端 | GitHub Pages 已发布并核对 `app.js?v=lot62`；最新提交 `3971438`。 |
| 本地 GAS 源码 | `gas/Code.gs` 声明 `SCHEMA_VERSION='5.4'`；包含来料字段、旧规格写入拦截、配置字段＋多参数批量保存。最后修改 GAS 的提交为 `a4ffd52`。 |
| 线上 GAS | 由维护人手工更新。V1.5 备份已包含 5.4 追加列，并存在通过新语义保存的 ITM-013 配置，证明线上至少已部署支持该批保存的版本。是否已发布 `a4ffd52` 的“停用旧字段后换字段”小修复，助手未读取线上脚本，下一位需先确认或让维护人再发布最新 `Code.gs`。 |
| 数据库 | 五张目录表来自 5.3；5.4 只在三张原表尾部追加列，不新增第六张表、不改历史流水。V1.5 已具备最新表头，正常接手无需再迁移。 |
| 真实入库验证 | V1.5 中 `Lot_Master`、`Lot_Ledger_Link` 为空；线上只完成了料号设置，尚未见真实结构化入库。完整入库、出库、调拨、生产、正式发货是本地演示 store/Chromium 验证，不应当表述成线上已发生。 |
| 自动验证 | `node --test --test-isolation=none`：285 项通过。两个浏览器脚本在 1440/390 通过。 |

## 本地备份与工作底稿

- 线上快照：`docs/data/20270102_Allocation-order-list-物料追踪_V1.5.xlsx`，目录被 `.gitignore` 忽略。SHA-256：`0f8446566855958acbda9e98f8da67286c917aa2c04281c661b99ece9c66de85`。只读核对，不改备份。
- 更早的 V1.3、V1.4 也在 `docs/data/`；V1.4 是五张目录表刚创建时。V1.5 已证实：ITM-013 有一条启用策略、同一配置字段的两条参数、一个已批准启用的供应商来源；来源指向现有供应商档案，`Manufacturer`、`Vendor_Part` 为空是合法选填状态。
- `.local/历史LotSpec盘点视图_20270102.xlsx`：按料号与旧标签盘点、137 条流水证据。
- `.local/历史批次新分类人工映射表_20270102.xlsx`：早期八类人工映射探索稿，已被最终“配置/来源/批次/入库备注”模型部分取代，仅作历史证据，不是线上导入模板。
- `.local/`、`docs/data/`、`.pptqa/`、历史 `doc/` 均未跟踪；不要为了“干净工作区”把它们加入 Git。

## 用户确认的业务方向

1. 所有物料具有固定的来料字段，在料号管理中按料号启用，默认全部启用，选中值默认为空。
2. 配置是同一物料的微变体，可复原，空值表示无配置。一个料号只定义一个配置字段名称，例如“MIPI地址”；该字段下可增加多条参数值，例如两个地址方案。入库时字段标题显示配置字段名，选项只显示参数值，每次具体入库行只选一个。
3. 来源是供应商档案。一个料号可以预设多个批准来源；每次具体入库行只选一个实际来源。
4. 供应商批次在入库时从已有批次选择，也允许仓库当场登记新批次。新批次记录真实供方批号、来源，并可记录供应商生产日期或送货日期，日期类型为 `PRODUCTION` / `DELIVERY`。它与入库日期分开。
5. 入库备注是真正自由文本。它只说明本次入库，不决定配置、来源、批次或库存分组。
6. 旧 `Lot_Spec_Tag` 最终要降级为历史备注，不再作为库存分类；真正结构分类使用新字段。**降级和旧库存迁入“历史未分类库存池”尚未实施。**
7. 全部关联业务不再允许手选或手写旧规格新值。旧库存扣减仍暂时需要选择已有旧库存记录，因为旧标签尚未从库存引擎解除。

## GAS 5.4 数据模型

GAS 5.3 建立的五表：`Item_Lot_Policy`、`Item_Variant`、`Item_Approved_Source`、`Lot_Master`、`Lot_Ledger_Link`。5.4 在原表尾部追加：

|表|追加列|
|---|---|
|Item_Lot_Policy|`Variant_Enabled`、`Source_Enabled`、`Lot_Enabled`、`Note_Enabled`。策略不存在按默认全开；`Enabled` 是整料号总开关。|
|Lot_Master|`Vendor_Date`、`Vendor_Date_Type`。|
|Lot_Ledger_Link|`Source_ID`，支持只选来源未选批次时直接记录来源。|

当前列语义：

- `Item_Variant.Name` = 料号级配置字段名称；`Item_Variant.Parameter` = 该字段下的具体参数值。两条同字段参数共享 Name，各有唯一 `Variant_ID`，入库 Link 引用具体 Variant_ID。新字段标题语义使用 `variants` 批量动作一次建一组参数；单条 `variant` 编辑也使用相同语义。
- `Item_Approved_Source`：`Partner_ID` 指向供应商档案；`Manufacturer`、`Vendor_Part` 是可选补充；只有 `Approval=APPROVED`、`Enabled=TRUE` 出现在收料来源下拉。
- `Lot_Master.Source_ID` 是内部来源键，`Vendor_Lot` 是供方批号，`Vendor_Date/Type` 是供应商日期。
- `Lot_Ledger_Link` 记录 `Ledger_ID / Item_ID / Variant_ID / Source_ID / Lot_ID / Qty / Original_Tag`。`Original_Tag` 对新结构化入库保存自由入库备注；`Quality` 暂留空，未做质量工作流。

## GAS 接口与保护

- `migrateAllocation53`：5.3 创建五表、保护、固定表头；`migrateAllocation54`：只追加上述列并核对保护，幂等。`initSchema_` 对新工作簿顺序调用两者。旧线上已完成时勿重跑初始化。
- `saveLotCatalog` 的 `policy / variant / variants / source` 为现行目录动作。`variants` 负载为 `{Name: 配置字段名, Options:[参数值…]}`；整批校验设计者权限、单字段约束、空、长度、组合重复，原子保存。
- `Item_Lot_Policy.Created_At` 等审计字段由 upsert 维护；`LOT_TEST_OPEN=TRUE` 可临时免密人工测试，正式仍用 `LOT_KEY_<Employee_ID>`、`LOT_ADMIN_IDS`、`LOT_WAREHOUSE_IDS`；勿在生产长期开开放模式。
- `recordInbound_` 对标记 `Structured_Receipt=true` 的新客户端校验策略开关、选项归属、批准来源、批次与日期，并把实际配置/来源/批次写入 Link。新结构化入库把旧 `Inventory_Ledger.Lot_Spec_Tag` 写空，因此备注不再成为旧扣库键；没有该标记的旧客户端仍兼容旧标签。
- 后端写守卫：新订单手填 `Order_Line.Spec_Variant` 被拒绝，历史明细保留原值只读；改流水元数据只能改 `Source_Channel/Notes`，不能改旧标签或保管人；组装完工、生产完工提交非空旧产出标签被拒绝。
- 注意技术债：`planLotCatalog` 仍保留 5.3 的 `lot` 事后登记和 `voidLink` 后端分支，前端已无入口；直接 API 仍有旧能力。若要把“只能在入库写入”提升成后端硬约束，应下轮评估移除或管理员迁移专用。`401_ADJUST` 直接 API 仍可写非空旧标签做盘盈，前端已限制为现有记录或空；这是另一个可加固点。

## 前端入口与交互

- **料号管理**：列表行不再有独立“来料配置”。单项物料抽屉操作分为“库存操作”（收料/发货/组装/调拨盘点）和“主数据”（编辑物料/BOM）。来料配置只从编辑物料/BOM 的“设置来料字段与选项”进入。
- **配置弹窗** `src/components/lotCatalog.js`：顶部三步流程“1 责任与字段 → 2 配置选项 → 3 来源选项”，带当前步骤说明和经办确认；字段开关为说明卡片；配置页一个字段名称＋可增删参数行；来源页每次新增一家供应商来源，可重复新增多家。已下线旧入库后登记页签及其 UI 说明。
- **收料入库** `src/inboundAttributes.js`：逐行按策略显示“配置字段名（值取自定义参数）”“来源（供应商）”“供应商批次（含新登记日期）”；入库备注仍由行内 `.pi-tag` 自由输入。批次选择“登记新的供应商批次”时显示批号、日期类型、供应商日期。草稿保存这些结构化字段。
- **扣减控件** `src/stockLots.js`：出库、组装、调拨、委外发料的原生下拉只列目标仓位正库存的现有历史记录；不再提供 `data-suggest=tag` 自由输入或历史联想。盘点盘盈可写空记录。
- **订单**：移除 `.ol-spec`、规格快捷按钮和自由输入；历史 `Spec_Variant` 只读展示。CSS 列数随之调整。本地 store 与 GAS 都拒绝新增/改写旧规格。
- **生产/组装产出**：移除旧标签输入；生产领退料仍为旧库存记录分配数量。
- **流水改备注** `openEditLedgerMetaModal`：只可编辑来源渠道、说明文字；旧标签/领用人只读不可改。
- **供应商显示修复**：V1.5 显示 UUID 的原因是来源下拉只拼可选 `Manufacturer/Vendor_Part`，两者为空回退 `Source_ID`。现在优先 `Partner_Master.Partner_Name`，有补充字段再追加；档案缺失显示“未知供应商（PRT-xxx）”，任何情况不再用内部 Source_ID 当名称。配置列表也查完整档案。
- **显示层审计**：员工、联系人、物料、配置、批次、订单与包裹控件未见同类“名称存在却显示内部 UUID”；业务料号/订单号/包裹短号等可识别编号保留。

## 验证命令与覆盖

```powershell
node --test --test-isolation=none
$env:NODE_PATH="$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules"
node tests/lotCatalog.browser.cjs
node tests/legacyTagWriteGuards.browser.cjs
```

- `tests/inboundFields.test.mjs`：GAS 表结构、入料校验、新批次、独立日期、备注、拒绝矩阵、供应商显示兜底。
- `tests/lotCatalog.test.mjs`：配置字段/参数语义、批量原子保存、重复、权限、旧字段停用更换、迁移。
- `tests/legacyTagWriteGuards.test.mjs`：订单旧规格只读、受控扣减下拉、改备注后端保护、产出旧标签拒绝。
- `tests/inboundLifecycle.test.mjs`：本地演示全链路。原材料入库20 → 直接出库2 → 调拨3至实验室 → 生产领4、完工产出成品2 → 正式订单发2。原材料最终主仓11＋实验室3＝14，成品清零，生产单和正式单完成，原始入库 Link 与备注未被覆盖。
- 两个 `.browser.cjs`：真实页面离线演示，1440/390。`lotCatalog.browser.cjs` 覆盖配置、来源、收料；`legacyTagWriteGuards.browser.cjs` 覆盖旧写入入口关闭。

## 最重要的未完成项（接续优先级）

1. **先确认真实线上 GAS 版本**：V1.5 已证明新目录/真实配置保存成功，但发布部署是否等于本地最新 `a4ffd52` 未知。前端 `lot62` 已在线。
2. **真正库存维度尚未切换**：结构化字段当前只进入 Link；出库、调拨、生产、委外、借还和订单可用量仍按料号＋仓位＋旧标签引擎。没有按 Variant/Source/Lot 的实时余额、预留、FIFO/分配或报告。不要对用户宣称“配置级库存管控已完成”。
3. **旧 `Lot_Spec_Tag` 尚未降级**：历史库存仍按旧文本桶扣减；现有 13/4 两桶和新结构化库存可能并存。下一步需同步修改 `src/model.js/search.js/transfer.js/production.js/shipping.js/subcontract.js/store.js` 与 GAS `appendDbLedgerRows_/checkShipment/planProduction/planSubcontract` 等，不再以旧标签作库存键，并建立历史未分类池、对账和回退演练。
4. **入库配置尚只在 Link**：物料抽屉/流水详情目前仍主要展示旧库存记录，未把 Link 的当前配置、来源、批号、日期、自由备注整合到库存余额和可读详情。新收料备注可在 Link.Original_Tag 核对，但常规总览不显示它作为配置余额。
5. **配置可复原转换未做**：需要同料号、同来源批次内从旧 Variant 到新 Variant 的成组转换凭证，保留原批次来源、操作/复核/原因，当前余额与历史变动分开。
6. **质量及 P1-03/P1-04/P2**：Quality 仍空；订单不读取新配置；设计换版/新料号/BOM、历史映射、期初迁移、对账回退均未实施。旧 audit 台账中 P0/P1/P2 状态以外部分仍有效。
7. **技术债**：移除后端 legacy `saveLotCatalog` lot/void 分支与 GAS 401 非空标签直写；统一结构后做库存权限保护。

## 关键提交（由早到晚）

`540e2f0` 结构化入库采集；`87c6f5c` 本地全链路仿真；`cba940f` 去掉独立来料操作并重整抽屉；`ee70fb5` 三步指引；`5d0fa28` 关闭旧规格手写入口；`69c5437` 初次批量配置文本；`eb43c9e`/`a4ffd52` 配置字段名＋参数行及停用更换；`eb44ba6` 来源显示修复；`3971438` 显示层内部 ID 兜底与最终 lot62。以 `git log` 为准。

