# GAS 业务运行代码与数据库操作代码

仓库从 GAS 5.0 起把线上服务与人工维护脚本分开。两者可以共享常量，但部署位置和执行入口不同。

## 文件边界

| 文件 | 内容 | 怎样使用 |
|---|---|---|
| `gas/Code.gs` | `doGet/doPost`、身份验证、订单/库存/客户 PO 等业务动作、幂等请求回执、业务查询 | 只把这个文件放入生产 Web App 的 Apps Script 项目并发布版本 |
| `gas/appsscript.json` | Web App 清单和权限 | 与运行时一起使用 |
| `gas/ops/DatabaseOps.gs` | `migrateAllocation31…50`、`setupSheetsManually`、`initSchema_`、`configureAllocationPhotos` | 只在维护用 Apps Script 项目中手工运行，不放入生产 Web App |
| `gas/ops/` 后续脚本 | 历史客户 PO 回填、重复单据作废、库存更正等一次性操作 | 每个脚本先只读预览，再显式 apply；单独评审、备份、执行 |

`DatabaseOps.gs` 会调用运行时中的 `TABLES`、数据库辅助函数和锁，所以维护项目至少同时包含 `Code.gs` 与对应运维脚本；不能把运维脚本单独放进一个空项目后直接运行。它不新增 HTTP 路由，也不应再被 `doPost` 调用。

## 为什么移除 Web 端建表入口

此前 `doPost` 可以接收 `initSchema`。这使一个普通业务 API 请求拥有建表、写表头和预填仓位的数据库维护能力，权限边界过大。现在：

- `initSchema` 不再属于允许的 Web action，调用返回 `UNKNOWN_ACTION`。
- 建表、升级表头、迁移和照片目录配置只能由有脚本编辑权限的维护人从 Apps Script 编辑器运行。
- 生产运行时源码不再定义 `migrateAllocation…`、`setupSheetsManually`、`initSchema_` 或 `configureAllocationPhotos`。
- 日常业务仍可自动维护自身必要的技术表，例如首次写入建立隐藏的 `Write_Receipts`、新增料号时修复旧版库存公式视图；这些是运行时数据完整性，不是人工迁移入口。

## 新工作簿或升级表结构

1. 复制生产 Apps Script 和受控工作簿到维护环境，或建立单独的维护项目并指向测试工作簿的 `SPREADSHEET_ID`。
2. 在维护项目放置 `gas/Code.gs` 和 `gas/ops/DatabaseOps.gs`，配置相同的脚本属性，但不要发布为 Web App。
3. 在编辑器运行需要的函数，例如 `migrateAllocation50`。不要把迁移函数写进 `writeActions` 或前端按钮。
4. 核对新表、列、日志和测试副本业务结果，备份并获准后再对生产运行。
5. 生产 Web App 只更新 `Code.gs` 后发布新版本；它不需要包含 `DatabaseOps.gs`。

## 一次性数据脚本的约定

- 文件名和入口函数带明确目的及版本，例如 `customerPoLegacyBackfill_1`，不占用通用业务 action 名称。
- 执行分两个显式步骤：`dryRun` 只读输出拟新增/修改/作废清单与前后库存；`apply` 才创建锁、记录日志并批量写入。
- 相同脚本重复运行必须幂等；发现部分完成、未知业务状态、已被其他操作修改时停止并报告，不猜测修复。
- 业务台账优先保留审计链：错误出库用红字冲销和作废状态，不直接删除原始库存流水、原包裹或请求回执。
- 回填产生的每个 PO、明细和转移动作写入 `PO_Change_Log`；迁移前备份、迁移后按物料核对数量与库存。
- 真实客户、内部料号和业务清单放在受控内部文档或工作簿，不提交到公开页面仓库。

## 回归约束

`tests/gasSeparation.test.mjs` 检查业务源码不含人工建表/迁移/照片配置函数，`initSchema` 请求被拒绝，并验证维护脚本可在包含运行时依赖的维护环境中加载。迁移函数自身的测试同时加载两份源码。
