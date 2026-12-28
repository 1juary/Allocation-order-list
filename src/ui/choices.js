import {escapeHtml as h} from '../model.js';
import {thumb} from '../photos.js';

// Keep form options and domain restrictions authoritative. Only paint the visible
// prefix of the result set, extending it for scrolling and keyboard navigation.
const pages=new WeakMap();
const pageSize=40;
export function showChoices(list,rows,render,empty='',keep=false){
  const top=keep?list.scrollTop:0;
  const limit=keep?list.children.length:0;
  list.innerHTML=rows.length?'':empty;
  let count=0;
  function through(index){
    const end=Math.min(rows.length,Math.ceil((index+1)/pageSize)*pageSize);
    if(end<=count)return;
    const html=rows.slice(count,end).map((row,i)=>render(row,count+i)).join('');
    count=end;
    list.insertAdjacentHTML('beforeend',html);
  }
  if(!rows.length){
    pages.delete(list);
    list.onscroll=null;
    return;
  }
  pages.set(list,{through,length:rows.length});
  through(Math.max(0,limit-1));
  list.scrollTop=top;
  list.onscroll=()=>{
    if(list.scrollTop+list.clientHeight>=list.scrollHeight-100)through(count);
  };
}

export function ensureChoice(list,index){
  const page=pages.get(list);
  if(page)page.through(index<0?page.length-1:index);
}

export function choiceContent(id,label,detail='',prefix=''){
  return `<span class="choice-name">${id?thumb(id):''}${prefix}<span>${h(label)}</span></span>${detail?`<small>${h(detail)}</small>`:''}`;
}

export function materialChoice(item,extra='',prefix=''){
  const detail=[item.Item_ID,item.Drawing_Number,item.Project_Code,extra].filter(Boolean).join(' · ');
  return choiceContent(item.Item_ID,item.Item_Name+(item.Status==='Deprecated'?'（停用）':''),detail,prefix);
}
