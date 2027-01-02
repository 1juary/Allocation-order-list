/**
 * 纯抽象脱敏演示数据集（Local Demo Mode）
 * 完全不包含任何内部真实项目代号、客户公司名、姓名、电话、地址或真实快递单号。
 * 完整覆盖：成品/半成品/散料/开发板、BOM 配方、5 类单据、一票多料、组装批次与内部调拨。
 */
export function createMockData() {
  return {
    Customer_PO: [
      { PO_ID: 'CPO-001', Company_ID: 'PRT-001', PO_Type: 'FORMAL', PO_No: 'PO-X-20261201', Project_ID: 'Project-Alpha', Reference_PO_ID: '', Resolved_PO_ID: '', Status: 'Active', Purpose_Background: '客户 X DVT 阶段终端整机正式采购', Attachment_URL: '', Record_Version: 1, Is_Archived: false },
      { PO_ID: 'CPO-002', Company_ID: 'PRT-001', PO_Type: 'FORMAL', PO_No: 'PO-X-20261220', Project_ID: 'Project-Alpha', Reference_PO_ID: '', Resolved_PO_ID: '', Status: 'Active', Purpose_Background: '客户 X 下一批终端整机与接口板', Attachment_URL: '', Record_Version: 1, Is_Archived: false },
      { PO_ID: 'CPO-003', Company_ID: 'PRT-001', PO_Type: 'TEMP', PO_No: 'TMP-2612-01', Project_ID: 'Project-Alpha', Reference_PO_ID: 'CPO-002', Resolved_PO_ID: '', Status: 'Active', Purpose_Background: '客户口头追加，等待补签正式合同号', Attachment_URL: '', Record_Version: 1, Is_Archived: false }
    ],
    Customer_PO_Line: [
      { PO_Line_ID: 'CPL-001', PO_ID: 'CPO-001', Item_ID: 'ITM-001', Ordered_Qty: 8, Planned_Date: '2026-12-10', Line_Status: 'Active', Notes: '已按正式单交付' },
      { PO_Line_ID: 'CPL-002', PO_ID: 'CPO-002', Item_ID: 'ITM-001', Ordered_Qty: 12, Planned_Date: '2027-01-15', Line_Status: 'Active', Notes: '首批整机' },
      { PO_Line_ID: 'CPL-003', PO_ID: 'CPO-002', Item_ID: 'ITM-003', Ordered_Qty: 6, Planned_Date: '2027-01-15', Line_Status: 'Active', Notes: '随整机配套' },
      { PO_Line_ID: 'CPL-004', PO_ID: 'CPO-003', Item_ID: 'ITM-003', Ordered_Qty: 5, Planned_Date: '2027-01-10', Line_Status: 'Active', Notes: '口头增料，待补签' }
    ],
    PO_Change_Log: [],
    Item_Master: [
      {
        Item_ID: 'ITM-001', Drawing_Number: '', Item_Name: '物料 A · 智能终端整机（组装成品）',
        Alias_Names: '终端整机 / 成品 A', Item_Type: 'FG', Unit: '套',
        Project_Code: 'Project-Alpha', Is_Key_Focus: true, Safety_Stock: 5, Status: 'Active',
        Notes: '由核心传感模组 + 接口主控板 + 结构外壳组装', Record_Version: 1
      },
      {
        Item_ID: 'ITM-002', Drawing_Number: 'PN-MOD-101', Item_Name: '物料 B · 核心传感模组',
        Alias_Names: '传感板 / PN-MOD-102', Item_Type: 'SEMI', Unit: 'pcs',
        Project_Code: 'Project-Alpha / Project-Beta', Is_Key_Focus: true, Safety_Stock: 10, Status: 'Active',
        Notes: '跨项目共用核心模组，按 Addr-A / Addr-B 区分配置批次', Record_Version: 1
      },
      {
        Item_ID: 'ITM-003', Drawing_Number: 'PN-SER-201', Item_Name: '物料 C · 接口主控板 V2',
        Alias_Names: '主控转接板 / Serializer-V2', Item_Type: 'SEMI', Unit: 'pcs',
        Project_Code: 'Project-Alpha', Is_Key_Focus: true, Safety_Stock: 8, Status: 'Active',
        Notes: '区分标准固件与低功耗批次', Record_Version: 1
      },
      {
        Item_ID: 'ITM-004', Drawing_Number: 'PN-OPT-301', Item_Name: '物料 D · 光学采集子板',
        Alias_Names: '光学模组 D', Item_Type: 'SEMI', Unit: 'pcs',
        Project_Code: 'Project-Beta', Is_Key_Focus: true, Safety_Stock: 8, Status: 'Active',
        Notes: '区分已校准 / 未校准批次', Record_Version: 1
      },
      {
        Item_ID: 'ITM-005', Drawing_Number: 'PN-CON-001', Item_Name: '物料 E · 工业连接器端子',
        Alias_Names: '高速连接器', Item_Type: 'RAW', Unit: 'pcs',
        Project_Code: 'Common', Is_Key_Focus: true, Safety_Stock: 20, Status: 'Active',
        Notes: '整机组装通用标准件', Record_Version: 1
      },
      {
        Item_ID: 'ITM-006', Drawing_Number: '', Item_Name: '物料 F · 3D 打样结构外壳',
        Alias_Names: '临时外壳', Item_Type: 'RAW', Unit: 'pcs',
        Project_Code: 'Project-Alpha', Is_Key_Focus: false, Safety_Stock: 5, Status: 'Active',
        Notes: '无正式料号，电商/打样自由采购临时物料', Record_Version: 1
      }
    ],
    Employee_Master: [
      { Employee_ID: 'EMP-001', Employee_Name: '物流示例员', Department: '制造部', Company: '示例制造有限公司', Phone: '13800000000', Sender_Address: '示例市物流园 1 号', Status: 'Active', Is_Archived: false, Record_Version: 1 }
    ],
    Partner_Master: [
      { Partner_ID: 'PRT-001', Partner_Name: '客户 X（装备制造）', Partner_Type: 'Customer', Category: '整机客户', Our_Account_DRI: '张经理', Notes: '核心正式订单客户，偶有样机退回调测', Record_Version: 1 },
      { Partner_ID: 'PRT-002', Partner_Name: '供应商 Y（精密电子）', Partner_Type: 'Both', Category: '核心模组代工厂', Our_Account_DRI: '李工', Notes: '供货传感模组与主控板，同时接收我司联调样件', Record_Version: 1 },
      { Partner_ID: 'PRT-003', Partner_Name: '伙伴 Z（方案联调方）', Partner_Type: 'Supplier', Category: '研发方案供应商', Our_Account_DRI: '陈工', Notes: '双向研发物料往来（提供免费样板并接收联调模组）', Record_Version: 1 },
      { Partner_ID: 'PRT-004', Partner_Name: '电商 / 自由零采渠道', Partner_Type: 'Supplier', Category: '电商打样', Our_Account_DRI: '王工', Notes: '结构打样件、线材与研发辅料自由采购', Record_Version: 1 },
      { Partner_ID: 'PRT-005', Partner_Name: '内部测试实验室', Partner_Type: 'Internal_Loc', Category: '内部库位', Our_Account_DRI: '赵工', Notes: '内部联调与留样保管库位', Record_Version: 1 }
    ],
    Contact_Master: [
      { Contact_ID: 'CNT-001', Partner_ID: 'PRT-001', Contact_Name: '周工', Role_Title: '客户 X-硬件研发', Phone: '13800001001', Shipping_Address: '示例市高新区创新大道 100 号 A 座 501', Is_Default: true, Notes: '整机交付默认收件人', Record_Version: 1 },
      { Contact_ID: 'CNT-002', Partner_ID: 'PRT-002', Contact_Name: '吴主管', Role_Title: '供应商 Y-收发室', Phone: '13800001002', Shipping_Address: '示例市工业园精密路 88 号 2 号厂房', Is_Default: true, Notes: '来料与返修对接', Record_Version: 1 },
      { Contact_ID: 'CNT-003', Partner_ID: 'PRT-003', Contact_Name: '郑工', Role_Title: '伙伴 Z-系统组', Phone: '13800001003', Shipping_Address: '示例市软件园研发中心 C 栋 9 层', Is_Default: true, Notes: '研发样件联调收件', Record_Version: 1 }
    ],
    BOM_Recipe: [
      { Recipe_ID: 'BOM-001', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-002', Qty_Per_Unit: 1, Is_Optional: false, Notes: '默认选用 Addr-A 配置' },
      { Recipe_ID: 'BOM-002', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-003', Qty_Per_Unit: 1, Is_Optional: false, Notes: '标准固件 V2' },
      { Recipe_ID: 'BOM-003', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-005', Qty_Per_Unit: 1, Is_Optional: false, Notes: '工业连接器端子' },
      { Recipe_ID: 'BOM-004', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-006', Qty_Per_Unit: 1, Is_Optional: true, Notes: '3D 打样结构外壳' }
    ],
    Order_Master: [
      {
        Order_ID: 'ORD-202612-001', Order_Category: 'SO_FORMAL', Project_ID: 'Project-Alpha',
        Partner_ID: 'PRT-001', Contact_ID: 'CNT-001', Our_DRI: '张经理', Default_Sender_Employee_ID: 'EMP-001', Stage: 'EVT1.1',
        External_Order_No: 'SO-X-20261201', Attachment_URL: '',
        Purpose_Background: '客户 X DVT 阶段正式采购 8 套终端整机', Status: 'Done', PO_ID: 'CPO-001', Contract_Company_ID: 'PRT-001',
        Invoice_Status: 'Invoiced', Invoice_No: 'INV-2026-101', Expected_Payment_Date: '2026-12-28',
        Actual_Payment_Date: '', Payment_Amount: 32000, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-002', Order_Category: 'RD_SAMPLE', Project_ID: 'Project-Beta',
        Partner_ID: 'PRT-003', Contact_ID: 'CNT-003', Our_DRI: '陈工', Default_Sender_Employee_ID: 'EMP-001', Stage: 'EVT1.0',
        External_Order_No: '', Attachment_URL: '',
        Purpose_Background: '向伙伴 Z 寄送光学采集子板用于算法联调，分两批寄送', Status: 'Partial',
        Invoice_Status: 'Not_Required', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 0, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-003', Order_Category: 'PO_SUPPLIER', Project_ID: 'Project-Alpha',
        Partner_ID: 'PRT-002', Contact_ID: 'CNT-002', Our_DRI: '李工', Stage: 'EVT1.1',
        External_Order_No: 'PO-Y-20261203', Attachment_URL: '',
        Purpose_Background: '向供应商 Y 正式采购核心传感模组与主控板备料', Status: 'Partial',
        Invoice_Status: 'Pending', Invoice_No: '', Expected_Payment_Date: '2026-12-30',
        Actual_Payment_Date: '', Payment_Amount: 18500, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-004', Order_Category: 'PO_ADHOC', Project_ID: 'Project-Alpha',
        Partner_ID: 'PRT-004', Contact_ID: '', Our_DRI: '王工', Stage: 'Proto1.1',
        External_Order_No: '', Attachment_URL: '',
        Purpose_Background: '自由零采 20 件 3D 打样结构外壳用于装机验证', Status: 'Done',
        Invoice_Status: 'Not_Required', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 600, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-005', Order_Category: 'INTERNAL', Project_ID: 'Project-Alpha',
        Partner_ID: 'PRT-005', Contact_ID: '', Our_DRI: '赵工', Stage: 'EVT1.1',
        External_Order_No: '', Attachment_URL: '',
        Purpose_Background: '测试实验室领用 1 套组装成品做高低温可靠性测试', Status: 'Done',
        Invoice_Status: 'Not_Required', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 0, Record_Version: 1
      }
    ],
    Order_Line: [
      { Order_Line_ID: 'OL-001', Order_ID: 'ORD-202612-001', Item_ID: 'ITM-001', Spec_Variant: 'Addr-A / 标准V2', Requested_Qty: 8, Fulfilled_Qty: 8, Planned_Date: '2026-12-10', Line_Status: 'Done', Notes: '整批交付完成', PO_Line_ID: 'CPL-001' },
      { Order_Line_ID: 'OL-002', Order_ID: 'ORD-202612-002', Item_ID: 'ITM-004', Spec_Variant: '已校准', Requested_Qty: 6, Fulfilled_Qty: 3, Planned_Date: '2026-12-16', Line_Status: 'Partial', Notes: '首批已发 3 片，余 3 片待发' },
      { Order_Line_ID: 'OL-003', Order_ID: 'ORD-202612-003', Item_ID: 'ITM-002', Spec_Variant: 'Addr-A', Requested_Qty: 20, Fulfilled_Qty: 15, Planned_Date: '2026-12-18', Line_Status: 'Partial', Notes: '首批到货 15 颗，5 颗在途' },
      { Order_Line_ID: 'OL-004', Order_ID: 'ORD-202612-003', Item_ID: 'ITM-003', Spec_Variant: '标准固件', Requested_Qty: 15, Fulfilled_Qty: 15, Planned_Date: '2026-12-05', Line_Status: 'Done', Notes: '已全部到货' },
      { Order_Line_ID: 'OL-005', Order_ID: 'ORD-202612-004', Item_ID: 'ITM-006', Spec_Variant: '打样V1', Requested_Qty: 20, Fulfilled_Qty: 20, Planned_Date: '2026-12-04', Line_Status: 'Done', Notes: '零采已入库' },
      { Order_Line_ID: 'OL-006', Order_ID: 'ORD-202612-005', Item_ID: 'ITM-001', Spec_Variant: 'Addr-A / 标准V2', Requested_Qty: 1, Fulfilled_Qty: 1, Planned_Date: '2026-12-11', Line_Status: 'Done', Notes: '已移交实验室' }
    ],
    Shipment_Header: [
      { Shipment_ID: 'SHP-001', Direction: 'INBOUND', Carrier: '顺丰', Tracking_No: 'IN-SUP-20261205', Ship_Date: '2026-12-05', Partner_ID: 'PRT-002', Contact_ID: 'CNT-002', Shipping_Address_Snapshot: '主仓库', Logistics_Status: 'Delivered', Notes: '供应商 Y 集中来料（一票多料）' },
      { Shipment_ID: 'SHP-002', Direction: 'OUTBOUND', Carrier: '顺丰', Tracking_No: 'TRK-900100201', Ship_Date: '2026-12-10', Partner_ID: 'PRT-001', Contact_ID: 'CNT-001', Shipping_Address_Snapshot: '示例市高新区创新大道 100 号 A 座 501', Logistics_Status: 'Delivered', Notes: '客户 X 8 套终端整机正式订单发货' },
      { Shipment_ID: 'SHP-003', Direction: 'OUTBOUND', Carrier: '顺丰', Tracking_No: 'TRK-900100202', Ship_Date: '2026-12-12', Partner_ID: 'PRT-003', Contact_ID: 'CNT-003', Shipping_Address_Snapshot: '示例市软件园研发中心 C 栋 9 层', Logistics_Status: 'In_Transit', Notes: '伙伴 Z 光学采集子板首批送样 3 片' }
    ],
    Inventory_Ledger: [
      { Ledger_ID: 'LED-001', Txn_Date: '2026-12-04', Movement_Type: '102_FREE_IN', Item_ID: 'ITM-006', Lot_Spec_Tag: '打样V1', Qty_Delta: 20, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-004', Ref_Order_Line_ID: 'OL-005', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: 30, Source_Channel: '电商零采', Notes: '3D 打样外壳入库' },
      { Ledger_ID: 'LED-002', Txn_Date: '2026-12-05', Movement_Type: '101_PO_IN', Item_ID: 'ITM-002', Lot_Spec_Tag: 'Addr-A', Qty_Delta: 15, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-003', Ref_Order_Line_ID: 'OL-003', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: 680, Source_Channel: '供应商 Y', Notes: '核心传感模组首批到货' },
      { Ledger_ID: 'LED-003', Txn_Date: '2026-12-05', Movement_Type: '101_PO_IN', Item_ID: 'ITM-003', Lot_Spec_Tag: '标准固件', Qty_Delta: 15, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-003', Ref_Order_Line_ID: 'OL-004', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: 520, Source_Channel: '供应商 Y', Notes: '接口主控板 V2 到货' },
      { Ledger_ID: 'LED-004', Txn_Date: '2026-12-05', Movement_Type: '101_PO_IN', Item_ID: 'ITM-005', Lot_Spec_Tag: '标准端子', Qty_Delta: 30, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: 15, Source_Channel: '供应商 Y', Notes: '通用工业连接器备料' },
      { Ledger_ID: 'LED-005', Txn_Date: '2026-12-07', Movement_Type: '101_PO_IN', Item_ID: 'ITM-004', Lot_Spec_Tag: '已校准', Qty_Delta: 10, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: 450, Source_Channel: '供应商 Y', Notes: '光学采集子板入库' },
      // 组装批次 ASSY-20261209-01：耗料 9 套散料 -> 产出 9 套整机成品
      { Ledger_ID: 'LED-006', Txn_Date: '2026-12-09', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-002', Lot_Spec_Tag: 'Addr-A', Qty_Delta: -9, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261209-01', Unit_Cost: '', Source_Channel: '内部组装', Notes: '组装 9 套整机消耗核心传感模组' },
      { Ledger_ID: 'LED-007', Txn_Date: '2026-12-09', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-003', Lot_Spec_Tag: '标准固件', Qty_Delta: -9, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261209-01', Unit_Cost: '', Source_Channel: '内部组装', Notes: '组装 9 套整机消耗接口主控板' },
      { Ledger_ID: 'LED-008', Txn_Date: '2026-12-09', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-005', Lot_Spec_Tag: '标准端子', Qty_Delta: -9, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261209-01', Unit_Cost: '', Source_Channel: '内部组装', Notes: '组装 9 套整机消耗连接器' },
      { Ledger_ID: 'LED-009', Txn_Date: '2026-12-09', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-006', Lot_Spec_Tag: '打样V1', Qty_Delta: -9, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261209-01', Unit_Cost: '', Source_Channel: '内部组装', Notes: '组装 9 套整机消耗打样外壳' },
      { Ledger_ID: 'LED-010', Txn_Date: '2026-12-09', Movement_Type: '302_ASSY_PRODUCE', Item_ID: 'ITM-001', Lot_Spec_Tag: 'Addr-A / 标准V2', Qty_Delta: 9, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261209-01', Unit_Cost: '', Source_Channel: '内部组装', Notes: '组装完工产出 9 套终端整机' },
      // 正式订单发货 8 套
      { Ledger_ID: 'LED-011', Txn_Date: '2026-12-10', Movement_Type: '201_DIRECT_OUT', Item_ID: 'ITM-001', Lot_Spec_Tag: 'Addr-A / 标准V2', Qty_Delta: -8, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-001', Ref_Order_Line_ID: 'OL-001', Shipment_ID: 'SHP-002', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '正式订单发货', Notes: '客户 X 正式订单交付 8 套' },
      // 实验室领用调拨 1 套
      { Ledger_ID: 'LED-012', Txn_Date: '2026-12-11', Movement_Type: '202_INTERNAL_MOVE', Item_ID: 'ITM-001', Lot_Spec_Tag: 'Addr-A / 标准V2', Qty_Delta: -1, Location_Holder: '主仓库', Holder_Person: '赵工', Ref_Order_ID: 'ORD-202612-005', Ref_Order_Line_ID: 'OL-006', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '内部调拨', Notes: '调出至内部测试实验室' },
      { Ledger_ID: 'LED-013', Txn_Date: '2026-12-11', Movement_Type: '202_INTERNAL_MOVE', Item_ID: 'ITM-001', Lot_Spec_Tag: 'Addr-A / 标准V2', Qty_Delta: 1, Location_Holder: '实验室', Holder_Person: '赵工', Ref_Order_ID: 'ORD-202612-005', Ref_Order_Line_ID: 'OL-006', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '内部调拨', Notes: '实验室接收 1 套可靠性测试样机' },
      // 客户退回 2 套整机 + 研发寄送 3 片光学子板
      { Ledger_ID: 'LED-014', Txn_Date: '2026-12-12', Movement_Type: '103_RETURN_IN', Item_ID: 'ITM-001', Lot_Spec_Tag: '前期样机退回', Qty_Delta: 2, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '客户退回', Notes: '客户 X 归还前期借测样机 2 套' },
      { Ledger_ID: 'LED-015', Txn_Date: '2026-12-12', Movement_Type: '201_DIRECT_OUT', Item_ID: 'ITM-004', Lot_Spec_Tag: '已校准', Qty_Delta: -3, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-002', Ref_Order_Line_ID: 'OL-002', Shipment_ID: 'SHP-003', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '研发送样', Notes: '寄送伙伴 Z 联调样片 3 片' }
    ],
    Location_Master: [
      { Location_ID: 'LOC-001', Location_Name: '主仓库', Location_Type: 'MAIN', Is_Available: true, Enabled: true },
      { Location_ID: 'LOC-002', Location_Name: '实验室', Location_Type: 'LAB', Is_Available: false, Enabled: true },
      { Location_ID: 'LOC-003', Location_Name: '产线仓', Location_Type: 'PRODUCTION', Is_Available: false, Enabled: true },
      { Location_ID: 'LOC-005', Location_Name: '报废仓', Location_Type: 'SCRAP', Is_Available: false, Enabled: true },
      { Location_ID: 'LOC-004', Location_Name: '个人借用仓', Location_Type: 'PERSONAL', Is_Available: false, Enabled: true }
    ],
    Viewer_Access: []
  };
}
