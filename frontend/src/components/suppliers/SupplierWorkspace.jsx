import BrandHomeLink from '../common/BrandHomeLink';
import LanguageSwitch from '../../i18n/LanguageSwitch';
import { useEffect, useState } from 'react';
import { useLabels } from '../../i18n/useLabels';
import { MarketIcon } from '../common/MarketLayout';
import '../../styles/atlas-supplier.css';

export function SupplierHeader({ title, tabs, onTab, unread, onNotifications, requestCount, messageCount, onBack, onLogout, children }) {
  const l = useLabels();
  const [query,setQuery]=useState('');
  const results=query.trim()?tabs.filter(([key,label,allowed])=>allowed&&key!=='notifications'&&label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())):[];
  const shortcut=(key,icon,label,count)=> <button type="button" className="supplier-bell supplier-office-shortcut" onClick={()=>onTab(key)} aria-label={label+': '+count}><MarketIcon name={icon}/><small>{icon==='message'?l('الرسائل','Messages','Messages'):label}</small>{count==='—'||count>0?<span>{count>99?'99+':count}</span>:null}</button>;
  return <><a className="supplier-skip" href="#supplier-main">{l('تجاوز إلى المحتوى','Aller au contenu','Skip to content')}</a>
    <header className="supplier-header">
      <h1>{title}</h1>
      <div className="supplier-top-actions">
        <div className="supplier-office-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setQuery('')}}>
          <MarketIcon name="search"/><input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setQuery('');if(e.key==='Enter'&&results.length===1){onTab(results[0][0]);setQuery('')}}} placeholder={l('بحث في الأقسام','Chercher une rubrique','Find a section')} aria-label={l('بحث في أقسام المكتب','Rechercher dans le bureau','Search office sections')}/>
          {query.trim()&&<div className="supplier-office-search-results">{results.length?results.map(([key,label])=><button type="button" key={key} onClick={()=>{onTab(key);setQuery('')}}>{label}</button>):<small>{l('لا توجد أقسام مطابقة','Aucune rubrique','No matching sections')}</small>}</div>}
        </div>
        <div className="supplier-office-shortcuts">
          {tabs.some(([key,,ok])=>key==='rfq'&&ok)&&shortcut('rfq','package',l('طلبات جديدة','Nouvelles demandes','New requests'),requestCount)}
          {tabs.some(([key,,ok])=>['direct','rfq'].includes(key)&&ok)&&shortcut(tabs.some(([key,,ok])=>key==='direct'&&ok)?'direct':'rfq','message',l('تنبيهات الرسائل (آخر 50)','Alertes messages (50 dernières)','Message alerts (latest 50)'),messageCount)}
          <button type="button" className="supplier-bell supplier-office-shortcut" onClick={onNotifications} aria-label={l('تنبيهات الحساب','Alertes du compte','Account alerts')+': '+unread}><MarketIcon name="bell"/><small>{l('الإشعارات','Notifications','Alerts')}</small>{unread==='—'||unread>0?<span>{unread>99?'99+':unread}</span>:null}</button>
        </div>
        {children}
      </div>
      <nav aria-label={l('الحساب واللغة','Compte et langue','Account and language')}><button onClick={onBack}>{l('السوق','Catalogue','Market')}</button><LanguageSwitch compact/><button onClick={onLogout}>{l('خروج','Déconnexion','Sign out')}</button></nav>
    </header></>;
}
// Each underlying destination remains permission-filtered and is mounted once.
const groups = [
 {id:'overview',keys:['overview'],icon:'grid',label:['مكتبي','Mon bureau','My office']},
 {id:'products',keys:['products','drafts','jobs'],icon:'package',label:['منتجاتي','Mes produits','My products']},
 {id:'stores',keys:['stores','verification','reviews'],icon:'store',label:['متاجري','Mes boutiques','My stores']},
 {id:'opportunities',keys:['sourcing','wholesale'],icon:'truck',label:['الفرص التجارية','Opportunités commerciales','Business opportunities']},
 {id:'trades',keys:['trades'],icon:'package',label:['المعاملات','Transactions','Transactions']},
 {id:'organization',keys:['organization'],icon:'user',label:['الشركة والفريق','Entreprise et équipe','Company and team']},
 {id:'communication',keys:['direct','rfq'],icon:'message',label:['الرسائل والطلبات','Messages et demandes','Messages and requests']}
];
const innerLabels={
 products:['كل المنتجات','Tous les produits','All products'],
 stores:['إدارة المتاجر','Gestion des boutiques','Manage stores']
};
const allowedRows=(tabs,group)=>group.keys.map(k=>tabs.find(([key,,ok])=>key===k&&ok)).filter(Boolean);
const groupFor=tab=>groups.find(g=>g.keys.includes(tab));
export function supplierSectionTitle(tab,tabs,l){
 const group=groupFor(tab);
 return group?l(...group.label):tabs.find(([key])=>key===tab)?.[1];
}
export function SupplierSectionNav({tabs,tab,onTab}){
 const l=useLabels(),group=groupFor(tab);
 if(!group||group.keys.length<2)return null;
 const rows=allowedRows(tabs,group);
 if(rows.length<2)return null;
 return <nav className="supplier-section-nav" aria-label={l('أقسام '+group.label[0],'Rubriques : '+group.label[1],group.label[2]+' sections')}>
  {rows.map(([key,label])=><button type="button" key={key} data-section={key} aria-pressed={key===tab} onClick={()=>onTab(key)}>{innerLabels[key]?l(...innerLabels[key]):label}</button>)}
 </nav>;
}
export function SupplierSidebar({ profile,tabs,tab,onTab }) {
 const l=useLabels();
 const [expanded,setExpanded]=useState(()=>window.innerWidth>700);
 useEffect(()=>{
  const media=window.matchMedia?.('(max-width:700px)');
  if(!media)return;
  const change=()=>setExpanded(!media.matches);
  change();
  media.addEventListener('change',change);
  return()=>media.removeEventListener('change',change);
 },[]);
 const visible=groups.filter(g=>g.id!=='communication'&&allowedRows(tabs,g).length);
 const primary=visible.filter(g=>['overview','products','stores'].includes(g.id));
 const extra=visible.filter(g=>!primary.includes(g));
 const item=g=><button key={g.id} type="button" data-office-group={g.id} aria-pressed={g.keys.includes(tab)||(g.id==='products'&&tab==='add')} onClick={()=>{const rows=allowedRows(tabs,g);onTab(rows.find(([key])=>key===tab)?.[0]||rows[0][0]);if(window.innerWidth<=700)setExpanded(false)}}><MarketIcon name={g.icon}/><span>{l(...g.label)}</span></button>;
 return <aside className="supplier-sidebar">
  <BrandHomeLink className="supplier-brand"><span aria-hidden="true"><MarketIcon name="store"/></span><div><strong dir="ltr">Jomla<span>.ma</span></strong><small>{profile.name}</small></div></BrandHomeLink>
  <nav aria-label={l('أقسام المورد','Espace fournisseur','Supplier sections')}>
   <div className="supplier-primary-nav">{primary.map(item)}</div>
   {extra.length>0&&<details className="supplier-group-disclosure" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}><summary><MarketIcon name="grid"/><span>{l('المزيد','Plus','More')}</span></summary><div className="supplier-extra-nav">{extra.map(item)}</div></details>}
  </nav>
  {visible.some(g=>g.id==='products'||g.id==='stores')&&<p className="supplier-sidebar-note">{l('متجر معتمد للنشر. توثيق تجاري اختياري.', 'Boutique approuvée pour publier. Vérification commerciale facultative.','Approved store required for publication. Commercial verification is optional.')}</p>}
 </aside>;
}
