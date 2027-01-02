import {escapeHtml as h} from '../model.js';
import {lockFormOnce} from '../submitLock.js';

const yes=v=>v?'启用':'停用';
const tabs={policy:'来料字段',variant:'配置选项',source:'来源选项'};
const label=(name,control,cls='')=>`<label class="field ${cls}"><span>${name}</span>${control}</label>`;
const input=(name,value='',required=false)=>`<input name="${name}" maxlength="160" value="${h(value)}" ${required?'required':''}>`;
const select=(name,options,value='',required=true)=>`<select name="${name}" ${required?'required':''}><option value="">${required?'请选择':'无'}</option>${options.map(([k,v])=>`<option value="${h(k)}" ${k===value?'selected':''}>${h(v)}</option>`).join('')}</select>`;
const check=(key,title,v,detail='',cls='')=>`<label class="lot-check ${cls}"><input type="checkbox" name="${key}" ${v?'checked':''}><span><strong>${h(title)}</strong>${detail?`<small>${h(detail)}</small>`:''}</span></label>`;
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
      const partner=k=>String((d.Partner_Master||[]).find(a=>a.Partner_ID===k)?.Partner_Name||'').trim()||(k?`未知供应商（${k}）`:'未命名供应商');
      const sourceName=s=>s?[partner(s.Partner_ID),s.Manufacturer,s.Vendor_Part].filter(Boolean).join(' / '):'自产';
      const records={variant:variants,source:sources};
      const current=(tab==='policy'?policy:records[tab][index])||{};
      const guides={
        policy:'先指定设计者和授权代理，再选择要启用的来料字段。填完下方经办员工后保存；如果启用了配置或来源，继续到「配置选项」「来源选项」预设可选项。',
        variant:'确认「来料字段」已启用来料配置和“配置（微变体）”。先填写一个配置字段名称，再增加参数行录入可选值。收料入库时字段标题显示该名称，下拉只显示参数值，默认空白表示无配置。',
        source:'确认「来料字段」已启用来料来源。先选择已建档供应商，再按需填写实际制造商和供方料号后新增；来源批准并启用后，才会出现在收料入库下拉中。',
      };
      const steps=[['policy','责任与字段'],['variant','配置选项'],['source','来源选项']];
      const stepDone={policy:policy?.Enabled===true,variant:variants.length>0,source:sources.length>0};
      let list='',fields='',hint='',submit='保存',blocked=tab!=='policy'&&!policy?.Enabled;
      if(tab==='policy'){
        hint='保存后生效；具体可选配置和来源在后续页签预设。';
        fields=`<div class="lot-assign-grid">${label('料号设计者 *',select('Designer_ID',staff,current.Designer_ID))}${label('授权代理（可选）',select('Delegate_ID',staff,current.Delegate_ID,false))}</div>
          <div class="lot-switch-panel">
            <div class="lot-section-title"><strong>入库时可见的来料字段</strong><small>默认全部开启，可按料号按需关闭</small></div>
            ${check('Enabled','启用该料号的来料配置',policy?.Enabled!==false,'总开关；关闭后收料入库不显示以下字段','lot-master-check')}
            <div class="lot-check-grid">
              ${check('Variant_Enabled','配置（微变体）',policy?.Variant_Enabled!==false,'收料时选择预设配置，默认无变体')}
              ${check('Source_Enabled','来源（供应商）',policy?.Source_Enabled!==false,'收料时只选择已批准的来源')}
              ${check('Lot_Enabled','供应商批次',policy?.Lot_Enabled!==false,'可选择已有批次或登记新供应商批次')}
              ${check('Note_Enabled','入库备注',policy?.Note_Enabled!==false,'本次入库可填写自由文本备注')}
            </div>
          </div>`;
        submit='保存来料字段';
      }else if(tab==='variant'){
        list=variants.map((v,i)=>line(`${v.Name}：${v.Parameter||'（未填参数）'}`,[yes(v.Enabled),v.Is_Default?'历史默认项':''].filter(Boolean).join(' · '),edit(i))).join('');
        hint='同一料号只定义一个配置字段名称，参数行可增加多条。不同设计仍需升级料号及 BOM。';
        fields=(index<0
          ? `<label class="field lot-config-field"><span>配置字段名称 *</span><input name="Name" maxlength="160" required placeholder="例如：设备地址 / 固件版本"><small>这个名称会作为收料入库时的字段标题，同一料号只填写一次。</small></label>
             <div class="lot-param-editor"><div class="lot-param-head"><div><strong>参数值 *</strong><small>每一行是一个可选项；入库下拉只显示这些参数值。</small></div><button type="button" class="sm" data-lot-add-param>＋ 增加参数行</button></div>
             <div class="lot-param-rows"><div class="lot-param-row"><input name="Option_Parameter" maxlength="160" required placeholder="例如：0x20(方案甲)"><button type="button" class="ghost-btn sm" data-lot-remove-param aria-label="移除本参数行">×</button></div></div></div>`
          : label('配置字段名称 *',input('Name',current.Name,true))+label('参数值 *',input('Parameter',current.Parameter,true)))
          +check('Enabled','启用该配置选项',current.Enabled!==false,'停用后，新收料入库下拉不再显示此项');
        submit=index<0?'保存配置字段与选项':'保存配置选项';
      }else if(tab==='source'){
        list=sources.map((s,i)=>line(sourceName(s),s.Approval==='PENDING'?'待设计者批准':yes(s.Enabled),edit(i,s.Approval==='PENDING'?'审核':'管理'))).join('');
        hint='实际制造商与采购供应商可以不同；新增来源保存后即可在收料入库中选择。';
        fields=index<0?label('采购供应商',select('Partner_ID',suppliers))+label('实际制造商（可选）',input('Manufacturer'))+label('供方料号（可选）',input('Vendor_Part')):
          line(sourceName(current),'已记录的来源身份不能改写')+check('Enabled','批准并启用',current.Approval==='PENDING'||current.Enabled,'只有批准且启用的来源可被收料入库选择');
        submit=index<0?'新增来源选项':current.Approval==='PENDING'?'批准来源':'保存来源状态';
      }
      const stepButtons=steps.map(([k,title],i)=>`<button type="button" data-lot-tab="${k}" aria-pressed="${k===tab}" class="${stepDone[k]&&k!==tab?'is-ready':''}"><span class="lot-tab-no">${i+1}</span><span>${tabs[k]}${k==='variant'&&variants.length?` · ${variants.length}`:k==='source'&&sources.length?` · ${sources.length}`:''}</span></button>`).join('');
      const flow=steps.map(([k,title],i)=>`<span class="lot-flow-step ${k===tab?'is-current':''} ${stepDone[k]&&k!==tab?'is-ready':''}"><b>${i+1}</b><em>${title}</em></span>`).join('<i class="lot-flow-arrow" aria-hidden="true">›</i>');
      panel.innerHTML=`<div class="lot-heading"><div><strong>${h(item.Item_Name)}</strong><small>${h(id)}</small></div><div class="lot-status ${policy?.Enabled?'is-on':''}"><strong>${policy?(policy.Enabled?'已开启':'已停用'):'未保存'}</strong><small>设计者：${h(staff.find(a=>a[0]===policy?.Designer_ID)?.[1]?.split(' · ')[0]||'未指定')}</small></div></div>
        <nav aria-label="来料字段与选项设置">${stepButtons}</nav>
        <div class="lot-onboarding">
          <div class="lot-flow" aria-label="填写顺序">${flow}</div>
          <div class="lot-guide"><span>当前步骤 ${steps.findIndex(s=>s[0]===tab)+1}</span><p>${guides[tab]}</p></div>
        </div>
        ${list?`<section class="lot-list">${list}</section>`:''}
        ${blocked&&!policy?.Enabled?'<div class="lot-callout"><strong>还不能新增选项</strong><span>请先到「来料字段」指定设计者并开启该料号的来料配置。</span></div>':''}
        <p class="lot-hint">${hint}</p>
        <form class="form-stack" autocomplete="off">
          <div class="lot-grid">${fields}</div>
          <div class="lot-grid lot-auth"><div class="lot-auth-title"><strong>最后：经办确认</strong><small>完成上方内容后，选择本次经办员工并保存${live?'；授权码按当前权限模式填写':''}。</small></div>${label('经办员工 *',select('Employee_ID',staff,actor||(!live?staff[0]?.[0]:'')))}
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
        else if(b.hasAttribute('data-lot-add-param')){
          const rows=panel.querySelector('.lot-param-rows');
          rows.insertAdjacentHTML('beforeend','<div class="lot-param-row"><input name="Option_Parameter" maxlength="160" required placeholder="例如：0x6c(方案乙)"><button type="button" class="ghost-btn sm" data-lot-remove-param aria-label="移除本参数行">×</button></div>');
          rows.lastElementChild?.querySelector('input')?.focus();
        }else if(b.hasAttribute('data-lot-remove-param')){
          const rows=panel.querySelectorAll('.lot-param-row');
          if(rows.length>1)b.closest('.lot-param-row').remove();
          else{const only=rows[0]?.querySelector('input');if(only){only.value='';only.focus()}}
        }
      };
      lockFormOnce(form,async(_e,reqId)=>{
        const values=Object.fromEntries(new FormData(form));
        actor=values.Employee_ID;
        const payload={op:tab,Item_ID:id,...values,Record_Version:current.Record_Version||0};
        if(tab==='variant'&&index<0){
          payload.Options=Array.from(form.querySelectorAll('[name="Option_Parameter"]')).map(el=>el.value.trim()).filter(Boolean);
          delete payload.Option_Parameter;
          payload.op='variants';
        }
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
