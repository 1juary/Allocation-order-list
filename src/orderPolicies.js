// Declarative behavior for each order category. Stable database enum codes stay
// unchanged; labels, counterpart roles, visible fields and write whitelists are
// derived here so browser and local-store behavior cannot drift apart.
export const ORDER_POLICIES = {
  SO_FORMAL: {
    portal: true, group: 'delivery', roleLabel: '可交付对象', allowedPartnerRoles: ['Customer','Supplier','Both'],
    showDefaultSender: true, showStage: true, stageLabel: '项目阶段（选填）', showVariantChips: true,
    purposeLabel: '交付背景与要求', purposePlaceholder: '说明客户交付批次、包装或验收要求', detailsLabel: '详情与商务',
    summary: '已签约客户的正式交付承诺', effect: '创建即占用待发库存与客户 PO 授权，不扣实物', next: '按订单发货、开票与回款'
  },
  RD_SAMPLE: {
    portal: true, group: 'delivery', roleLabel: '可接收样品的对象', allowedPartnerRoles: ['Customer','Supplier','Both'],
    showDefaultSender: true, showStage: true, stageLabel: '研发阶段', showVariantChips: true,
    purposeLabel: '研发寄送背景', purposePlaceholder: '说明联调、送样或验证目的', detailsLabel: '查看详情',
    summary: '免费样机、联调件或验证物料的外寄', effect: '创建即占用待发库存，无合同授权和应付款', next: '实际寄出；需要时转为正式客户订单'
  },
  SUBCONTRACT: {
    portal: true, group: 'external', roleLabel: '具备加工能力的供应商', allowedPartnerRoles: ['Supplier','Both'],
    showDefaultSender: false, showStage: false, stageLabel: '', showVariantChips: false,
    purposeLabel: '加工要求与用途', purposePlaceholder: '说明加工工序、验收要求或返工原因', detailsLabel: '详情与商务',
    summary: '发出我司原料或半成品，加工后收回成品', effect: '计入成品预计入库，创建时冻结用料配方', next: '委外发料、合格收货核销原料、退料或损耗'
  },
  PO_SUPPLIER: {
    portal: true, group: 'external', roleLabel: '合格供货商', allowedPartnerRoles: ['Supplier','Both'],
    showDefaultSender: false, showStage: false, stageLabel: '', showVariantChips: false,
    purposeLabel: '采购用途', purposePlaceholder: '说明采购批次、项目用途或交付要求', detailsLabel: '详情与商务',
    summary: '向正式供应商下达采购承诺', effect: '计入预计入库，不增加实物库存', next: '登记采购到货、收票与付款结算'
  },
  PO_ADHOC: {
    // Kept for historical records and the receiving pre-registration shortcut.
    portal: false, group: 'receiving', roleLabel: '零采渠道', allowedPartnerRoles: ['Supplier','Both'],
    showDefaultSender: false, showStage: false, stageLabel: '', showVariantChips: false,
    purposeLabel: '零采说明', purposePlaceholder: '说明临时采购、打样或待补发票事项', detailsLabel: '查看详情',
    summary: '尚未到货的临时零采预登记', effect: '计入预计入库；已到货建议直接在收料入库登记 102', next: '到货后在「收料入库」登记零采入库 (102)'
  },
  PRODUCTION: {
    portal: true, group: 'internal', roleLabel: '生产部门', allowedPartnerRoles: [],
    showDefaultSender: false, showStage: false, stageLabel: '', showVariantChips: false,
    purposeLabel: '生产批次 / 领料目的', purposePlaceholder: '说明试产批次、工单用途或返修目的', detailsLabel: '查看详情',
    summary: '为指定产出成品安排产线用料', effect: '创建不扣库存；领料后主仓转产线，完工时按配方耗料', next: '生产管理：领料、补料、完工、退仓、损耗与结案'
  },
  INTERNAL: {
    portal: true, group: 'internal', roleLabel: '内部领用', allowedPartnerRoles: [],
    showDefaultSender: false, showStage: false, stageLabel: '', showVariantChips: false,
    purposeLabel: '领用用途', purposePlaceholder: '说明样机验证、可靠性测试或借用保管用途', detailsLabel: '查看详情',
    summary: '领到实验室、项目组或个人保管的内部流转', effect: '创建不扣库存；登记调拨后两个仓位一减一增', next: '登记内部调拨；个人借用按约定归还'
  }
};

export function orderPolicy(category) {
  return ORDER_POLICIES[category] || ORDER_POLICIES.RD_SAMPLE;
}

export function partnerRoleAllowed(category, partnerType) {
  const roles=orderPolicy(category).allowedPartnerRoles;
  return !roles?.length || roles.includes(String(partnerType||''));
}

export const PORTAL_GROUPS = [
  { key:'delivery', title:'对外交付', subtitle:'我司把实物交给客户或外部合作方', codes:['SO_FORMAL','RD_SAMPLE'] },
  { key:'external', title:'外部供料与加工', subtitle:'供应商来料，或委外加工后收回成品', codes:['SUBCONTRACT','PO_SUPPLIER'] },
  { key:'internal', title:'内部生产与流转', subtitle:'只在公司内部移动或消耗，不形成对外销售合同', codes:['PRODUCTION','INTERNAL'] }
];
