# Allocation Workbench｜物料追踪与客户关系工作台

面向 **PM 兼职仓库管理与客户关系追踪** 的工业级轻量化工作台。采用与 `Personal PM Workbench` 统一的「暖纸墨黑 + 工业信号黄」家族设计语言，基于零构建静态前端（GitHub Pages）+ Google Apps Script（GAS）+ Google Sheets 轻量化 SAP MM/SD/PP 模型（11 张底层数据表 + 2 张只读自动视图）。

## 委外加工（2.2）

支持供应商代管库存、按单发料、分批收货核销、退料与损耗。部署和操作见 [数据库设计第六节](docs/DATABASE_DESIGN.md)。

## 核心功能与交互特性

1. **全局动态项目胶囊（Scope Pills）与 `Ctrl+K` 命令面板**：
   - 顶部工具栏自动根据当前加载数据提取项目胶囊，一键切换全站 KPI、脉搏图、库存、单据与流水的项目视角。
   - 按 `Ctrl+K` / `⌘K` 秒搜任意快递单号、规范料号、别名、组装批次号、客户联系人或快捷动作。
2. **总览驾驶舱 & Allocation Pulse Deck（物料脉搏轨道图）**：
   - 5 枚紧凑工业指标卡（含赤陶红安全库存预警框与订单完结进度）。
   - 交互式 SVG 多轨道时间轴直观呈现近期「来料入库 · 组装完工 · 客户发货 · 内部调拨」脉搏节点，点击任意节点直达溯源抽屉。
   - 支持「卡片矩阵 / 高密度表格」双视图切换的重点物料实时库存看板（按 `主仓库 / 实验室 / 个人保管` 筛选）。
3. **双抽屉协同（右侧溯源检视抽屉 + 快捷出入库组装抽屉）**：
   - **检视抽屉（Inspector Drawer）**：点击任意物料、单据、客户、包裹或组装批次，滑出完整正反向溯源链（一票多料装箱单、组装耗料↔成品对应树、订单历次分批交付记录）。
   - **操作抽屉（Action Drawer）**：涵盖 `101/102/103` 收料入库、`201` 发货出库（带无源直发防呆自动补录）、`301+302` 按 BOM 一键组装加工、`202/401` 内部调拨与盘点。
4. **需求与订单中心（6 类单据动态防呆表单）**：
   - 区分 `SO_FORMAL`（正式客户订单）、`RD_SAMPLE`（研发寄送需求）、`PO_SUPPLIER`（供应商正式采购单）、`PO_ADHOC`（零星/电商自由采购）、`SUBCONTRACT`（委外加工）与 `INTERNAL`（内部领用），新建表单按类型自动显隐字段并切换必填校验。
5. **客户与伙伴 CRM + 料号与 BOM 主数据**：
   - 一键复制常用收件地址、查看往来单据与历史包裹；新增料号内置启用态 `Item_Name` 重名防呆检查。

---

## 数据库设计原则与表结构字典

底层 Google Sheets 采用轻量化 **SAP MM/SD/PP 模型**（11 张底层数据表 + 2 张只读自动视图）：
- **单据与流水解耦**：`Order_Master / Order_Line` 管需求、合同与回款；`Shipment_Header / Inventory_Ledger` 管实际物流与库存变动。
- **流水只追加、不覆盖**：所有出入库、组装、调拨与盘点均以带 `Movement_Type` 的流水行追加，实时库存由流水聚合得出。
- **标准料号与微变体分离**：`Item_Master` 管规范料号与别名，配置/工艺微变体通过 `Lot_Spec_Tag` 承载。

完整的 **字段字典、业务边界表与脱敏样例数据** 请见：[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)。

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

### 2. 本地预览、单元验证或发布 GitHub Pages
- **本地预览**：在仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，访问 `http://127.0.0.1:8000/`（未连接 GAS 时默认运行纯抽象脱敏测试数据集）。
- **运行自动化测试**：`node --test tests/*.test.mjs`
- **GitHub Pages**：推送到 GitHub 后，在 `Settings -> Pages` 选择 `main` 分支与 `/(root)` 即可免构建发布。
