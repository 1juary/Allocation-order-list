# Allocation Workbench｜物料追踪与客户关系工作台

面向 **PM 兼职仓库管理与客户关系追踪** 的轻量化工作台。沿用零构建静态前端（GitHub Pages）+ Google Apps Script（GAS）+ Google Sheets 底层数据库架构，基于轻量化 SAP MM/SD/PP 模型（9 张底层数据表 + 2 张只读自动视图）。

## 核心功能模块
1. **总览驾驶舱（Dashboard）**：安全库存预警、待发货需求、在途采购、待回款金额 KPI，以及按 `主仓库 / 实验室 / 个人保管` 筛选的重点物料实时库存看板。
2. **快捷出入库与组装抽屉（Quick Action Drawer）**：
   - **收料入库**：支持 `101_PO_IN` 采购入库、`102_FREE_IN` 淘宝零采/免费送样、`103_RETURN_IN` 客户退回。
   - **发货出库**：选择待发需求/正式订单自动带出收件人、地址与待发数量；支持 **无源直发防呆**（自动先补录 `102` 再扣减 `201`，避免负库存）。
   - **一键组装加工**：选择成品自动从 `BOM_Recipe` 拉出消耗散料清单并允许现场微调，自动成对写入同一 `Assembly_Batch_ID` 的 `301` 耗料与 `302` 成品入库流水。
   - **内部调拨与盘点**：支持 `202_INTERNAL_MOVE`（记录物料转交实验室或个人）与 `401_ADJUST` 盘点修正。
3. **需求与订单中心（Orders & Requests）**：分 Tab 管理 `研发寄送需求`、`正式客户订单（Bolt/Cascade）`、`供应商采购单`、`内部领用`，支持进度条与开票/回款追踪。
4. **客户与伙伴 CRM（Partners & Contacts）**：统一管理客户、供应商与双向伙伴（如大禾、爱芯），沉淀高频收件地址簿与往来统计。
5. **全链路追溯流水 & 主数据**：按顺丰单号、料号、微变体标签（`0x6c`）或组装批次号（`ASSY-...`）秒查前因后果。

## 数据库设计原则与表结构字典

底层 Google Sheets 采用轻量化 **SAP MM/SD/PP 模型**（9 张底层数据表 + 2 张只读自动视图），核心原则如下：
- **单据与流水解耦**：`Order_Master / Order_Line` 管需求、合同与回款；`Shipment_Header / Inventory_Ledger` 管实际物流与库存变动。
- **流水只追加、不覆盖**：所有出入库、组装、调拨与盘点均以带 `Movement_Type` 的流水行追加，实时库存由流水聚合得出。
- **标准料号与微变体分离**：`Item_Master` 管规范料号与别名，研发期微变体（`0x6c`、`未AA`、`182°鱼眼`）通过 `Lot_Spec_Tag` 承载。
- **统一审计与乐观锁**：核心主表均带 `Created_At / Updated_At / Record_Version / Is_Archived`。

完整的 **9 张表 + 2 张视图字段规范、枚举定义与默认样例数据** 请见：[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)。

---

## 快速上线步骤（接通你的 Google Sheet）

### 1. 部署 Google Apps Script 后端
1. 打开 [Google Apps Script](https://script.google.com/)，点击 **新建项目**，命名为 `Allocation Workbench`。
2. 将本仓库 [`gas/Code.gs`](gas/Code.gs) 全文复制到 `代码.gs` 并保存。
3. 在「项目设置」中勾选 **在编辑器中显示 appsscript.json 清单文件**，将 [`gas/appsscript.json`](gas/appsscript.json) 全文复制进去并保存。
4. 在「项目设置 -> 脚本属性」中添加两项：
   - `SPREADSHEET_ID`：你的 Google Sheets 表格 ID（网址 `/d/` 与 `/edit` 之间的字符串）
   - `API_TOKEN`：自定义随机密钥（例如在终端执行 `python -c "import secrets; print(secrets.token_hex(16))"`）
5. 点击 **部署 -> 新建部署 -> Web 应用**：
   - 执行身份：**我**
   - 谁可以访问：**任何人**
   - 授权并复制生成的 `/exec` 网址。

### 2. 初始化 9 张表 + 2 张只读视图
- 方式 A：在 Apps Script 编辑器顶部函数下拉框选择 `setupSheetsManually` 并点击运行。
- 方式 B：打开前端页面，点击右上角 **连接配置**，填入表格 ID、GAS `/exec` 地址与 Token，点击 **一键初始化 9 表 + 2 视图**。

### 3. 本地预览或发布到 GitHub Pages
- **本地预览**：在仓库根目录运行：
  ```powershell
  python -m http.server 8000 --bind 127.0.0.1
  ```
  浏览器打开 `http://127.0.0.1:8000/` 即可体验（默认进入内置真实样本的**本地演示模式**，配置 GAS 后自动切换为实时双向同步）。
- **GitHub Pages**：推送到 GitHub 仓库后，在 `Settings -> Pages` 选择 `main` 分支与 `/(root)` 即可免构建发布。
