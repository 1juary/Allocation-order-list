import {escapeHtml as h} from '../model.js';
import {lockFormOnce} from '../submitLock.js';

const yes=v=>v?'启用':'停用';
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
  if(live&&!(Number(store.state.schemaVersion)>=5.4)){
    toast('请先执行 migrateAllocation54 并部署 GAS 5.4 后刷新','error');return;
  }
  open('物料编辑 · '+id,'来料字段与选项设置','<div class="lot-panel"></div>',(body,dlg)=>{
    const panel=body.querySelector('.lot-panel');
    let actor='',busy=false;
    const draw=(tab,index=-1)=>{
      const d=store.state.data;
      const own=k=>(d[k]||[]).filter(r=>r.Item_ID===id);
      const policy=own('Item_Lot_Policy')[0],variants=own('Item_Variant'),sources=own('Item_Approved_Source');
      const staff=(d.Employee_Master||[]).filter(r=>r.Status==='Active'&&!r.Is_Archived).map(r=>[r.Employee_ID,r.Employee_Name+' · '+r.Employee_ID]);
      const suppliers=(d.Partner_Master||[]).filter(r=>['Supplier','Both'].includes(r.Partner_Type)&&!r.Is_Archived).map(r=>[r.Partner_ID,r.Partner_Name+' · '+r.Partner_ID]);
      const partner=k=>suppliers.find(a=>a[0]===k)?.[1]||k;
      const sourceName=s=>s?[partner(s.Partner_ID),s.Manufacturer,s.Vendor_Part].filter(Boolean).join(' / '):'自产';
      const records={variant:variants,source:sources};
      const current=(tab==='policy'?policy:records[tab][index])||{};
      let list='',fields='',hint='',submit='保存',blocked=tab!=='policy'&&!policy?.Enabled;
      if(tab==='policy'){
        hint='管理员指定设计者与代理，并按料号启用配置、来源、批次或入库备注字段。所有字段默认启用，选项默认为空。';
        fields=label('料号设计者',select('Designer_ID',staff,current.Designer_ID))+label('授权代理（可选）',select('Delegate_ID',staff,current.Delegate_ID,false))+check('Enabled','启用该料号的来料配置',policy?.Enabled!==false)+check('Variant_Enabled','配置（微变体）',policy?.Variant_Enabled!==false)+check('Source_Enabled','来源（供应商）',policy?.Source_Enabled!==false)+check('Lot_Enabled','供应商批次',policy?.Lot_Enabled!==false)+check('Note_Enabled','入库备注',policy?.Note_Enabled!==false);
        submit='保存来料字段';
      }else if(tab==='variant'){
        list=variants.map((v,i)=>line(v.Name,[v.Parameter,yes(v.Enabled)].filter(Boolean).join(' · '),edit(i))).join('');
        hint='由设计者或代理维护。默认值为空表示无变体；不同设计请升级料号及 BOM。';
        fields=label('配置名称',input('Name',current.Name,true))+label('参数（例如 EEPROM 地址）',input('Parameter',current.Parameter))+check('Enabled','启用该配置选项',current.Enabled!==false);
        submit=index<0?'新增配置选项':'保存配置选项';
      }else if(tab==='source'){
        list=sources.map((s,i)=>line(sourceName(s),s.Approval==='PENDING'?'待设计者批准':yes(s.Enabled),edit(i,s.Approval==='PENDING'?'审核':'管理'))).join('');
        hint='在此预设该料号可用的供应商来源。实际制造商和供应商可以不同；只有批准并启用的来源会出现在收料入库下拉中。';
        fields=index<0?label('采购供应商',select('Partner_ID',suppliers))+label('实际制造商（可选）',input('Manufacturer'))+label('供方料号（可选）',input('Vendor_Part')):
          line(sourceName(current),'已记录的来源身份不能改写')+check('Enabled','批准并启用',current.Approval==='PENDING'||current.Enabled);
        submit=index<0?'新增来源选项':current.Approval==='PENDING'?'批准来源':'保存来源状态';
      }
      panel.innerHTML=`<div class="lot-heading"><strong>${h(item.Item_Name)}</strong><small>${policy?.Enabled?'已开启':'未开启'} · 设计者 ${h(staff.find(a=>a[0]===policy?.Designer_ID)?.[1]||'未指定')}</small></div>
        <nav aria-label="来料字段与选项设置">${Object.entries(tabs).map(([k,t])=>`<button type="button" data-lot-tab="${k}" aria-pressed="${k===tab}">${t}</button>`).join('')}</nav>
        ${list?`<section class="lot-list">${list}</section>`:''}
        <p class="muted">${blocked&&!policy?.Enabled?'请先在「来料字段」启用该料号的来料配置。 ':''}${hint}</p>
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
      lockFormOnce(form,async(_e,reqId)=>{
        const values=Object.fromEntries(new FormData(form));
        actor=values.Employee_ID;
        const payload={op:tab,Item_ID:id,...values,Record_Version:current.Record_Version||0};
        for(const name of ['Enabled','Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled','Is_Default'])if(form.elements[name])payload[name]=form.elements[name].checked;
        if(index>=0){
          for(const k of tab==='source'?['Source_ID','Partner_ID','Manufacturer','Vendor_Part']:tab==='variant'?['Variant_ID']:[])payload[k]=current[k];
        }
        const secret=form.querySelector('[data-lot-key]');
        const key=secret?.value;
        if(secret)secret.value='';
        busy=true;
        try{
          await store.saveLot(payload,key,reqId);
          if(panel.isConnected&&dlg.open)draw(tab);
          toast(live?'已保存并刷新来料设置':'演示数据已更新','success');
          return true;
        }catch(err){toast(err.message,'error');return false}
        finally{busy=false}
      });
    };
    draw('policy');
  });
}
