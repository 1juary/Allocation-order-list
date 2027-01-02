import {configRequirement,checkReservations} from './reservations.js?v=reserve56';
import {planConfigConvert} from './configConvert.js?v=conv56';
import {planItemRevision} from './itemRevision.js?v=rev57';
import {stockSelection,stockDimensions,stockPosting,stockBalances,applyStockDelta} from './stockDimensions.js?v=reserve56';
const stockActions=new Set(['recordInbound','recordOutbound','recordTransferOrAdjust','recordTransferBatch','recordConfigConvert','recordAssembly','recordProduction','recordSubcontract','disposeScrap','reverseLedgerEntry']);
import {checkScrapRoute,scrapRemaining,scrapEnabled} from './warehouse.js?v=scrap52';
import {loanFields,loanChange,loanToday,loans,resolveLoan} from './loans.js?v=reserve56';
import {checkReceipt} from './receiving.js';
import {checkShipment,personalAllocations} from './shipping.js?v=reserve56';
import {createWriteLane} from './writeLane.js?v=lot62';
import {planLotCatalog} from './lotRules.js?v=reserve56';
import {planProduction} from './production.js?v=reserve56';
import {validateRecipe, recipeLines} from './bom.js';
import { businessDate } from './dispatch.js?v=reserve56';
import { planSubcontract } from './subcontract.js?v=reserve56';
import { callGas, loadConfig, saveConfig } from './api.js';
import { createMockData } from './mock.js?v=scrap52';
import { cleanLotTag, findDuplicateActiveItemName, parseNum } from './model.js?v=reserve56';
import { createRequestId } from './submitLock.js';
import { saveCustomerPOLocal, convertCustomerPOLocal, validateOrderAgainstPO } from './customerPO.js?v=po52';
import { orderPolicy, partnerRoleAllowed } from './orderPolicies.js?v=r7cpo1';
import { subcontractEligibility } from './subcontractEligibility.js?v=r7cpo1';

const QUEUE_KEY = 'allocation_workbench_offline_queue_v2';
// Normalize old server responses and local snapshots once at the boundary.
export function normalizeCatalog(data){
  if(data?.Lot_Ledger_Link)stockDimensions(data);
  for(const item of data?.Item_Master||[]){
    if(!('Drawing_Number' in item))item.Drawing_Number=item.Part_Number??'';
    delete item.Part_Number;
  }
  return data;
}

const SNAPSHOT_KEY = 'allocation_workbench_live_snapshot_v2';
const UI_STATE_KEY = 'allocation_workbench_ui_state_v2';

export function queueMatches(item,config){
  return Boolean(config?.gasUrl && config.spreadsheetId && item.gasUrl===config.gasUrl && item.spreadsheetId===config.spreadsheetId);
}
const EMPTY_DATA = {
  Customer_PO: [],
  Customer_PO_Line: [],
  PO_Change_Log: [],
  Subcontract_BOM: [],
  Delivery_Note: [],
  Item_Master: [],
  Employee_Master: [],
  Partner_Master: [],
  Contact_Master: [],
  BOM_Recipe: [],
  Order_Master: [],
  Order_Line: [],
  Shipment_Header: [],
  Inventory_Ledger: [],
  Location_Master: [],
  UI_Sort_Preference: [],
  Viewer_Access: []
};

function readStorageJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStorageJson(storage, key, val) {
  try {
    if (!storage) return;
    if (val === null || val === undefined) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

function loadCachedSnapshot(cfg, storage = globalThis.localStorage) {
  if (!cfg || !cfg.gasUrl) return null;
  const cached = readStorageJson(storage, SNAPSHOT_KEY, null);
  if (!cached || !cached.data) return null;
  // 若更换了不同表格 ID 或 GAS 地址，不复用旧表缓存
  if (cfg.spreadsheetId && cached.spreadsheetId && cached.spreadsheetId !== cfg.spreadsheetId) {
    return null;
  }
  if (cached.gasUrl && cached.gasUrl !== cfg.gasUrl) {
    return null;
  }
  return cached;
}

function saveCachedSnapshot(cfg, data, lastSyncAt, storage = globalThis.localStorage) {
  if (!cfg || !data) return;
  writeStorageJson(storage, SNAPSHOT_KEY, {
    spreadsheetId: cfg.spreadsheetId || '',
    gasUrl: cfg.gasUrl || '',
    lastSyncAt,
    data
  });
}

export function createStore(onChange, options = {}) {
  const localStore = options.localStorage ?? globalThis.localStorage;
  const sessionStore = options.sessionStorage ?? globalThis.sessionStorage;
  const gasCaller = options.callGas ?? callGas;

  const initialCfg = options.initialConfig !== undefined ? options.initialConfig : loadConfig();
  const cachedSnap = loadCachedSnapshot(initialCfg, localStore);
  const savedSessionUi = readStorageJson(sessionStore, UI_STATE_KEY, null);
  const savedLocalUi = readStorageJson(localStore, UI_STATE_KEY, null);
  const savedUi = (savedSessionUi && typeof savedSessionUi === 'object' && Object.keys(savedSessionUi).length)
    ? savedSessionUi
    : ((savedLocalUi && typeof savedLocalUi === 'object') ? savedLocalUi : {});

  // 当已配置 GAS 连接时：优先立即渲染上次真实业务快照（Stale-While-Revalidate），绝不闪现本地抽象样例数据
  const hasGasConfig = Boolean(initialCfg && initialCfg.gasUrl && initialCfg.token);

  const initialFilters = {
    orderDimension: 'company',
    stockScope: 'focus',
    stockView: 'cards',
    location: '主仓库',
    stockQuery: '',
    orderCategory: 'ALL',
    orderStatus: 'ACTIVE',
    orderSortField: 'smart',
    orderSortDir: 'asc',
    orderQuery: '',
    partnerType: 'ALL',
    partnerQuery: '',
    ledgerGroup: 'all',
    ledgerQuery: '',
    masterQuery: '',
    ...(savedUi.filters || {})
  };
  if (!savedUi.filters?.warehouseV2) initialFilters.location = '主仓库';
  initialFilters.warehouseV2 = true;
  initialFilters.dnSelectMode = false;
  initialFilters.dnSelectedLines = [];
  // Row/company expansion is a temporary inspection action, not a filter.
  // undefined asks the orders view to apply its risk-based auto-expand defaults;
  // an explicit array (including []) is the user's manual expansion state.
  initialFilters.expandedOrders = undefined;
  initialFilters.expandedCompanies = [];
  initialFilters.expandedPoRows = [];

  const state = {
    route: savedUi.route || 'dashboard',
    scope: savedUi.scope || 'ALL',
    mode: hasGasConfig ? 'live' : 'demo',
    initialLoading: hasGasConfig && !cachedSnap,
    syncing: false,
    lastSyncAt: cachedSnap?.lastSyncAt || '',
    lastError: '',
    inspected: null,
    config: initialCfg,
    queue: readStorageJson(localStore, QUEUE_KEY, []),
    data: hasGasConfig ? (normalizeCatalog(cachedSnap?.data) || structuredClone(EMPTY_DATA)) : normalizeCatalog({...createMockData(),Lot_Ledger_Link:[]}),
    filters: initialFilters
  };

  let lastDataSig = JSON.stringify(state.data);

  function persistUiState() {
    const { dnSelectMode: _m, dnSelectedLines: _l, expandedOrders: _eo, expandedCompanies: _ec, expandedPoRows: _ep, ...persistedFilters } = state.filters;
    const payload = {
      route: state.route,
      scope: state.scope,
      filters: persistedFilters
    };
    writeStorageJson(sessionStore, UI_STATE_KEY, payload);
    writeStorageJson(localStore, UI_STATE_KEY, payload);
  }

  function notify(meta = {}) {
    persistUiState();
    if (typeof onChange === 'function') onChange(state, meta);
  }

  let epoch=0;
  // Keep personal credentials outside queued requests, persisted drafts and retries.
  const lotKeys=new Map();
  const lane=createWriteLane((action,body,id)=>gasCaller(state.config,action,
    action==='saveLotCatalog'?{...body,Lot_Key:lotKeys.get(id)}:body,id));
  let pendingRefresh;
  function refresh(options={}){
    const current=fetchSnapshot(options);
    pendingRefresh=current;
    const clear=()=>{if(pendingRefresh===current)pendingRefresh=null};
    current.then(clear,clear);
    return current;
  }

  async function ensureProductionVersion(){
    if(state.mode!=='live')return true;
    if(pendingRefresh)await pendingRefresh;
    else if(!(Number(state.schemaVersion)>=3)||state.lastError)await refresh();
    return state.mode==='live'&&!state.lastError&&Number(state.schemaVersion)>0;
  }

  async function fetchSnapshot(options = {}) {
    if(pendingBgSyncCount)return {ok:false,busy:true};
    const background = options.background === true;
    const ticket=++epoch;
    if (state.config && state.config.gasUrl && state.config.token) {
      const wasInitial = state.initialLoading;
      state.syncing = true;
      state.mode = 'live';
      // S0: 请求进行中仅更新顶栏同步状态，绝不触碰或清空主界面排版
      notify({ syncStatusOnly: !wasInitial });
      try {
        const connection=state.config;
        const res = await gasCaller(connection, 'getBootstrapData');
        if(ticket!==epoch||state.config!==connection)return {ok:false};
        if(!connection.spreadsheetId && res.spreadsheetId) connection.spreadsheetId=res.spreadsheetId;
        state.schemaVersion = res.schemaVersion;
        normalizeCatalog(res.data);
        const nextSig = JSON.stringify(res.data);
        const unchanged = !wasInitial && nextSig === lastDataSig;
        state.data = res.data;
        lastDataSig = nextSig;
        state.mode = 'live';
        state.initialLoading = false;
        state.lastSyncAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        state.lastError = '';
        state.syncing = false;
        saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
        // S0: 若快照内容完全未变，仅更新顶栏同步状态与时间戳，0 主区 DOM 重绘
        notify({ syncStatusOnly: unchanged, unchanged, background });
        return { ok: true, mode: 'live', unchanged };
      } catch (err) {
        if(ticket!==epoch)return {ok:false};
        state.syncing = false;
        state.initialLoading = false;
        state.lastError = err.message || '连接失败';
        state.mode = 'live';
        notify({ syncStatusOnly: !wasInitial || background, background });
        return { ok: false, mode: 'live', error: state.lastError };
      }
    }
    state.mode = 'demo';
    state.initialLoading = false;
    lastDataSig = JSON.stringify(state.data);
    notify({ background });
    return { ok: true, mode: 'demo' };
  }

  const seqFloor = {};

  function nextLocalSeqId(list, field, prefix) {
    const re = new RegExp(`^${prefix}-(\\d{1,6})$`);
    let max = seqFloor[prefix] || 0;
    for (const row of (list || [])) {
      const m = String(row[field] || '').trim().match(re);
      if (m && Number(m[1]) > max) max = Number(m[1]);
    }
    const next = max + 1;
    seqFloor[prefix] = next;
    return `${prefix}-${String(next).padStart(3, '0')}`;
  }

  function nextLocalOrderId() {
    const ym = businessDate().slice(0, 7).replace('-', '');
    const prefix = `ORD-${ym}-`;
    let max = seqFloor[prefix] || 0;
    for (const o of (state.data.Order_Master || [])) {
      const s = String(o.Order_ID || '').trim();
      if (s.startsWith(prefix)) {
        const n = Number(s.slice(prefix.length));
        if (n > 0 && n < 100000 && n > max) max = n;
      }
    }
    const next = max + 1;
    seqFloor[prefix] = next;
    return `${prefix}${String(next).padStart(3, '0')}`;
  }

  function applyLocalMutation(action, payload, state = liveState) {
    const today = businessDate();

    if(action==='recordProduction'){
      if(['finish','finishReturn'].includes(payload.op)&&String(payload.tag||'').trim())throw Error('生产完工产出不再手工填写旧规格备注');
      const d=state.data, o=d.Order_Master.find(o=>o.Order_ID===payload.order);
      if(!o||Number(o.Record_Version||1)!==Number(payload.version))throw Error('请刷新生产单');
      const plan=planProduction(d,payload,createRequestId('PROD'));
      if(plan.additions)d.Order_Line.push(...plan.additions);
      for(const row of plan.rows){
        row.Ledger_ID=nextLocalSeqId(d.Inventory_Ledger,'Ledger_ID','LED');
        d.Inventory_Ledger.push(row);
      }
      for(const u of plan.updates)Object.assign(d.Order_Line.find(l=>l.Order_Line_ID===u.id),u.patch);
      Object.assign(o,plan.order,{Record_Version:Number(payload.version)+1});
      return plan;
    }
    if (action === 'recordSubcontract') {
      const data = state.data;
      const ledger = planSubcontract(data, payload, createRequestId('SUB'));
      for (const row of ledger) {
        row.Ledger_ID = nextLocalSeqId(data.Inventory_Ledger,'Ledger_ID','LED');
        data.Inventory_Ledger.push(row);
      }
      if (payload.op === 'receive') {
        const l = data.Order_Line.find(l => l.Order_Line_ID === payload.line);
        l.Fulfilled_Qty = Number(l.Fulfilled_Qty || 0) + Number(payload.qty);
        l.Line_Status = l.Fulfilled_Qty >= l.Requested_Qty ? 'Done' : 'Partial';
        data.Order_Master.find(o => o.Order_ID === l.Order_ID).Status =
          data.Order_Line.filter(x => x.Order_ID === l.Order_ID && x.Line_Status !== 'Cancelled').every(x => x.Line_Status === 'Done') ? 'Done' : 'Partial';
      }
      return {ledger};
    }
    if (action === 'saveItem') {
      const raw = payload.item ? { ...payload.item } : { ...payload };
      delete raw.bomLines;
      delete raw.syncBom;
      const isArchiving = raw.Is_Archived === true || String(raw.Is_Archived).toUpperCase() === 'TRUE';
      const itemId = raw.Item_ID || nextLocalSeqId(state.data.Item_Master, 'Item_ID', 'ITM');

      if (isArchiving) {
        const netStock = (state.data.Inventory_Ledger || [])
          .filter(r => r.Item_ID === itemId)
          .reduce((s, r) => s + parseNum(r.Qty_Delta), 0);
        if (netStock !== 0) {
          throw new Error(`当前在库数量不为 0（${netStock}），无法归档；请先清库或改为「已停用 (Deprecated)」`);
        }
        const ordersById = Object.fromEntries((state.data.Order_Master || []).map(o => [o.Order_ID, o]));
        const hasOpenLine = (state.data.Order_Line || []).some(l =>
          l.Item_ID === itemId &&
          l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled' &&
          ordersById[l.Order_ID] &&
          ordersById[l.Order_ID].Status !== 'Done' && ordersById[l.Order_ID].Status !== 'Cancelled'
        );
        if (hasOpenLine) {
          throw new Error('该物料存在未完结单据明细引用，请先处理单据或改为「已停用 (Deprecated)」');
        }
        state.data.Item_Master = state.data.Item_Master.filter(i => i.Item_ID !== itemId);
        state.data.BOM_Recipe = state.data.BOM_Recipe.filter(b => b.Parent_Item_ID !== itemId);
        return { item: { ...raw, Item_ID: itemId, Is_Archived: true } };
      }

      if (String(raw.Status || 'Active') === 'Active') {
        const dup = findDuplicateActiveItemName(state.data.Item_Master, raw.Item_Name, itemId);
        if (dup) throw new Error(`启用态已存在同名物料「${dup.Item_Name} (${dup.Item_ID})」，请使用批次标签或区分世代命名`);
      }

      const idx = state.data.Item_Master.findIndex(i => i.Item_ID === itemId);
      let savedItem;
      if (idx >= 0) {
        const prev = state.data.Item_Master[idx];
        savedItem = { ...prev, ...raw, Item_ID: itemId, Record_Version: parseNum(prev.Record_Version || 1) + 1 };
        state.data.Item_Master[idx] = savedItem;
      } else {
        savedItem = { Status: 'Active', ...raw, Item_ID: itemId, Record_Version: 1 };
        state.data.Item_Master.push(savedItem);
      }

      if (payload.syncBom || Array.isArray(payload.bomLines)) {
        const incoming = Array.isArray(payload.bomLines) ? payload.bomLines : [];
        const seen = new Set();
        for (const b of incoming) {
          const cid = String(b.Child_Item_ID || '').trim();
          if (!cid) throw new Error('BOM 子料不能为空');
          if (cid === itemId) throw new Error('BOM 子料不能引用父项物料自身');
          if (seen.has(cid)) throw new Error(`同一父项 BOM 中不能重复添加相同子料 (${cid})`);
          seen.add(cid);
        }
        const prevParentBom = state.data.BOM_Recipe.filter(b => b.Parent_Item_ID === itemId);
        const existingRecipes=state.data.BOM_Recipe;
        state.data.BOM_Recipe = state.data.BOM_Recipe.filter(b => b.Parent_Item_ID !== itemId);
        const synced = incoming.map(b => {
          const prevHit = (b.Recipe_ID && prevParentBom.find(x => x.Recipe_ID === b.Recipe_ID)) ||
            prevParentBom.find(x => x.Child_Item_ID === b.Child_Item_ID);
          return {
            Recipe_ID: prevHit?.Recipe_ID || nextLocalSeqId(existingRecipes, 'Recipe_ID', 'BOM'),
            Parent_Item_ID: itemId,
            Child_Item_ID: b.Child_Item_ID,
            Supply_Mode: b.Supply_Mode || 'COMPANY',
            Qty_Per_Unit: Math.max(1, parseNum(b.Qty_Per_Unit || 1)),
            Is_Optional: b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE',
            Notes: String(b.Notes || '').trim()
          };
        });
        for (const row of synced) state.data.BOM_Recipe.push(row);
        return { item: savedItem, bomLines: synced };
      }
      return { item: savedItem };
    }

    if(action==='saveEmployee'){
      const list=state.data.Employee_Master??=[];
      const index=list.findIndex(e=>e.Employee_ID===payload.Employee_ID);
      const employee={...payload,Employee_ID:payload.Employee_ID||nextLocalSeqId(list,'Employee_ID','EMP'),Record_Version:Number(payload.Record_Version||0)+1};
      if(index<0)list.push(employee);else list[index]=employee;
      return {employee};
    }
    if (action === 'savePartner') {
      const pid = payload.Partner_ID || nextLocalSeqId(state.data.Partner_Master, 'Partner_ID', 'PRT');
      const isArchiving = payload.Is_Archived === true || String(payload.Is_Archived).toUpperCase() === 'TRUE';
      if (isArchiving) {
        const hasOpenOrd = (state.data.Order_Master || []).some(o =>
          o.Partner_ID === pid && o.Status !== 'Done' && o.Status !== 'Cancelled'
        );
        if (hasOpenOrd) throw new Error('该伙伴仍有未完结单据，请先完结或取消单据后再归档');
        state.data.Partner_Master = state.data.Partner_Master.filter(p => p.Partner_ID !== pid);
        return { partner: { ...payload, Partner_ID: pid, Is_Archived: true } };
      }
      const idx = state.data.Partner_Master.findIndex(p => p.Partner_ID === pid);
      const saved = idx >= 0
        ? { ...state.data.Partner_Master[idx], ...payload, Partner_ID: pid, Record_Version: parseNum(state.data.Partner_Master[idx].Record_Version || 1) + 1 }
        : { ...payload, Partner_ID: pid, Record_Version: 1 };
      if (idx >= 0) state.data.Partner_Master[idx] = saved;
      else state.data.Partner_Master.push(saved);
      return { partner: saved };
    }

    if (action === 'saveContact') {
      const cid = payload.Contact_ID || nextLocalSeqId(state.data.Contact_Master, 'Contact_ID', 'CNT');
      const isArchiving = payload.Is_Archived === true || String(payload.Is_Archived).toUpperCase() === 'TRUE';
      if (isArchiving) {
        state.data.Contact_Master = state.data.Contact_Master.filter(c => c.Contact_ID !== cid);
        return { contact: { ...payload, Contact_ID: cid, Is_Archived: true } };
      }
      const isDef = payload.Is_Default === true || String(payload.Is_Default).toUpperCase() === 'TRUE';
      const idx = state.data.Contact_Master.findIndex(c => c.Contact_ID === cid);
      const saved = idx >= 0
        ? { ...state.data.Contact_Master[idx], ...payload, Contact_ID: cid, Is_Default: isDef, Record_Version: parseNum(state.data.Contact_Master[idx].Record_Version || 1) + 1 }
        : { ...payload, Contact_ID: cid, Is_Default: isDef, Record_Version: 1 };
      if (idx >= 0) state.data.Contact_Master[idx] = saved;
      else state.data.Contact_Master.push(saved);
      if (isDef) {
        for (const c of state.data.Contact_Master) {
          if (c.Partner_ID === saved.Partner_ID && c.Contact_ID !== cid) c.Is_Default = false;
        }
      }
      return { contact: saved };
    }

    if (action === 'saveBomRecipe') {
      if (String(payload.Parent_Item_ID) === String(payload.Child_Item_ID)) {
        throw new Error('BOM 子料不能引用父项物料自身');
      }
      const dup = state.data.BOM_Recipe.find(b =>
        b.Recipe_ID !== (payload.Recipe_ID || '') &&
        b.Parent_Item_ID === payload.Parent_Item_ID &&
        b.Child_Item_ID === payload.Child_Item_ID
      );
      if (dup) throw new Error(`该父项下已存在相同子料配方 (${dup.Recipe_ID})，请直接编辑原定额`);
      const rid = payload.Recipe_ID || nextLocalSeqId(state.data.BOM_Recipe, 'Recipe_ID', 'BOM');
      const idx = state.data.BOM_Recipe.findIndex(b => b.Recipe_ID === rid);
      const saved = {
        ...(idx >= 0 ? state.data.BOM_Recipe[idx] : {}),
        ...payload,
        Recipe_ID: rid,
        Qty_Per_Unit: Math.max(1, parseNum(payload.Qty_Per_Unit || 1)),
        Is_Optional: payload.Is_Optional === true || String(payload.Is_Optional).toUpperCase() === 'TRUE'
      };
      if (idx >= 0) state.data.BOM_Recipe[idx] = saved;
      else state.data.BOM_Recipe.push(saved);
      return { recipe: saved };
    }

    if (action === 'deleteBomRecipe') {
      state.data.BOM_Recipe = state.data.BOM_Recipe.filter(b => b.Recipe_ID !== payload.Recipe_ID);
      return { deleted: true, Recipe_ID: payload.Recipe_ID };
    }

    if (action === 'saveCustomerPO') return saveCustomerPOLocal(state.data, payload);

    if (action === 'convertCustomerPO') return convertCustomerPOLocal(state.data, payload);

    if (action === 'saveOrder') {
      const ordIn = { ...(payload.order || payload) };
      const policy=orderPolicy(ordIn.Order_Category);
      if(payload.inlinePartner?.Partner_Name&&!policy.allowedPartnerRoles.includes(payload.inlinePartner.Partner_Type||'Customer'))
        throw Error(`${policy.roleLabel}不能选择该商业角色的新伙伴`);
      let createdPartner = null;
      let createdContact = null;
      if (payload.inlinePartner?.Partner_Name) {
        const pRes = applyLocalMutation('savePartner', payload.inlinePartner);
        createdPartner = pRes.partner;
        ordIn.Partner_ID = createdPartner.Partner_ID;
      }
      if (payload.inlineContact?.Contact_Name) {
        const cRes = applyLocalMutation('saveContact', {
          ...payload.inlineContact,
          Partner_ID: payload.inlineContact.Partner_ID || ordIn.Partner_ID
        });
        createdContact = cRes.contact;
        ordIn.Contact_ID = createdContact.Contact_ID;
      }
      if(policy.allowedPartnerRoles.length){
        const partner=(state.data.Partner_Master||[]).find(p=>p.Partner_ID===ordIn.Partner_ID);
        if(!partner)throw Error(`请选择有效的${policy.roleLabel}`);
        if(!partnerRoleAllowed(ordIn.Order_Category,partner.Partner_Type))
          throw Error(`${policy.roleLabel}的商业角色不符，仅可选择：${policy.allowedPartnerRoles.join(' / ')}`);
      }
      if(ordIn.Order_Category==='SUBCONTRACT'){
        const bad=(payload.lines||[]).map(line=>({line,check:subcontractEligibility(state.data,line.Item_ID)})).find(row=>row.line.Line_Status!=='Cancelled'&&!row.check.ok);
        if(bad)throw Error(bad.check.message);
      }
      const oid = ordIn.Order_ID || nextLocalOrderId();
      if (ordIn.Is_Archived === true || String(ordIn.Is_Archived).toUpperCase() === 'TRUE') {
        state.data.Order_Master = state.data.Order_Master.filter(o => o.Order_ID !== oid);
        return { order: { ...ordIn, Order_ID: oid, Is_Archived: true } };
      }
      const contactId=String(ordIn.Contact_ID||'').trim();
      if(contactId&&!['INTERNAL','PRODUCTION'].includes(ordIn.Order_Category)){
        const contact=(state.data.Contact_Master||[]).find(c=>c.Contact_ID===contactId);
        if(!contact||contact.Partner_ID!==String(ordIn.Partner_ID||''))
          throw Error('所选联系人不属于当前交付对象，请重新选择联系人');
      }
      const existingIdx = state.data.Order_Master.findIndex(o => o.Order_ID === oid);
      if (ordIn.Order_Category === 'SO_FORMAL' && ordIn.PO_ID) {
        const checked = validateOrderAgainstPO(state.data, { poId: ordIn.PO_ID, orderId: existingIdx >= 0 ? oid : '', lines: payload.lines || [] });
        if (!checked.ok) throw Error(checked.message);
        ordIn.External_Order_No = checked.po.PO_No;
        ordIn.Contract_Company_ID = checked.po.Company_ID;
      }
      let savedOrder;
      if (existingIdx >= 0) {
        const prev = state.data.Order_Master[existingIdx];
        savedOrder = {
          ...prev,
          ...ordIn,
          Order_ID: oid,
          Record_Version: parseNum(prev.Record_Version || 1) + 1
        };
        state.data.Order_Master[existingIdx] = savedOrder;
      } else {
        savedOrder = { ...ordIn, Order_ID: oid, Record_Version: 1 };
        state.data.Order_Master.unshift(savedOrder);
      }
      const savedLines=[];
      if (Array.isArray(payload.lines)) {
        for (const line of payload.lines) {
          const lid = line.Order_Line_ID || nextLocalSeqId(state.data.Order_Line, 'Order_Line_ID', 'OL');
          const lIdx = state.data.Order_Line.findIndex(l => l.Order_Line_ID === lid);
          const originalLine=lIdx>=0?state.data.Order_Line[lIdx]:null;
          const req = line.Line_Status==='Cancelled' && line.Requested_Qty===0 ? 0 : Math.max(1, parseNum(line.Requested_Qty || 1));
          const ful = parseNum(line.Fulfilled_Qty ?? (lIdx >= 0 ? state.data.Order_Line[lIdx].Fulfilled_Qty : 0));
          const computedStatus = line.Line_Status === 'Cancelled'
            ? 'Cancelled'
            : (ful >= req ? 'Done' : (ful > 0 ? 'Partial' : 'Open'));
          const nextLine = {
            ...(lIdx >= 0 ? state.data.Order_Line[lIdx] : {}),
            ...line,
            Order_Line_ID: lid,
            Order_ID: oid,
            Requested_Qty: req,
            Fulfilled_Qty: ful,
            Spec_Variant: originalLine?.Spec_Variant||'',
            ...configRequirement(state.data,savedOrder.Order_Category,line,originalLine),
            Line_Status: computedStatus
          };
          if (savedOrder.PO_ID) {
            const pl = (state.data.Customer_PO_Line || []).find(l => l.PO_ID === savedOrder.PO_ID && l.Item_ID === line.Item_ID && String(l.Line_Status || 'Active') === 'Active');
            if (!pl) throw Error(`${line.Item_ID} 不在 ${ordIn.External_Order_No || savedOrder.PO_ID} 的白名单中`);
            nextLine.PO_Line_ID = pl.PO_Line_ID;
          }
          if(ordIn.Order_Category==='SUBCONTRACT' && computedStatus!=='Cancelled'){
            const frozen=state.data.Subcontract_BOM ||= [];
            const existing=frozen.find(r=>r.Order_Line_ID===lid);
            if(existing && existing.Item_ID!==line.Item_ID) throw Error('委外明细已冻结');
            if(!existing) frozen.push({Order_Line_ID:lid,Item_ID:line.Item_ID,
              Recipe_JSON:JSON.stringify(state.data.BOM_Recipe.filter(r=>r.Parent_Item_ID===line.Item_ID))});
          }
          savedLines.push(nextLine);
          if (lIdx >= 0) state.data.Order_Line[lIdx] = nextLine;
          else state.data.Order_Line.push(nextLine);
        }
        rollupLocalOrderStatus(state.data, oid);
      }
      if (payload.convertFromOrderId) {
        const src = state.data.Order_Master.find(o => o.Order_ID === payload.convertFromOrderId);
        if (src && src.Status !== 'Cancelled') {
          const prevBg = String(src.Purpose_Background || '').trim();
          const tag = `[已转化为正式订单 ${oid}]`;
          src.Status = 'Cancelled';
          src.Purpose_Background = prevBg.includes(tag) ? prevBg : (prevBg ? `${prevBg} ${tag}` : tag);
        }
      }
      return {
        order: savedOrder, lines:savedLines,
        ...(createdPartner ? { partner: createdPartner } : {}),
        ...(createdContact ? { contact: createdContact } : {})
      };
    }

    if (action === 'saveShipment') {
      const sid = payload.Shipment_ID || nextLocalSeqId(state.data.Shipment_Header, 'Shipment_ID', 'SHP');
      if (payload.Is_Archived === true || String(payload.Is_Archived).toUpperCase() === 'TRUE') {
        state.data.Shipment_Header = state.data.Shipment_Header.filter(s => s.Shipment_ID !== sid);
        return { shipment: { ...payload, Shipment_ID: sid, Is_Archived: true } };
      }
      const idx = state.data.Shipment_Header.findIndex(s => s.Shipment_ID === sid);
      const base = idx >= 0 ? state.data.Shipment_Header[idx] : {};
      const merged = { ...base, ...payload, Shipment_ID: sid };
      if (merged.Tracking_No && (!merged.Logistics_Status || merged.Logistics_Status === 'Pending')) {
        merged.Logistics_Status = 'In_Transit';
      }
      if (idx >= 0) state.data.Shipment_Header[idx] = merged;
      else state.data.Shipment_Header.push(merged);
      return { shipment: merged };
    }

    if (action === 'recordInbound') {
      const items = normalizeLocalParcelItems(payload);
      let shpId = '';
      if (payload.Tracking_No || items.length > 1) {
        shpId = nextLocalSeqId(state.data.Shipment_Header, 'Shipment_ID', 'SHP');
        state.data.Shipment_Header.push({
          Shipment_ID: shpId, Direction: 'INBOUND', Carrier: payload.Carrier || '顺丰',
          Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
          Partner_ID: payload.Partner_ID || '', Shipping_Address_Snapshot: payload.Location_Holder || '主仓库',
          Logistics_Status: 'Delivered', Notes: payload.Notes || ''
        });
      }
      const written = [];
      for (const it of items) {
        const rec = {
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today,
          Movement_Type: payload.Movement_Type || '101_PO_IN',
          Item_ID: it.Item_ID, Lot_Spec_Tag: '',
          Qty_Delta: it.Qty, Location_Holder: it.Location_Holder || payload.Location_Holder || '主仓库',
          Ref_Order_ID: it.Ref_Order_ID || '', Ref_Order_Line_ID: it.Ref_Order_Line_ID || '',
          Shipment_ID: shpId, Source_Channel: payload.Source_Channel || '', Notes: payload.Notes || ''
        };
        state.data.Inventory_Ledger.push(rec);
        written.push(rec);
        if(it.Structured_Receipt){
          const d=state.data,policy=(d.Item_Lot_Policy||[]).find(r=>r.Item_ID===it.Item_ID),open=!policy||policy.Enabled!==false,allowed=n=>open&&(!policy||policy[n]!==false);
          const note=it.Receipt_Note||'';if(note.length>1000)throw Error('入库备注不能超过 1000 字符');
          if(note&&!allowed('Note_Enabled'))throw Error(it.Item_ID+' 未启用来料备注字段');
          if(it.Variant_ID&&!allowed('Variant_Enabled'))throw Error(it.Item_ID+' 未启用配置字段');
          if(it.Source_ID&&!allowed('Source_Enabled'))throw Error(it.Item_ID+' 未启用来料来源字段');
          if((it.Lot_ID||it.Vendor_Lot||it.Vendor_Date)&&!allowed('Lot_Enabled'))throw Error(it.Item_ID+' 未启用供应商批次字段');
          const variant=(d.Item_Variant||[]).find(r=>r.Variant_ID===it.Variant_ID&&r.Item_ID===it.Item_ID&&r.Enabled!==false);if(it.Variant_ID&&!variant)throw Error(it.Item_ID+' 的配置不属于该料号或未启用');
          const source=(d.Item_Approved_Source||[]).find(r=>r.Source_ID===it.Source_ID&&r.Item_ID===it.Item_ID&&r.Enabled!==false&&r.Approval==='APPROVED');if(it.Source_ID&&!source)throw Error(it.Item_ID+' 的来源不属于该料号或未获批准');
          let lot=null,effectiveSource=it.Source_ID;
          if(it.Lot_ID){lot=(d.Lot_Master||[]).find(r=>r.Lot_ID===it.Lot_ID&&r.Item_ID===it.Item_ID);if(!lot)throw Error(it.Item_ID+' 的批次不属于该料号');if(it.Source_ID&&lot.Source_ID&&it.Source_ID!==lot.Source_ID)throw Error('所选来源与批次来源不一致');effectiveSource=effectiveSource||lot.Source_ID||''}
          else if(it.Vendor_Lot){
            if(!it.Vendor_Date&&it.Vendor_Date_Type||it.Vendor_Date&&!['PRODUCTION','DELIVERY'].includes(it.Vendor_Date_Type))throw Error('请选择供应商日期类型');
            if(it.Vendor_Date&&!/^\d{4}-\d{2}-\d{2}$/.test(it.Vendor_Date))throw Error('供应商日期格式无效');
            const key=v=>String(v||'').trim().normalize('NFKC').toLowerCase().replace(/\s+/g,' ');(d.Lot_Master??=[]);
            if(d.Lot_Master.some(r=>r.Item_ID===it.Item_ID&&r.Origin==='BUY'&&(r.Source_ID||'')===effectiveSource&&key(r.Vendor_Lot)===key(it.Vendor_Lot)))throw Error(it.Item_ID+' 的该来源批号已登记，请下拉选择');
            lot={Lot_ID:createRequestId('LOT'),Item_ID:it.Item_ID,Origin:'BUY',Source_ID:effectiveSource,Vendor_Lot:it.Vendor_Lot,Vendor_Date:it.Vendor_Date||'',Vendor_Date_Type:it.Vendor_Date?it.Vendor_Date_Type:'',Operator_ID:'WebWorkbench',Record_Version:1};d.Lot_Master.push(lot);
          }
          if(it.Vendor_Date&&!it.Vendor_Lot&&!it.Lot_ID)throw Error('供应商日期必须随供应商批次填写');
          if(effectiveSource&&!d.Item_Approved_Source?.some(r=>r.Item_ID===it.Item_ID&&r.Source_ID===effectiveSource&&r.Enabled!==false&&r.Approval==='APPROVED'))throw Error('所选批次来源未获批准或已停用');
          (d.Lot_Ledger_Link??=[]).push({Link_ID:createRequestId('LL'),Item_ID:it.Item_ID,Lot_ID:lot?.Lot_ID||'',Ledger_ID:rec.Ledger_ID,Variant_ID:variant?.Variant_ID||'',Source_ID:effectiveSource||'',Qty:it.Qty,Quality:'',Receipt_Date:rec.Txn_Date,Original_Tag:note,Enabled:true,Void_Reason:'',Operator_ID:'WebWorkbench',Record_Version:1})
        }
        bumpLocalOrderLine(state.data, it.Ref_Order_Line_ID, it.Qty);
      }
      return { ledger: written };
    }

    if (action === 'recordOutbound') {
      const items = normalizeLocalParcelItems(payload);
      const shpId = nextLocalSeqId(state.data.Shipment_Header, 'Shipment_ID', 'SHP');
      const shipment = {
        Shipment_ID: shpId, Direction: 'OUTBOUND', Carrier: payload.Carrier || '顺丰',
        Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
        Partner_ID: payload.Partner_ID || '', Contact_ID: payload.Contact_ID || '',
        Sender_Company:payload.Sender_Company||'', Sender_Name:payload.Sender_Name||'',
        Sender_Address:payload.Sender_Address||'', Sender_Phone:payload.Sender_Phone||'',
        Ship_To_Partner_ID: String(payload.Ship_To_Partner_ID||'').trim(),
        Ship_To_Company: String(payload.Ship_To_Company||'').trim(),
        Ship_To_Name: String(payload.Ship_To_Name||'').trim(),
        Ship_To_Phone: String(payload.Ship_To_Phone||'').trim(),
        Shipping_Address_Snapshot: payload.Shipping_Address_Snapshot || '',
        Logistics_Status: payload.Tracking_No ? 'In_Transit' : 'Pending', Notes: payload.Notes || ''
      };
      state.data.Shipment_Header.push(shipment);
      const written = [];
      for (const it of items) {
        const loc = it.Location_Holder || payload.Location_Holder || '主仓库';
        if (payload.Auto_Zero_In) {
          state.data.Inventory_Ledger.push({
            Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '102_FREE_IN',
            Item_ID: it.Item_ID, Lot_Spec_Tag: cleanLotTag(it.Lot_Spec_Tag),
            Qty_Delta: it.Qty, Location_Holder: loc,
            Shipment_ID: shpId, Source_Channel: '无源直发自动补录', Notes: '[系统防呆自动补录] ' + (payload.Notes || '')
          });
        }
        const outRec = {
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '201_DIRECT_OUT',
          Item_ID: it.Item_ID, Lot_Spec_Tag: cleanLotTag(it.Lot_Spec_Tag),
          Qty_Delta: -it.Qty, Location_Holder: loc,
          Holder_Person:loc==='个人借用仓'?String(payload.Holder_Person||'').trim():'',
          Business_Type:loc==='个人借用仓'?'PERSONAL_SHIPMENT':it.Ref_Order_ID?'CUSTOMER_SHIPMENT':'DIRECT_SHIPMENT',
          Ref_Order_ID: it.Ref_Order_ID || '', Ref_Order_Line_ID: it.Ref_Order_Line_ID || '',
          Shipment_ID: shpId, Source_Channel: '发货出库', Notes: payload.Notes || ''
        };
        state.data.Inventory_Ledger.push(outRec);
        written.push(outRec);
        bumpLocalOrderLine(state.data, it.Ref_Order_Line_ID, it.Qty);
      }
      return { shipment, ledger: written };
    }

    if (action === 'recordAssembly') {
      if(String(payload.Lot_Spec_Tag||'').trim())throw Error('组装完工不再手工填写旧规格备注');
      const batchId = 'ASSY-' + (payload.Txn_Date || today).replace(/-/g, '') + '-' + String(state.data.Inventory_Ledger.length+1).padStart(6,'0');
      for (const comp of (payload.Components || [])) {
        state.data.Inventory_Ledger.push({
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '301_ASSY_CONSUME',
          Item_ID: comp.Item_ID, Lot_Spec_Tag: cleanLotTag(comp.Lot_Spec_Tag),
          Qty_Delta: -Math.abs(parseNum(comp.Qty || 1)), Location_Holder: payload.Location_Holder || '主仓库',
          Assembly_Batch_ID: batchId, Source_Channel: '内部组装', Notes: '组装耗料'
        });
      }
      state.data.Inventory_Ledger.push({
        Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '302_ASSY_PRODUCE',
        Item_ID: payload.Parent_Item_ID, Lot_Spec_Tag: cleanLotTag(payload.Lot_Spec_Tag),
        Qty_Delta: Math.abs(parseNum(payload.Produce_Qty || 1)), Location_Holder: payload.Location_Holder || '主仓库',
        Assembly_Batch_ID: batchId, Source_Channel: '内部组装', Notes: payload.Notes || '组装完工'
      });
      return { assemblyBatchId: batchId };
    }

    if(action==='changeLoanTerms'){
      const log=loanChange(loans(state.data),payload,loanToday());
      const list=state.data.Loan_Change_Log??=[];
      list.push({...log,Created_At:new Date().toISOString(),Change_ID:'LC-'+(list.length+1)});
      return {change:log};
    }
    if(action==='disposeScrap'){
      const ledger=state.data.Inventory_Ledger;
      const src=ledger.find(r=>r.Ledger_ID===payload.Ledger_ID);
      const qty=Number(payload.Qty);
      if(src?.Business_Type!=='SCRAP_MOVE'||src.Location_Holder!=='报废仓'||!Number.isSafeInteger(qty)||qty<=0||
        qty>scrapRemaining(ledger,src)||!String(payload.Reason||'').trim())throw Error('请核对报废凭证、处置数量和原因');
      ledger.push({Ledger_ID:nextLocalSeqId(ledger,'Ledger_ID','LED'),Txn_Date:today,Item_ID:src.Item_ID,
        Lot_Spec_Tag:src.Stock_Key,Movement_Type:'402_SCRAP_DISPOSAL',Location_Holder:'报废仓',
        Qty_Delta:-qty,Business_Type:'SCRAP_DISPOSAL',Related_Ledger_ID:src.Ledger_ID,
        Source_Channel:'报废处置',Notes:src.Ledger_ID+' | '+payload.Reason});
      return;
    }
    if(action==='recordTransferBatch'){
      for(const r of payload.Items)applyLocalMutation('recordTransferOrAdjust',{...payload,...r,Items:undefined},state);
      return {ok:true};
    }
    if (action === 'recordTransferOrAdjust') {
      const qty = parseNum(payload.Qty || 0);
      const holderPerson = String(payload.Holder_Person || '').trim();
      if (payload.Movement_Type === '202_INTERNAL_MOVE') {
        const abs = Math.abs(qty);
        const moveId = 'MOVE-' + Date.now()+'-'+state.data.Inventory_Ledger.length;
        state.data.Inventory_Ledger.push({
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
          Movement_Group_ID: moveId,
          Item_ID: payload.Item_ID, Lot_Spec_Tag: cleanLotTag(payload.Lot_Spec_Tag),
          Related_Ledger_ID:payload.From_Location==='个人借用仓'?resolveLoan(loans(state.data),payload):'',
          Qty_Delta: -abs, Location_Holder: payload.From_Location || '主仓库',
          Holder_Person: holderPerson, Operator_Person:String(payload.Operator_Person||"").trim(),
          Ref_Order_ID: payload.Ref_Order_ID || '', Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '',
          Business_Type:payload.To_Location==='报废仓'?'SCRAP_MOVE':payload.From_Location==='个人借用仓'?'PERSONAL_RETURN':payload.To_Location==='个人借用仓'?'PERSONAL_BORROW':'INTERNAL_MOVE',
          Source_Channel: payload.To_Location==='报废仓'?'报废调入':'内部调拨', Notes: '调拨转出至 ' + (payload.To_Location || '实验室') + (payload.Notes?' | '+payload.Notes:'')
        });
        state.data.Inventory_Ledger.push({
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
          Movement_Group_ID: moveId,
          Item_ID: payload.Item_ID, Lot_Spec_Tag: cleanLotTag(payload.Lot_Spec_Tag),
          ...(payload.To_Location==='个人借用仓'?loanFields(payload):{}),
          Qty_Delta: abs, Location_Holder: payload.To_Location || '实验室',
          Holder_Person: holderPerson, Operator_Person:String(payload.Operator_Person||"").trim(),
          Ref_Order_ID: payload.Ref_Order_ID || '', Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '',
          Business_Type:payload.To_Location==='报废仓'?'SCRAP_MOVE':payload.From_Location==='个人借用仓'?'PERSONAL_RETURN':payload.To_Location==='个人借用仓'?'PERSONAL_BORROW':'INTERNAL_MOVE',
          Source_Channel: payload.To_Location==='报废仓'?'报废调入':'内部调拨', Notes: payload.Notes || '调拨接收'
        });
        bumpLocalOrderLine(state.data, payload.Ref_Order_Line_ID, abs);
      } else {
        const location=String(payload.Location_Holder||'').trim();
        if(payload.Movement_Type!=='401_ADJUST'||!location||location==='个人借用仓'||!Number.isSafeInteger(qty)||!qty)
          throw Error('请核对盘点凭证、仓位和非零整数数量');
        state.data.Inventory_Ledger.push({
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '401_ADJUST',
          Item_ID: payload.Item_ID, Lot_Spec_Tag: cleanLotTag(payload.Lot_Spec_Tag),
          Qty_Delta: qty, Location_Holder: location,
          Holder_Person: holderPerson,
          Source_Channel: '盘点修正', Notes: payload.Notes || '盘点盈亏修正'
        });
      }
      return { ok: true };
    }

    if (action === 'createItemRevision') {
      const now = new Date().toISOString();
      const plan = planItemRevision(state.data, { ...payload, Effective_Date: payload.Effective_Date || today });
      const newItemId = nextLocalSeqId(state.data.Item_Master, 'Item_ID', 'ITM');
      const savedItem = { ...plan.newItem, Item_ID: newItemId, Created_At: now, Updated_At: now, Record_Version: 1, Is_Archived: false };
      state.data.Item_Master.push(savedItem);
      const copiedBom = [];
      for (const child of plan.bomChildren) {
        const bomId = nextLocalSeqId(state.data.BOM_Recipe || [], 'Recipe_ID', 'BOM');
        const rec = {
          Recipe_ID: bomId, Parent_Item_ID: newItemId, Child_Item_ID: child.Child_Item_ID,
          Qty_Per_Unit: child.Qty_Per_Unit, Supply_Mode: child.Supply_Mode,
          Is_Optional: child.Is_Optional, Notes: child.Notes
        };
        (state.data.BOM_Recipe = state.data.BOM_Recipe || []).push(rec);
        copiedBom.push(rec);
      }
      if (plan.deprecateOld) {
        const old = state.data.Item_Master.find(r => r.Item_ID === plan.oldItem.Item_ID);
        if (old) old.Status = 'Deprecated';
      }
      const revId = nextLocalSeqId(state.data.Item_Revision || [], 'Revision_ID', 'REV');
      const savedRev = { ...plan.revision, Revision_ID: revId, New_Item_ID: newItemId, Created_At: now };
      (state.data.Item_Revision = state.data.Item_Revision || []).push(savedRev);
      return { item: savedItem, revision: savedRev, copiedBom };
    }

    if (action === 'recordConfigConvert') {
      const now = new Date().toISOString();
      const groupId = 'CONV-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      const plan = planConfigConvert(state.data, { ...payload, Txn_Date: payload.Txn_Date || today }, groupId);
      const ledger = [];
      for (const row of plan.rows) {
        const lid = nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED');
        const { _link, ...rest } = row;
        const rec = { ...rest, Ledger_ID: lid, Created_At: now, Created_By: 'Demo' };
        state.data.Inventory_Ledger.push(rec);
        if (_link) {
          state.data.Lot_Ledger_Link = state.data.Lot_Ledger_Link || [];
          state.data.Lot_Ledger_Link.push({
            Link_ID: 'LL-' + lid, Ledger_ID: lid, Item_ID: rec.Item_ID,
            Variant_ID: _link.Variant_ID || '', Source_ID: _link.Source_ID || '', Lot_ID: _link.Lot_ID || '',
            Qty: Math.abs(Number(rec.Qty_Delta)), Quality: '', Receipt_Date: '', Original_Tag: '',
            Enabled: true, Void_Reason: '', Operator_ID: 'Demo', Created_At: now, Updated_At: now, Record_Version: 1
          });
        }
        ledger.push(rec);
      }
      stockDimensions(state.data);
      return { ledger, groupId };
    }

    if (action === 'updateLedgerMeta') {
      const target = (state.data.Inventory_Ledger || []).find(r => r.Ledger_ID === payload.Ledger_ID);
      if (!target) throw new Error(`未找到流水凭证: ${payload.Ledger_ID}`);
      if(payload.Lot_Spec_Tag!==undefined&&cleanLotTag(payload.Lot_Spec_Tag)!==cleanLotTag(target.Lot_Spec_Tag))throw Error('历史规格备注只在入库时写入，不能通过改备注修改');
      if(payload.Holder_Person!==undefined&&String(payload.Holder_Person||'').trim()!==String(target.Holder_Person||'').trim())throw Error('保管人或领用人不能通过改备注修改，请使用调拨或借还业务');
      if (payload.Source_Channel !== undefined) target.Source_Channel = String(payload.Source_Channel || '').trim();
      if (payload.Notes !== undefined) target.Notes = String(payload.Notes || '').trim();
      return { updated: true, Ledger_ID: payload.Ledger_ID };
    }

    if (action === 'reverseLedgerEntry') {
      const all = state.data.Inventory_Ledger || [];
      const tIdx = all.findIndex(r => r.Ledger_ID === payload.Ledger_ID);
      if (tIdx < 0) throw new Error(`未找到流水凭证: ${payload.Ledger_ID}`);
      const target = all[tIdx];
      if (String(target.Notes || '').includes('[已冲销]') || String(target.Source_Channel || '').includes('红字冲销')) {
        throw new Error('该流水已被冲销或本身即为冲销凭证，请勿重复操作');
      }
      if(!String(payload.Reason||'').trim())throw new Error('请填写具体冲销原因');
      let group = [target];
      if (target.Assembly_Batch_ID) {
        group = all.filter(r => r.Assembly_Batch_ID === target.Assembly_Batch_ID);
      } else if (target.Movement_Type === '202_INTERNAL_MOVE') {
        const mates = target.Movement_Group_ID
          ? all.filter(r=>r!==target&&r.Movement_Group_ID===target.Movement_Group_ID)
          : [all[tIdx - 1], all[tIdx + 1]].filter(Boolean);
        const mate = mates.find(c =>
          c.Movement_Type === '202_INTERNAL_MOVE' &&
          c.Item_ID === target.Item_ID && c.Stock_Key===target.Stock_Key &&
          c.Txn_Date === target.Txn_Date &&
          parseNum(c.Qty_Delta) === -parseNum(target.Qty_Delta) &&
          !String(c.Notes || '').includes('[已冲销]')
        );
        if(!mate)throw Error('未找到调拨配对流水，请核对记录');
        group = [target, mate];
      } else if (target.Movement_Type === '403_CONFIG_CONVERT') {
        const mate = target.Movement_Group_ID
          ? all.find(c => c !== target && c.Movement_Group_ID === target.Movement_Group_ID &&
              c.Movement_Type === '403_CONFIG_CONVERT' && c.Item_ID === target.Item_ID &&
              c.Location_Holder === target.Location_Holder &&
              parseNum(c.Qty_Delta) === -parseNum(target.Qty_Delta) &&
              !String(c.Notes || '').includes('[已冲销]'))
          : null;
        if (!mate) throw Error('未找到配置转换配对流水，请核对记录');
        group = [target, mate];
      }
      const reasonText = payload.Reason ? ` · 原因: ${String(payload.Reason).trim()}` : '';
      const revRows = [];
      for (const orig of group) {
        orig.Notes = `${String(orig.Notes || '').trim()} [已冲销]`.trim();
        const rev = {
          Ledger_ID: nextLocalSeqId(state.data.Inventory_Ledger, 'Ledger_ID', 'LED'),
          Txn_Date: today,
          Movement_Type: orig.Movement_Type,
          Item_ID: orig.Item_ID,
          Lot_Spec_Tag: orig.Stock_Key,
          Qty_Delta: -parseNum(orig.Qty_Delta),
          Location_Holder: orig.Location_Holder || '主仓库',
          Holder_Person: orig.Holder_Person || '',
          Ref_Order_ID: orig.Ref_Order_ID || '',
          Ref_Order_Line_ID: orig.Ref_Order_Line_ID || '',
          Shipment_ID: orig.Shipment_ID || '',
          Assembly_Batch_ID: orig.Assembly_Batch_ID ? `${orig.Assembly_Batch_ID}-REV` : '',
          Business_Type:'REVERSAL',Related_Ledger_ID:orig.Ledger_ID,Reason_Code:'CORRECTION',Source_Channel: '红字冲销',
          Notes: `[冲销 ${orig.Ledger_ID}]${reasonText}`
        };
        state.data.Inventory_Ledger.push(rev);
        revRows.push(rev);
      }
      const rolled = new Set();
      for (const orig of group) {
        if (orig.Ref_Order_Line_ID && !rolled.has(orig.Ref_Order_Line_ID)) {
          rolled.add(orig.Ref_Order_Line_ID);
          bumpLocalOrderLine(state.data, orig.Ref_Order_Line_ID, -Math.abs(parseNum(orig.Qty_Delta)));
        }
      }
      return { reversedCount: revRows.length, ledger: revRows };
    }

    if (action === 'saveSortPreferences') {
      const list = (state.data.UI_Sort_Preference ||= []);
      const changes = Array.isArray(payload.changes) ? payload.changes : [];
      if (!changes.length) throw new Error('INVALID_INPUT: 缺少排序内容');
      const seen = new Set();
      const staged = changes.map(({ key, ids, version }) => {
        if (typeof key !== 'string' || !/^(orders|partners|bom-roots|bom-table|(?:lines|bom-children):[\w.-]+)$/.test(key) || seen.has(key)) {
          throw new Error('INVALID_INPUT: 排序范围无效');
        }
        seen.add(key);
        const existing = list.find(r => r.Preference_ID === key);
        if (Number(existing?.Record_Version || 0) !== Number(version || 0)) {
          throw new Error(`VERSION_CONFLICT: 排序已由其他人更新，请刷新后核对：${key}`);
        }
        if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !id || id.length > 180)) {
          throw new Error('INVALID_INPUT: 排序编号无效或重复');
        }
        const [mod, scope = ''] = key.split(':');
        return { existing, key, mod, scope, json: JSON.stringify(ids), nextVer: Number(version || 0) + 1 };
      });
      const nowIso = new Date().toISOString();
      for (const s of staged) {
        if (s.existing) {
          s.existing.Module = s.mod;
          s.existing.Scope_ID = s.scope;
          s.existing.Sort_Order_JSON = s.json;
          s.existing.Updated_At = nowIso;
          s.existing.Updated_By = 'WebWorkbench';
          s.existing.Record_Version = s.nextVer;
        } else {
          list.push({
            Preference_ID: s.key,
            Module: s.mod,
            Scope_ID: s.scope,
            Sort_Order_JSON: s.json,
            Updated_At: nowIso,
            Updated_By: 'WebWorkbench',
            Record_Version: s.nextVer
          });
        }
      }
      return { sorted: staged.length };
    }

    return {};
  }

  const inFlightMutations = new Map();
  const completedRequestMap = new Map();
  let pendingBgSyncCount = 0;

  const REJECT_ERROR_RE = /(VERSION_CONFLICT|DUPLICATE_NAME|DUPLICATE_BOM|ARCHIVE_BLOCKED|ALREADY_REVERSED|INVALID_INPUT|UNAUTHORIZED|TARGET_MISMATCH|已被其他人更新|已存在同名|无法归档|已被冲销|不能为空)/;

  function applyServerSnapshot(res) {
    if (!res || !res.data || typeof res.data !== 'object') return false;
    if(res.schemaVersion!=null)state.schemaVersion=res.schemaVersion;
    const nextData = normalizeCatalog({ ...EMPTY_DATA, ...res.data });
    const nextSig = JSON.stringify(nextData);
    state.data = nextData;
    state.lastSyncAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    state.lastError = '';
    state.initialLoading = false;
    saveCachedSnapshot(state.config, nextData, state.lastSyncAt, localStore);
    if (nextSig !== lastDataSig) {
      lastDataSig = nextSig;
      notify();
    } else {
      notify({ syncStatusOnly: true });
    }
    return true;
  }

  function rememberCompletedRequest(key, res) {
    if (!key) return;
    completedRequestMap.set(key, res);
    if (completedRequestMap.size > 200) {
      const oldest = completedRequestMap.keys().next().value;
      completedRequestMap.delete(oldest);
    }
  }

  async function mutate(action, payload, label = action, mutOpts = {}) {
    const reqId = String(mutOpts.requestId || '').trim() || createRequestId('MUT');
    const dedupKey = `${action}:${reqId}`;
    const payloadLockKey = `${action}::${JSON.stringify(payload || {})}`;

    if (completedRequestMap.has(dedupKey)) {
      return { ...completedRequestMap.get(dedupKey), deduplicated: true };
    }
    if (inFlightMutations.has(dedupKey)) {
      return inFlightMutations.get(dedupKey);
    }
    if (inFlightMutations.has(payloadLockKey)) {
      return inFlightMutations.get(payloadLockKey);
    }

    if(['recordOutbound','recordTransferOrAdjust','recordTransferBatch','recordAssembly'].includes(action)){
      const select=r=>({...r,Lot_Spec_Tag:stockSelection(r)});
      if(payload.Items)payload={...payload,Items:payload.Items.map(select)};
      else if(payload.Components)payload={...payload,Components:payload.Components.map(select)};
      else payload=select(payload);
    }
    if(action==='saveOrder'&&state.mode==='live'&&payload.lines?.some(l=>l.Config_Mode||l.Required_Variant_ID)&&!(Number(state.schemaVersion)>=5.6))
      throw Error('订单配置需要 GAS 5.6，请先迁移并刷新工作台');
    if(stockActions.has(action)&&state.mode==='live'){
      if(!(Number(state.schemaVersion)>=5.6))throw Error('库存核算需要 GAS 5.6，请更新部署并刷新工作台');
      payload={...payload,Stock_Model:56};
    }
    const ledgerRows=state.data.Inventory_Ledger||[];
    const original=payload.Ledger_ID&&ledgerRows.find(r=>r.Ledger_ID===payload.Ledger_ID);
    const scrapRecord=original&&(original.Business_Type==='SCRAP_MOVE'||original.Business_Type==='SCRAP_DISPOSAL'||original.Location_Holder==='报废仓');
    const transfer=['recordTransferOrAdjust','recordTransferBatch'].includes(action);
    if(transfer)checkScrapRoute(state.data,payload,payload.Items||[]);
    if([payload.Location_Holder,payload.From_Location,payload.location,...[payload.Items,payload.Components].filter(Array.isArray).flat().map(r=>r?.Location_Holder)].some(v=>String(v||'').trim()==='报废仓')||
       (payload.To_Location==='报废仓'&&(!transfer||payload.Movement_Type!=='202_INTERNAL_MOVE')))throw Error('报废仓不支持普通库存操作');
    if(scrapRecord&&action==='updateLedgerMeta')throw Error('报废凭证不可单独修改');
    if(scrapRecord&&action==='reverseLedgerEntry'){
      const src=ledgerRows.find(r=>r.Movement_Group_ID===original.Movement_Group_ID&&r.Location_Holder==='报废仓'&&r.Business_Type==='SCRAP_MOVE');
      if(!src||scrapRemaining(ledgerRows,src)!==Number(src.Qty_Delta))throw Error('已处置或已冲销，不能冲销报废调拨');
    }
    const scrapWrite=action==='disposeScrap'||payload.To_Location==='报废仓'||scrapRecord;
    if(scrapWrite){
      if(!scrapEnabled(state.data)||(state.mode==='live'&&!(Number(state.schemaVersion)>=5.2)))throw Error('请先完成报废仓迁移并部署 GAS 5.2 后刷新');
      mutOpts={...mutOpts,optimistic:false};
    }
    // 同步前置校验（不合法直接抛出，不进入乐观态）
    const batchBom = action==='saveItem' && payload.syncBom && !payload.item?.Is_Archived;
    if(batchBom) {
      const id=payload.item?.Item_ID;
      const rows=payload.bomLines||[];
      const before=id ? recipeLines(state.data,id) : [];
      validateRecipe(id,rows,state.data.BOM_Recipe);
      if(payload.bomBaseline && JSON.stringify(payload.bomBaseline)!==JSON.stringify(before)) throw Error('配方已变化，请重新打开编辑器');
      if(state.mode==='live' && !(Number(state.schemaVersion)>=2.3) && before.some(r=>!rows.some(b=>b.Child_Item_ID===r.Child_Item_ID)))
        throw Error('移除或替换已有子料需先更新 GAS 2.3，刷新后再操作');
      if(id) {
        payload={...payload,bomBaseline:before,bomLines:rows.map(b=>({...b,Recipe_ID:before.find(r=>r.Child_Item_ID===b.Child_Item_ID)?.Recipe_ID||''}))};
        mutOpts={...mutOpts,optimistic:false};
      }
    }
    if(state.mode==='live'&&!(Number(state.schemaVersion)>=3.5)&&
      (action==='saveEmployee'||['recordOutbound','archiveNote'].includes(action)&&
        ['Sender_Company','Sender_Name','Sender_Address','Sender_Phone'].some(k=>(payload.doc||payload)[k])))
      throw Error('请先升级 GAS 3.5 并刷新，再保存员工或送货方资料');
    if(state.mode==='live'&&!(Number(state.schemaVersion)>=3.8)&&(action==='changeLoanTerms'||payload.Loan_Type||payload.Loan_Source_Ledger_ID))throw Error('请先部署 GAS 3.8 并刷新');
    if(action==='saveOrder'&&payload.order&&Object.prototype.hasOwnProperty.call(payload.order,'Default_Sender_Employee_ID')&&state.mode==='live'&&!(Number(state.schemaVersion)>=4.2))throw Error('保存订单默认发货人需要 GAS 4.2，请先完成表头迁移并部署新版本');
    if((action==='saveCustomerPO'||action==='convertCustomerPO'||(action==='saveOrder'&&payload.order?.PO_ID))&&state.mode==='live'&&!(Number(state.schemaVersion)>=5.1))throw Error('契约公司与交付对象分离需要 GAS 5.1，请先完成表结构迁移并部署新版本');
    if(action==='reverseLedgerEntry'){
      const ledger=state.data.Inventory_Ledger;
      const batch=ledger.find(r=>r.Ledger_ID===payload.Ledger_ID)?.Assembly_Batch_ID;
      if(batch&&ledger.filter(r=>r.Assembly_Batch_ID===batch&&r.Movement_Type==='302_ASSY_PRODUCE').length>1)
        throw Error('同一组装批号包含多笔产出，已阻止整批冲销，请核对历史流水');
    }
    if(action==='recordInbound'){
      if((payload.Items||[payload]).some(i=>!i.Structured_Receipt&&i.Lot_Spec_Tag))throw Error('请将旧标签填写到入库备注');
      payload={...payload,Structured_Receipt:true,...(payload.Items?{Items:payload.Items.map(i=>({...i,Structured_Receipt:true}))}:{})};
      checkReceipt(state.data,payload);
    }
    if(action==='recordOutbound'){
      if(payload.Auto_Zero_In&&(payload.Items||[payload]).some(i=>i.Lot_Spec_Tag))throw Error('自动补录不能指定库存记录');
      checkShipment(state.data,payload,normalizeLocalParcelItems(payload));
    }
    if(state.mode==='live' && !(Number(state.schemaVersion)>=2.9) &&
      (payload.Holder_Person || payload.From_Location==='个人借用仓' || payload.To_Location==='个人借用仓' ||
       payload.order?.Order_Category==='INTERNAL' || (action==='updateLedgerMeta' && state.data.Inventory_Ledger.some(r=>r.Ledger_ID===payload.Ledger_ID && r.Holder_Person))))
      throw Error('保存领用人和内部领用单需要部署 GAS 2.9 并刷新页面');
    if(action==='recordTransferOrAdjust' && payload.Movement_Type==='202_INTERNAL_MOVE' &&
       [payload.From_Location,payload.To_Location].includes('个人借用仓')){
      const person=String(payload.Holder_Person||'').trim();
      if(!person)throw Error('个人借用仓必须填写领用人');
      if(payload.From_Location==='个人借用仓'){
        const available=state.data.Inventory_Ledger.reduce((n,r)=>n+(
          r.Location_Holder==='个人借用仓' && String(r.Holder_Person||'').trim()===person &&
          r.Item_ID===payload.Item_ID && r.Stock_Key===cleanLotTag(payload.Lot_Spec_Tag)
          ? parseNum(r.Qty_Delta):0),0);
        if(available<Math.abs(Number(payload.Qty)))throw Error(person+' 在该批次可归还 '+available+'，请核对领用人和数量');
      }
    }
    const prev=action==='saveOrder'?state.data.Order_Master.find(o=>o.Order_ID===payload.order?.Order_ID):null;
    const production=action==='recordProduction'||(action==='saveOrder'&&
      (payload.order?.Order_Category==='PRODUCTION'||prev?.Order_Category==='PRODUCTION'));
    if(production){
      if(state.mode==='live'&&!(Number(state.schemaVersion)>=2.4))throw Error('请先部署 GAS 2.4 并刷新');
      if(action==='recordProduction')planProduction(state.data,payload,'preview');
      else{
        if(prev&&(!['INTERNAL','PRODUCTION'].includes(prev.Order_Category)||prev.Status!=='Open'||payload.order.Order_Category!=='PRODUCTION'))throw Error('仅待执行内部单可转产线单，领料后请使用生产管理');
        if(payload.lines?.some(l=>state.data.Item_Master.find(i=>i.Item_ID===l.Item_ID)?.Item_Type==='KIT'))throw Error('请先将材料包展开为真实物料');
      }
      mutOpts={...mutOpts,optimistic:false};
    }
    if(!production&&[payload.Location_Holder,payload.From_Location,payload.To_Location,payload.location].some(v=>String(v||'').trim().startsWith('产线仓')))throw Error('请通过生产管理操作产线仓');
    if(['reverseLedgerEntry','updateLedgerMeta'].includes(action)&&state.data.Inventory_Ledger.some(r=>r.Ledger_ID===payload.Ledger_ID&&/^60[1-5]_/.test(r.Movement_Type)))throw Error('生产流水不可单独修改或冲销');
    const subOrder = action === 'saveOrder' && (payload.order?.Order_Category === 'SUBCONTRACT' ||
      state.data.Order_Master.some(o => o.Order_ID === payload.order?.Order_ID && o.Order_Category === 'SUBCONTRACT'));
    if(action==='archiveNote' || subOrder || action==='recordSubcontract'){
      if(state.mode==='live' && !(Number(state.schemaVersion)>=2.2)) throw Error('请先将 GAS 2.1 更新到 2.2 并刷新');
      if(action==='archiveNote' && state.mode!=='live') throw Error('仅在线归档');
      mutOpts={...mutOpts,optimistic:false};
    }
    if (action === 'recordSubcontract') {
      planSubcontract(state.data,payload,'validate');
    }
    if (state.mode === 'live' && !(Number(state.schemaVersion) >= 2.1) &&
        (action === 'recordSubcontract' || payload.order?.Order_Category === 'SUBCONTRACT' ||
         payload.Order_Category === 'SUBCONTRACT' || payload.Supply_Mode === 'SUPPLIER' ||
         payload.bomLines?.some(r => r.Supply_Mode === 'SUPPLIER'))) {
      throw new Error('请先部署 GAS 2.1 并刷新页面，再使用委外功能');
    }
    if (action === 'saveItem') {
      const raw = payload.item ? payload.item : payload;
      const isArchiving = raw.Is_Archived === true || String(raw.Is_Archived).toUpperCase() === 'TRUE';
      if (!isArchiving && String(raw.Status || 'Active') === 'Active') {
        const dup = findDuplicateActiveItemName(state.data.Item_Master, raw.Item_Name, raw.Item_ID);
        if (dup) throw new Error(`启用态已存在同名物料「${dup.Item_Name} (${dup.Item_ID})」`);
      }
    }

    if (state.mode === 'live' && state.config) {
      if(flushingQueue)throw Error('正在核对历史补传，请稍后保存');
      if(Number(state.schemaVersion)>=2.7){
        const source=options.writeSource?.()||state.data;
        if(stockActions.has(action)&&action!=='recordInbound'){
          const wire=({Lot_Spec_Tag,...r})=>Lot_Spec_Tag===undefined?r:{...r,Stock_Key:Lot_Spec_Tag};
          payload=wire(payload);
          if(payload.Items)payload.Items=payload.Items.map(wire);
          if(payload.Components)payload.Components=payload.Components.map(wire);
        }
        const completed=await lane.run(action,payload,reqId,source,()=>{
          const finish=options.beginWrite?.(label,action);
          epoch++;
          pendingBgSyncCount++;
          state.syncing=true;
          notify({syncStatusOnly:true});
          return (error,result)=>{
            pendingBgSyncCount--;
            state.syncing=pendingBgSyncCount>0;
            if(error){
              state.lastError=error.message;
              notify({syncStatusOnly:true});
            }else if(action==='savePhotos'&&result.photos){
              const rest=(state.data.Attachment_Master||[]).filter(r=>r.Entity_Type!==payload.kind||r.Entity_ID!==payload.id);
              applyServerSnapshot({data:{...state.data,Attachment_Master:[...rest,...result.photos]}});
            }else applyServerSnapshot(result);
            finish?.(error);
          };
        });
        if(completed.requestId===reqId)rememberCompletedRequest(dedupKey,completed);
        return completed;
      }
      const useOptimistic = mutOpts.optimistic !== false;
      const rollbackData = useOptimistic ? structuredClone(state.data) : null;
      let localRes = {};

      if (useOptimistic) {
        try {
          localRes = applyLocalMutation(action, payload);
          lastDataSig = JSON.stringify(state.data);
          saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
        } catch (err) {
          if (rollbackData) state.data = rollbackData;
          throw err;
        }
      }

      pendingBgSyncCount += 1;
      state.syncing = true;
      notify(useOptimistic ? undefined : { syncStatusOnly: true });

      const syncPromise = (async () => {
        try {
          const gasRes = await gasCaller(state.config, action, payload, reqId);
          pendingBgSyncCount = Math.max(0, pendingBgSyncCount - 1);
          state.syncing = pendingBgSyncCount > 0;
          // 优先直接消费 V2.0 GAS 单次返回的权威快照，省掉第 2 次 refresh() POST！
          if (!applyServerSnapshot(gasRes)) {
            await refresh();
          }
          const out = { ok: true, live: true, requestId: reqId, deduplicated: Boolean(gasRes?.deduplicated), result: gasRes };
          rememberCompletedRequest(dedupKey, out);
          return out;
        } catch (err) {
          pendingBgSyncCount = Math.max(0, pendingBgSyncCount - 1);
          state.syncing = pendingBgSyncCount > 0;
          const msg = err?.message || String(err || '同步失败');
          // Credentialed catalog writes are never persisted or replayed offline.
          if (mutOpts.noQueue) {
            state.lastError = msg;
            notify({ syncStatusOnly: true });
            throw err;
          }
          if (scrapWrite || production || (batchBom && payload.item?.Item_ID) || action === 'recordSubcontract' || subOrder || action==='archiveNote') {
            notify();
            throw err; // Never enqueue uncertain inventory mutations against a different database.
          }
          const isBusinessReject = REJECT_ERROR_RE.test(msg);

          if (isBusinessReject && rollbackData) {
            state.data = rollbackData;
            lastDataSig = JSON.stringify(state.data);
            state.lastError = msg;
            saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
            notify();
            if (typeof mutOpts.onSyncError === 'function') mutOpts.onSyncError(err, label, true);
            const rejectedOut = { ok: false, rejected: true, requestId: reqId, error: msg };
            rememberCompletedRequest(dedupKey, rejectedOut);
            return rejectedOut;
          }

          const alreadyQueued = state.queue.some(q => q.requestId && q.requestId === reqId && q.action === action);
          if (!alreadyQueued) {
            const item = {
              id: 'Q-' + reqId,
              gasUrl: state.config.gasUrl,
              spreadsheetId: state.config.spreadsheetId || '',
              requestId: reqId,
              action,
              payload,
              label,
              error: msg,
              createdAt: new Date().toLocaleTimeString('zh-CN', { hour12: false })
            };
            state.queue.push(item);
            writeStorageJson(localStore, QUEUE_KEY, state.queue);
            if (!useOptimistic) {
              localRes = applyLocalMutation(action, payload);
            }
            saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
          }
          state.lastError = msg;
          notify();
          if (typeof mutOpts.onSyncError === 'function') mutOpts.onSyncError(err, label, false);
          const queuedOut = { ok: false, queued: true, requestId: reqId, error: msg, result: localRes };
          rememberCompletedRequest(dedupKey, queuedOut);
          return queuedOut;
        } finally {
          inFlightMutations.delete(dedupKey);
          inFlightMutations.delete(payloadLockKey);
        }
      })();

      inFlightMutations.set(dedupKey, syncPromise);
      inFlightMutations.set(payloadLockKey, syncPromise);

      if (useOptimistic) {
        return { ok: true, live: true, optimistic: true, requestId: reqId, result: localRes, syncPromise };
      }
      return await syncPromise;
    }

    if(action==='saveOrder'){
      for(const line of payload.lines||[]){
        const prior=state.data.Order_Line.find(l=>l.Order_Line_ID===line.Order_Line_ID);
        if(line.Spec_Variant?.trim()&&line.Spec_Variant.trim()!==String(prior?.Spec_Variant||'').trim())
          throw Error('旧规格微变体已停用：新订单不能填写，历史明细只能保留原只读备注');
        configRequirement(state.data,(payload.order||payload).Order_Category,line,prior);
      }
    }
    const before=state.data.Inventory_Ledger.length;
    const guarded=stockActions.has(action);
    const backup=guarded||action==='saveOrder'?structuredClone(state.data):null;
    const dimensions=guarded?stockDimensions(state.data):null;
    let localRes;
    try{
      localRes=applyLocalMutation(action,payload);
      if(guarded){
        const ledger=state.data.Inventory_Ledger;
        if(action!=='recordInbound'&&action!=='recordConfigConvert'){
          checkReservations(backup,ledger.slice(before));
          const balance=stockBalances(ledger.slice(0,before));
          for(const row of ledger.slice(before)){
            applyStockDelta(balance,row);
            const link=stockPosting(row,dimensions);
            if(link)(state.data.Lot_Ledger_Link??=[]).push({...link,Operator_ID:'WebWorkbench',Record_Version:1});
            row.Lot_Spec_Tag='';
          }
        }
        stockDimensions(state.data);
        for(const link of personalAllocations(ledger,ledger.slice(before))){
          const list=state.data.Inventory_Allocation??=[];
          list.push({...link,Allocation_ID:nextLocalSeqId(list,'Allocation_ID','AL')});
        }
      }
    }catch(error){
      if(backup)state.data=backup;
      throw error;
    }
    lastDataSig = JSON.stringify(state.data);
    notify();
    const out = { ok: true, live: false, requestId: reqId, result: localRes };
    rememberCompletedRequest(dedupKey, out);
    return out;
  }

  let flushingQueue = false;

  async function flushQueue() {
    if (!state.config || !state.queue.length || pendingBgSyncCount || flushingQueue) return { flushed: 0, remaining: state.queue.length };
    flushingQueue = true;
    let flushed = 0;
    const remaining = [];
    try {
      for (const item of state.queue) {
        if(!queueMatches(item,state.config)){remaining.push(item);continue;}
        try {
          await gasCaller(state.config, item.action, item.payload, item.requestId || item.id);
          flushed++;
        } catch (err) {
          remaining.push({ ...item, error: err.message });
        }
      }
      state.queue = remaining;
      writeStorageJson(localStore, QUEUE_KEY, state.queue);
      if (flushed > 0) await refresh();
      else notify();
      return { flushed, remaining: remaining.length };
    } finally {
      flushingQueue = false;
    }
  }

  function clearQueueItem(id) {
    state.queue = state.queue.filter(q => q.id !== id);
    writeStorageJson(localStore, QUEUE_KEY, state.queue);
    notify();
  }

  function updateConfig(cfg) {
    if(state.syncing || pendingBgSyncCount || flushingQueue) throw Error('正在同步，请稍后再切换连接');
    lane.reset();epoch++;
    state.schemaVersion=null;
    state.filters.dnSelectedLines=[];
    state.filters.dnSelectMode=false;
    completedRequestMap.clear();
    saveConfig(cfg);
    state.config = loadConfig();
    if (!state.config) {
      writeStorageJson(localStore, SNAPSHOT_KEY, null);
      state.mode = 'demo';
      state.initialLoading = false;
      state.data = normalizeCatalog({...createMockData(),Lot_Ledger_Link:[]});
      lastDataSig = JSON.stringify(state.data);
      state.scope = 'ALL';
      state.lastError = '';
    } else {
      const snap = loadCachedSnapshot(state.config, localStore);
      state.mode = 'live';
      state.initialLoading = !snap;
      state.data = normalizeCatalog(snap?.data) || structuredClone(EMPTY_DATA);
      lastDataSig = JSON.stringify(state.data);
    }
    notify();
  }

  const liveState = state;
  function previewLedger(action,payload){
    const data=structuredClone(state.data);
    const start=data.Inventory_Ledger.length;
    // Preview only simulates the stock effect; an actual reversal still
    // requires the operator's reason in applyLocalMutation/mutate.
    const previewPayload=action==='reverseLedgerEntry'&&!String(payload.Reason||'').trim()?{...payload,Reason:'预览'}:payload;
    applyLocalMutation(action,previewPayload,{data});
    if(action==='recordTransferOrAdjust'&&payload.Movement_Type==='401_ADJUST'&&payload.Lot_Spec_Tag)
      applyStockDelta(stockBalances(data.Inventory_Ledger.slice(0,start)),data.Inventory_Ledger[start]);
    return data.Inventory_Ledger.slice(start);
  }
  async function saveLot(payload,key,requestId){
    if(state.mode==='live'){
      if(!(Number(state.schemaVersion)>=5.4))throw Error('请先执行 migrateAllocation54 并部署 GAS 5.4');
      if(key===undefined||key===null)key='';
      if(typeof key!=='string')throw Error('个人授权码格式无效');
      requestId=requestId||createRequestId('LOT');
      lotKeys.set(requestId,key);
      try{return await mutate('saveLotCatalog',payload,'来料配置',{requestId,optimistic:false,noQueue:true})}
      finally{lotKeys.delete(requestId)}
    }
    const d=state.data;
    const plans=planLotCatalog(d,payload,{id:payload.Employee_ID,admin:true,warehouse:true},prefix=>createRequestId(prefix));
    for(const {table,row} of plans){
      const list=d[table]??=[];
      const field=Object.keys(row)[0];
      const existing=list.find(r=>r[field]===row[field]);
      if(existing)Object.assign(existing,row,{Record_Version:Number(existing.Record_Version)+1});
      else list.push({...row,Record_Version:1});
    }
    notify();
    return {ok:true};
  }
  return { state, saveLot, previewLedger, refresh, ensureProductionVersion, mutate, flushQueue, clearQueueItem, updateConfig, persistUiState, notify };
}

function normalizeLocalParcelItems(p) {
  if (Array.isArray(p.Items) && p.Items.length > 0) {
    return p.Items.map(it => ({
      Item_ID: it.Item_ID,
      Lot_Spec_Tag: cleanLotTag(it.Lot_Spec_Tag),
      Qty: Math.abs(parseNum(it.Qty || 1)),
      Location_Holder: it.Location_Holder || p.Location_Holder || '主仓库',
      Ref_Order_ID: it.Ref_Order_ID || p.Ref_Order_ID || '',
      Ref_Order_Line_ID: it.Ref_Order_Line_ID || p.Ref_Order_Line_ID || '',
      Structured_Receipt: it.Structured_Receipt === true, Receipt_Note: String(it.Receipt_Note || '').trim(),
      Variant_ID: String(it.Variant_ID || '').trim(), Source_ID: String(it.Source_ID || '').trim(), Lot_ID: String(it.Lot_ID || '').trim(),
      Vendor_Lot: String(it.Vendor_Lot || '').trim(), Vendor_Date: String(it.Vendor_Date || '').trim(), Vendor_Date_Type: String(it.Vendor_Date_Type || '').trim()
    })).filter(it => it.Item_ID && it.Qty > 0);
  }
  return [{
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: cleanLotTag(p.Lot_Spec_Tag),
    Qty: Math.abs(parseNum(p.Qty || 1)),
    Location_Holder: p.Location_Holder || '主仓库',
    Ref_Order_ID: p.Ref_Order_ID || '',
    Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
    Structured_Receipt: p.Structured_Receipt === true, Receipt_Note: String(p.Receipt_Note || '').trim(),
    Variant_ID: String(p.Variant_ID || '').trim(), Source_ID: String(p.Source_ID || '').trim(), Lot_ID: String(p.Lot_ID || '').trim(),
    Vendor_Lot: String(p.Vendor_Lot || '').trim(), Vendor_Date: String(p.Vendor_Date || '').trim(), Vendor_Date_Type: String(p.Vendor_Date_Type || '').trim()
  }];
}

function rollupLocalOrderStatus(data, orderId) {
  const order = (data.Order_Master || []).find(o => o.Order_ID === orderId);
  if (!order || order.Status === 'Cancelled') return;
  const siblings = (data.Order_Line || []).filter(l => l.Order_ID === orderId && l.Line_Status !== 'Cancelled');
  if (!siblings.length) return;
  const allDone = siblings.every(l => l.Line_Status === 'Done');
  const anyProg = siblings.some(l => parseNum(l.Fulfilled_Qty) > 0 || l.Line_Status === 'Done');
  order.Status = allDone ? 'Done' : (anyProg ? 'Partial' : 'Open');
}

function bumpLocalOrderLine(data, lineId, delta) {
  if (!lineId) return;
  const line = (data.Order_Line || []).find(l => l.Order_Line_ID === lineId);
  if (!line) return;
  line.Fulfilled_Qty = Math.max(0, parseNum(line.Fulfilled_Qty) + parseNum(delta));
  line.Line_Status = line.Fulfilled_Qty >= parseNum(line.Requested_Qty)
    ? 'Done'
    : (line.Fulfilled_Qty > 0 ? 'Partial' : 'Open');
  rollupLocalOrderStatus(data, line.Order_ID);
}
