import {escapeHtml as h} from '../model.js';
import {lockFormOnce} from '../submitLock.js';

const yes=v=>v?'启用':'停用';
const quality={PENDING:'待检',PASS:'合格',HOLD:'隔离'};
const tabs={policy:'来料字段',variant:'配置选项',source:'来源选项'};
const label=(name,control)=>`<label class="field"><span>${name}</span>${control}</label>`;
const input=(name,value='',required=false)=>`<input name="${name}" maxlength="160" value="${h(value)}" ${required?'required':''}>`;
const select=(name,options,value='',required=true)=>`<select name="${name}" ${required?'required':''}><option value="">${required?'请选择':'无'}</option>${options.map(([k,v])=>`<option value="${h(k)}" ${k===value?'selected':''}>${h(v)}</option>`).join('')}</select>`;
const check=(key,title,v)=>`<label><input type="checkbox" name="${key}" ${v?'checked':''}> ${title}</label>`;
const line=(name,detail,action='')=>`<div class="lot-entry"><div><strong>${h(name)}</strong><small>${h(detail)}</small></div>${action}</div>`;
const edit=(i,title='编辑')=>`<button type="button" class="sm" data-lot-edit="${i}">${title}</button>`;

export function openLotCatalog(store,id,open,toast){
  const item=store.state.data.Item_Master.find(r=>r.Item_ID===id);
  if(!item||item.Item_Type==='KIT')return;
  const live=store.state.mode==='live';
  if(live&&!(Number(store.state.schemaVersion)>=5.3)){
    toast('请先执行 migrateAllocation53 并部署 GAS 5.3 后刷新','error');return;
  }
  open('料号管理 · '+id,'来料配置','<div class="lot-panel"></div>',(body,dlg)=>{
    const panel=body.querySelector('.lot-panel');
    let actor='',busy=false;
    const draw=(tab,index=-1)=>{
      const d=store.state.data;
      const own=k=>(d[k]||[]).filter(r=>r.Item_ID===id);
      const policy=own('Item_Lot_Policy')[0],variants=own('Item_Variant'),sources=own('Item_Approved_Source');
      const lots=own('Lot_Master'),links=own('Lot_Ledger_Link'),ledger=own('Inventory_Ledger');
      const staff=(d.Employee_Master||[]).filter(r=>r.Status==='Active'&&!r.Is_Archived).map(r=>[r.Employee_ID,r.Employee_Name+' · '+r.Employee_ID]);
      const suppliers=(d.Partner_Master||[]).filter(r=>['Supplier','Both'].includes(r.Partner_Type)&&!r.Is_Archived).map(r=>[r.Partner_ID,r.Partner_Name+' · '+r.Partner_ID]);
      const partner=k=>suppliers.find(a=>a[0]===k)?.[1]||k;
      const variantName=k=>variants.find(v=>v.Variant_ID===k)?.Name||k;
      const sourceName=s=>s?[partner(s.Partner_ID),s.Manufacturer,s.Vendor_Part].filter(Boolean).join(' / '):'自产';
      const records={variant:variants,source:sources,lot:links};
      const current=(tab==='policy'?policy:records[tab][index])||{};
      const op=tab==='lot'&&index>=0?'voidLink':tab;
      const reversed=r=>!r||r.Business_Type==='REVERSAL'||String(r.Notes||'').includes('[已冲销]')||ledger.some(x=>x.Business_Type==='REVERSAL'&&x.Related_Ledger_ID===r.Ledger_ID);
      const receipts=ledger.filter(r=>['101_PO_IN','102_FREE_IN','302_ASSY_PRODUCE','604_PROD_IN','503_SUB_RECEIVE'].includes(r.Movement_Type)&&r.Qty_Delta>0&&!reversed(r)&&!r.Custodian_Partner_ID&&r.Location_Holder!=='报废仓')
        .map(r=>({...r,left:Number(r.Qty_Delta)-links.filter(l=>l.Enabled&&l.Ledger_ID===r.Ledger_ID).reduce((n,l)=>n+Number(l.Qty),0)})).filter(r=>r.left>0).reverse();
      let list='',fields='',hint='',submit='保存',blocked=tab!=='policy'&&!policy?.Enabled;
      if(tab==='policy'){
        hint='管理员指定设计者与代理，并按料号启用配置、来源、批次或入库备注字段。所有字段默认启用，选项默认为空。';
        fields=label('料号设计者',select('Designer_ID',staff,current.Designer_ID))+label('授权代理（可选）',select('Delegate_ID',staff,current.Delegate_ID,false))+check('Enabled','启用该料号的来料配置',policy?.Enabled!==false)+check('Variant_Enabled','配置（微变体）',policy?.Variant_Enabled!==false)+check('Source_Enabled','来源（供应商）',policy?.Source_Enabled!==false)+check('Lot_Enabled','供应商批次',policy?.Lot_Enabled!==false)+check('Note_Enabled','入库备注',policy?.Note_Enabled!==false);
        submit='保存来料字段';
      }else if(tab==='variant'){
        list=variants.map((v,i)=>line(v.Name,[v.Parameter,yes(v.Enabled),v.Is_Default?'默认':''].filter(Boolean).join(' · '),edit(i))).join('');
        hint='由设计者或代理维护。默认值为空表示无变体；不同设计请升级料号及 BOM。';
        fields=label('规格名称',input('Name',current.Name,true))+label('参数（例如 EEPROM 地址）',input('Parameter',current.Parameter))+check('Enabled','启用',current.Enabled!==false)+check('Is_Default','默认规格',current.Is_Default);
        submit=index<0?'新增规格':'保存规格';
      }else if(tab==='source'){
        list=sources.map((s,i)=>line(sourceName(s),s.Approval==='PENDING'?'待设计者批准':yes(s.Enabled),edit(i,s.Approval==='PENDING'?'审核':'管理'))).join('');
        hint='仓库登记员可提报，设计者或代理可直接批准。实际制造商和供应商可以不同。';
        fields=index<0?label('采购供应商',select('Partner_ID',suppliers))+label('实际制造商（可选）',input('Manufacturer'))+label('供方料号（可选）',input('Vendor_Part')):
          line(sourceName(current),'已记录的来源身份不能改写')+check('Enabled','批准并启用',current.Approval==='PENDING'||current.Enabled);
        submit=index<0?'登记供应来源':current.Approval==='PENDING'?'批准来源':'保存来源状态';
      }else{
        list=links.map((l,i)=>{
          const lot=lots.find(x=>x.Lot_ID===l.Lot_ID);
          const src=sources.find(x=>x.Source_ID===lot?.Source_ID);
          const state=!l.Enabled?'已撤销 · '+l.Void_Reason:reversed(ledger.find(r=>r.Ledger_ID===l.Ledger_ID))?'原凭证已冲销':quality[l.Quality];
          return line([lot?.Vendor_Lot,variantName(l.Variant_ID),'× '+l.Qty].join(' · '),
            [sourceName(src),l.Ledger_ID,l.Receipt_Date,state,l.Lot_ID].join(' · '),l.Enabled?edit(i,'撤销关联'):'');
        }).reverse().join('');
        if(op==='voidLink'){
          hint='只撤销批次关联，原流水和实物库存不变。';
          fields=line(current.Ledger_ID,variantName(current.Variant_ID)+' × '+current.Qty)+label('撤销原因',input('Void_Reason','',true));
          submit='确认撤销关联';
        }else{
          const active=variants.filter(v=>v.Enabled);
          blocked=blocked||!receipts.length||!active.length;
          hint='按原入库凭证登记，可分批。数量是实收登记量，不代表当前结余。不会新增库存或改写原标签。';
          if(!active.length)hint+=' 请先启用规格。';
          if(!receipts.length)hint+=' 暂无可登记的入库凭证。';
          fields=label('入库凭证 · 未登记量',select('Ledger_ID',receipts.map(r=>[r.Ledger_ID,[r.Ledger_ID,r.Txn_Date,r.Lot_Spec_Tag||'无标签','余 '+r.left].join(' · ')])))+
            label('批准来源（自产免选）',select('Source_ID',sources.filter(s=>s.Enabled&&s.Approval==='APPROVED').map(s=>[s.Source_ID,sourceName(s)])))+
            label('供方批号 / 生产批号',input('Vendor_Lot','',true))+label('初始规格',select('Variant_ID',active.map(v=>[v.Variant_ID,v.Name])))+
            label('实收登记量','<input type="number" name="Qty" min="1" step="1" required>')+label('初检状态',select('Quality',Object.entries(quality),'PENDING'));
          submit='登记实收批次';
        }
      }
      panel.innerHTML=`<div class="lot-heading"><strong>${h(item.Item_Name)}</strong><small>${policy?.Enabled?'已开启':'未开启'} · 设计者 ${h(staff.find(a=>a[0]===policy?.Designer_ID)?.[1]||'未指定')}</small></div>
        <nav aria-label="批次管理">${Object.entries(tabs).map(([k,t])=>`<button type="button" data-lot-tab="${k}" aria-pressed="${k===tab}">${t}</button>`).join('')}</nav>
        ${list?`<section class="lot-list">${list}</section>`:''}
        <p class="muted">${blocked&&!policy?.Enabled?'请先在「责任与开关」开启批次管理。 ':''}${hint}</p>
        <form class="form-stack" autocomplete="off">
          <div class="lot-grid">${fields}</div>
          <div class="lot-grid lot-auth">${label('经办员工',select('Employee_ID',staff,actor||(!live?staff[0]?.[0]:'')))}
          ${live?label('个人授权码（临时开放测试可留空）','<input type="password" autocomplete="off" data-lot-key maxlength="256" placeholder="正式权限模式须填写本人授权码">'):'<small>演示模式 · 模拟授权，不写入正式表</small>'}</div>
          <div class="dialog-actions">${index>=0?'<button type="button" data-lot-cancel>取消编辑</button>':''}<button class="primary" type="submit" ${blocked?'disabled':''}>${submit}</button></div>
        </form>`;
      const form=panel.querySelector('form');
      panel.onclick=e=>{
        const b=e.target.closest('button');
        if(!b||busy)return;
        actor=form.elements.Employee_ID.value;
        if(b.dataset.lotTab)draw(b.dataset.lotTab);
        else if(b.hasAttribute('data-lot-edit'))draw(tab,Number(b.dataset.lotEdit));
        else if(b.hasAttribute('data-lot-cancel'))draw(tab);
      };
      if(op==='lot')form.elements.Ledger_ID.onchange=()=>{
        const r=receipts.find(x=>x.Ledger_ID===form.elements.Ledger_ID.value);
        form.elements.Source_ID.disabled=['302_ASSY_PRODUCE','604_PROD_IN'].includes(r?.Movement_Type);
        form.elements.Qty.max=r?.left||'';
      };
      lockFormOnce(form,async(_e,reqId)=>{
        const values=Object.fromEntries(new FormData(form));
        actor=values.Employee_ID;
        const payload={op,Item_ID:id,...values,Record_Version:current.Record_Version||0};
        for(const name of ['Enabled','Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled','Is_Default'])if(form.elements[name])payload[name]=form.elements[name].checked;
        if(index>=0){
          for(const k of op==='source'?['Source_ID','Partner_ID','Manufacturer','Vendor_Part']:op==='variant'?['Variant_ID']:['Link_ID'])payload[k]=current[k];
        }
        const secret=form.querySelector('[data-lot-key]');
        const key=secret?.value;
        if(secret)secret.value='';
        busy=true;
        try{
          await store.saveLot(payload,key,reqId);
          if(panel.isConnected&&dlg.open)draw(tab);
          toast(live?'已保存并刷新批次资料':'演示数据已更新','success');
          return true;
        }catch(err){toast(err.message,'error');return false}
        finally{busy=false}
      });
    };
    draw('policy');
  });
}
