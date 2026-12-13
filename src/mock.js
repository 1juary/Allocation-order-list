/**
 * 基于真实业务台账（物料追踪.xlsx）构建的 V1.0 演示数据集
 * 用于“本地演示模式”开箱即用，数据结构与 Google Sheets 9 张底层表完全一致。
 */
export function createMockData() {
  return {
    Item_Master: [
      {
        Item_ID: 'ITM-001', Part_Number: 'FL-BLT-MOD01', Item_Name: 'Bolt 整机模组',
        Alias_Names: 'Bolt模组, Bolt Camera', Item_Type: 'FG', Unit: '套',
        Project_Code: 'P002', Is_Key_Focus: true, Safety_Stock: 5, Status: 'Active',
        Notes: '含 MIPI 模组 + 串编板 + FAKRA + 外壳', Record_Version: 1
      },
      {
        Item_ID: 'ITM-002', Part_Number: 'FL-CF005R001', Item_Name: 'Comet MIPI 模组',
        Alias_Names: 'sensor板, OG05B20 Sensor Board, Comet模组', Item_Type: 'SEMI', Unit: 'pcs',
        Project_Code: 'P001', Is_Key_Focus: true, Safety_Stock: 8, Status: 'Active',
        Notes: '区分 未AA/已AA、130°广角/182°鱼眼', Record_Version: 1
      },
      {
        Item_ID: 'ITM-003', Part_Number: 'FL-CF002R001', Item_Name: 'Orbit Sensor 板',
        Alias_Names: 'sensor board V01, Orbit sensor', Item_Type: 'SEMI', Unit: 'pcs',
        Project_Code: 'P002', Is_Key_Focus: true, Safety_Stock: 5, Status: 'Active',
        Notes: '区分 0x6c（配Bolt）与 0x20（配Orbit）', Record_Version: 1
      },
      {
        Item_ID: 'ITM-004', Part_Number: 'FL-SER-V02', Item_Name: 'Bolt 串编板',
        Alias_Names: '转接板V02, 串行板', Item_Type: 'RAW', Unit: 'pcs',
        Project_Code: 'P002', Is_Key_Focus: true, Safety_Stock: 10, Status: 'Active',
        Notes: '区分 IMU-56685 / IMU-45686', Record_Version: 1
      },
      {
        Item_ID: 'ITM-005', Part_Number: 'MSM30201B6-01', Item_Name: '广角镜头 (130°)',
        Alias_Names: '镜头(广角), H1825', Item_Type: 'RAW', Unit: 'pcs',
        Project_Code: 'P001', Is_Key_Focus: true, Safety_Stock: 10, Status: 'Active',
        Notes: '大禾供货，部分转寄豪威/大禾', Record_Version: 1
      },
      {
        Item_ID: 'ITM-006', Part_Number: 'FL-FPC-ORB02', Item_Name: 'Orbit Bridge FPC V02',
        Alias_Names: 'FPC排线, 转接FPC', Item_Type: 'RAW', Unit: 'pcs',
        Project_Code: 'P002', Is_Key_Focus: false, Safety_Stock: 5, Status: 'Active',
        Notes: '与 Comet sensor 板搭配', Record_Version: 1
      },
      {
        Item_ID: 'ITM-007', Part_Number: 'FL-BUF-JLC01', Item_Name: 'Buffer Board 打样板',
        Alias_Names: '嘉立创免费打样板', Item_Type: 'DEV_KIT', Unit: 'pcs',
        Project_Code: 'P001', Is_Key_Focus: false, Safety_Stock: 0, Status: 'Active',
        Notes: '嘉立创免费打样，常无源直发', Record_Version: 1
      }
    ],
    Partner_Master: [
      { Partner_ID: 'PTN-001', Partner_Name: '仙工智能 (SEER)', Partner_Type: 'Customer', Category: '整机客户', Our_Account_DRI: '胡舟文', Notes: 'Bolt 重点客户，正式订单追踪', Record_Version: 1 },
      { Partner_ID: 'PTN-002', Partner_Name: '大禾光学', Partner_Type: 'Both', Category: '模组厂/供应商', Our_Account_DRI: '王奇致', Notes: '既供货镜头/sensor板，也接收我司寄回加工/测试件', Record_Version: 1 },
      { Partner_ID: 'PTN-003', Partner_Name: '爱芯元智', Partner_Type: 'Both', Category: '芯片/方案客户', Our_Account_DRI: '胡舟文', Notes: '研发送样频繁，偶有急用退回', Record_Version: 1 },
      { Partner_ID: 'PTN-004', Partner_Name: '南通嘉骏信息科技', Partner_Type: 'Customer', Category: '生态伙伴', Our_Account_DRI: '王奇致', Notes: '镜头转寄对象', Record_Version: 1 },
      { Partner_ID: 'PTN-005', Partner_Name: '嘉立创 / 淘宝零采', Partner_Type: 'Supplier', Category: '电商/打样', Our_Account_DRI: '夏工', Notes: '零散打样与辅料采购', Record_Version: 1 }
    ],
    Contact_Master: [
      { Contact_ID: 'CNT-001', Partner_ID: 'PTN-001', Contact_Name: '朱伟', Role_Title: '仙工-研发', Phone: '18516015220', Shipping_Address: '上海市浦东新区张江镇丹桂路799号张江国创中心', Is_Default: true, Notes: 'Bolt 模组收货人', Record_Version: 1 },
      { Contact_ID: 'CNT-002', Partner_ID: 'PTN-003', Contact_Name: '李先生', Role_Title: '爱芯-上海研发', Phone: '18838136163', Shipping_Address: '上海市浦东新区张江路505号展想中心504', Is_Default: true, Notes: 'Comet MIPI 板送样', Record_Version: 1 },
      { Contact_ID: 'CNT-003', Partner_ID: 'PTN-003', Contact_Name: '刘云龙', Role_Title: '爱芯-杭州研发', Phone: '18845180574', Shipping_Address: '杭州市滨江区滨安路1168号1号楼10层', Is_Default: false, Notes: '广角模组送样', Record_Version: 1 },
      { Contact_ID: 'CNT-004', Partner_ID: 'PTN-004', Contact_Name: '王胜永', Role_Title: '技术对接', Phone: '19952627920', Shipping_Address: '江苏省南通市开发区谷东路6号', Is_Default: true, Notes: '', Record_Version: 1 },
      { Contact_ID: 'CNT-005', Partner_ID: 'PTN-002', Contact_Name: '大禾收发室', Role_Title: '厂务', Phone: '13800138000', Shipping_Address: '深圳市宝安区大禾光学厂区', Is_Default: true, Notes: '', Record_Version: 1 }
    ],
    BOM_Recipe: [
      { Recipe_ID: 'BOM-001', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-003', Qty_Per_Unit: 1, Is_Optional: false, Notes: '需选 0x6c 版本' },
      { Recipe_ID: 'BOM-002', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-004', Qty_Per_Unit: 1, Is_Optional: false, Notes: '默认 IMU-56685' },
      { Recipe_ID: 'BOM-003', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-005', Qty_Per_Unit: 1, Is_Optional: false, Notes: '130°广角镜头' }
    ],
    Order_Master: [
      {
        Order_ID: 'ORD-202612-001', Order_Category: 'SO_FORMAL', Project_ID: 'P002 (Bolt)',
        Partner_ID: 'PTN-001', Contact_ID: 'CNT-001', Our_DRI: '胡舟文', Stage: 'DVT',
        External_Order_No: 'SEER-PO-20261201', Attachment_URL: '',
        Purpose_Background: '仙工 DVT 阶段正式采购 10 套 Bolt 模组', Status: 'Done',
        Invoice_Status: '已开票', Invoice_No: 'INV-2026-089', Expected_Payment_Date: '2026-12-30',
        Actual_Payment_Date: '', Payment_Amount: 38000, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-002', Order_Category: 'RD_SAMPLE', Project_ID: 'P001 (Cascade)',
        Partner_ID: 'PTN-003', Contact_ID: 'CNT-002', Our_DRI: '胡舟文', Stage: 'EVT',
        External_Order_No: '', Attachment_URL: '',
        Purpose_Background: '研发临时需求：上海爱芯调测鱼眼模组，先发 4 套，后续视点亮情况补发', Status: 'Partial',
        Invoice_Status: '无需开票', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 0, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-003', Order_Category: 'RD_SAMPLE', Project_ID: 'P001 (Cascade)',
        Partner_ID: 'PTN-003', Contact_ID: 'CNT-003', Our_DRI: '王奇致', Stage: 'EVT',
        External_Order_No: '', Attachment_URL: '',
        Purpose_Background: '杭州刘云龙急需广角模组（原需求1套，后调整为2套）', Status: 'Open',
        Invoice_Status: '无需开票', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 0, Record_Version: 1
      },
      {
        Order_ID: 'ORD-202612-004', Order_Category: 'PO_SUPPLIER', Project_ID: 'P002 (Bolt)',
        Partner_ID: 'PTN-002', Contact_ID: 'CNT-005', Our_DRI: '王奇致', Stage: 'DVT',
        External_Order_No: 'PO-DH-20261205', Attachment_URL: '',
        Purpose_Background: '向大禾采购 30 颗广角镜头用于 Q4 备料与客户送样', Status: 'Partial',
        Invoice_Status: '待收票', Invoice_No: '', Expected_Payment_Date: '',
        Actual_Payment_Date: '', Payment_Amount: 9600, Record_Version: 1
      }
    ],
    Order_Line: [
      { Order_Line_ID: 'ORL-001', Order_ID: 'ORD-202612-001', Item_ID: 'ITM-001', Spec_Variant: '0x6c / IMU-56685', Requested_Qty: 10, Fulfilled_Qty: 10, Planned_Date: '2026-12-11', Line_Status: 'Done', Notes: '已随顺丰发出' },
      { Order_Line_ID: 'ORL-002', Order_ID: 'ORD-202612-002', Item_ID: 'ITM-002', Spec_Variant: '182°鱼眼 / 已AA', Requested_Qty: 10, Fulfilled_Qty: 4, Planned_Date: '2026-12-15', Line_Status: 'Partial', Notes: '剩余6套待AA完成后发' },
      { Order_Line_ID: 'ORL-003', Order_ID: 'ORD-202612-003', Item_ID: 'ITM-002', Spec_Variant: '130°广角 / 已AA', Requested_Qty: 2, Fulfilled_Qty: 0, Planned_Date: '2026-12-14', Line_Status: 'Open', Notes: '数量 1→2 变更' },
      { Order_Line_ID: 'ORL-004', Order_ID: 'ORD-202612-004', Item_ID: 'ITM-005', Spec_Variant: '130°广角', Requested_Qty: 30, Fulfilled_Qty: 20, Planned_Date: '2026-12-18', Line_Status: 'Partial', Notes: '已到货20颗，10颗在途' }
    ],
    Shipment_Header: [
      { Shipment_ID: 'SHP-001', Direction: 'INBOUND', Carrier: '顺丰', Tracking_No: 'SF1574500112233', Ship_Date: '2026-12-06', Partner_ID: 'PTN-002', Contact_ID: 'CNT-005', Shipping_Address_Snapshot: '我司主仓库', Logistics_Status: 'Delivered', Notes: '大禾首批来料' },
      { Shipment_ID: 'SHP-002', Direction: 'OUTBOUND', Carrier: '顺丰', Tracking_No: 'SF1574577250155', Ship_Date: '2026-12-11', Partner_ID: 'PTN-001', Contact_ID: 'CNT-001', Shipping_Address_Snapshot: '上海市浦东新区张江镇丹桂路799号', Logistics_Status: 'Delivered', Notes: '仙工10套Bolt模组' },
      { Shipment_ID: 'SHP-003', Direction: 'OUTBOUND', Carrier: '顺丰', Tracking_No: 'SF1574577270705', Ship_Date: '2026-12-12', Partner_ID: 'PTN-003', Contact_ID: 'CNT-002', Shipping_Address_Snapshot: '上海市浦东新区张江路505号展想中心504', Logistics_Status: 'In_Transit', Notes: '爱芯鱼眼模组4套' }
    ],
    Inventory_Ledger: [
      { Ledger_ID: 'LDG-001', Txn_Date: '2026-12-06', Movement_Type: '101_PO_IN', Item_ID: 'ITM-005', Lot_Spec_Tag: '130°广角', Qty_Delta: 20, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-004', Ref_Order_Line_ID: 'ORL-004', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: 320, Source_Channel: '大禾光学', Notes: '首批到货' },
      { Ledger_ID: 'LDG-002', Txn_Date: '2026-12-06', Movement_Type: '101_PO_IN', Item_ID: 'ITM-003', Lot_Spec_Tag: '0x6c', Qty_Delta: 15, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '大禾光学', Notes: '配Bolt版本' },
      { Ledger_ID: 'LDG-003', Txn_Date: '2026-12-06', Movement_Type: '101_PO_IN', Item_ID: 'ITM-004', Lot_Spec_Tag: 'IMU-56685', Qty_Delta: 24, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: 'SHP-001', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '大禾光学', Notes: '转接板V02' },
      { Ledger_ID: 'LDG-004', Txn_Date: '2026-12-08', Movement_Type: '102_FREE_IN', Item_ID: 'ITM-002', Lot_Spec_Tag: '182°鱼眼/已AA', Qty_Delta: 12, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: 0, Source_Channel: '大禾送样', Notes: '' },
      { Ledger_ID: 'LDG-005', Txn_Date: '2026-12-09', Movement_Type: '103_RETURN_IN', Item_ID: 'ITM-002', Lot_Spec_Tag: '130°广角/已AA', Qty_Delta: 5, Location_Holder: '实验室', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '爱芯急用退回', Notes: '爱芯寄回5片Comet模组' },
      // 组装批次 ASSY-20261210-01：耗料 10 套，产出 10 套 Bolt 整机模组
      { Ledger_ID: 'LDG-006', Txn_Date: '2026-12-10', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-003', Lot_Spec_Tag: '0x6c', Qty_Delta: -10, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261210-01', Unit_Cost: '', Source_Channel: '', Notes: '组装耗料 -> Bolt 整机模组' },
      { Ledger_ID: 'LDG-007', Txn_Date: '2026-12-10', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-004', Lot_Spec_Tag: 'IMU-56685', Qty_Delta: -10, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261210-01', Unit_Cost: '', Source_Channel: '', Notes: '组装耗料 -> Bolt 整机模组' },
      { Ledger_ID: 'LDG-008', Txn_Date: '2026-12-10', Movement_Type: '301_ASSY_CONSUME', Item_ID: 'ITM-005', Lot_Spec_Tag: '130°广角', Qty_Delta: -10, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261210-01', Unit_Cost: '', Source_Channel: '', Notes: '组装耗料 -> Bolt 整机模组' },
      { Ledger_ID: 'LDG-009', Txn_Date: '2026-12-10', Movement_Type: '302_ASSY_PRODUCE', Item_ID: 'ITM-001', Lot_Spec_Tag: '0x6c / IMU-56685', Qty_Delta: 10, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: 'ASSY-20261210-01', Unit_Cost: '', Source_Channel: '', Notes: '组装完工 10 套' },
      // 发货给仙工 10 套
      { Ledger_ID: 'LDG-010', Txn_Date: '2026-12-11', Movement_Type: '201_DIRECT_OUT', Item_ID: 'ITM-001', Lot_Spec_Tag: '0x6c / IMU-56685', Qty_Delta: -10, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-001', Ref_Order_Line_ID: 'ORL-001', Shipment_ID: 'SHP-002', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '', Notes: '发给仙工朱伟' },
      // 内部领用：夏工拿走 1 片 Orbit Sensor 板
      { Ledger_ID: 'LDG-011', Txn_Date: '2026-12-11', Movement_Type: '202_INTERNAL_MOVE', Item_ID: 'ITM-003', Lot_Spec_Tag: '0x6c', Qty_Delta: -1, Location_Holder: '主仓库', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '', Notes: '调拨转出至 夏工' },
      { Ledger_ID: 'LDG-012', Txn_Date: '2026-12-11', Movement_Type: '202_INTERNAL_MOVE', Item_ID: 'ITM-003', Lot_Spec_Tag: '0x6c', Qty_Delta: 1, Location_Holder: '夏工', Ref_Order_ID: '', Ref_Order_Line_ID: '', Shipment_ID: '', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '', Notes: '12/11 夏工拿走一片调试' },
      // 发货给爱芯 4 套
      { Ledger_ID: 'LDG-013', Txn_Date: '2026-12-12', Movement_Type: '201_DIRECT_OUT', Item_ID: 'ITM-002', Lot_Spec_Tag: '182°鱼眼/已AA', Qty_Delta: -4, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-202612-002', Ref_Order_Line_ID: 'ORL-002', Shipment_ID: 'SHP-003', Assembly_Batch_ID: '', Unit_Cost: '', Source_Channel: '', Notes: '发上海爱芯李先生' }
    ],
    Viewer_Access: []
  };
}
