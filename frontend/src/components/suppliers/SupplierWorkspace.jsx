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
  const shortcut=(key,icon,label,count)=> <button type="button" className="supplier-bell supplier-office-shortcut" onClick={()=>onTab(key)} aria-label={label+': '+count}><MarketIcon name={icon}/><small>{key==='direct'?l('الرسائل','Messages','Messages'):label}</small>{count==='—'||count>0?<span>{count>99?'99+':count}</span>:null}</button>;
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
          {tabs.some(([key,,ok])=>key==='direct'&&ok)&&shortcut('direct','message',l('تنبيهات الرسائل (آخر 50)','Alertes messages (50 dernières)','Message alerts (latest 50)'),messageCount)}
          <button type="button" className="supplier-bell supplier-office-shortcut" onClick={onNotifications} aria-label={l('تنبيهات الحساب','Alertes du compte','Account alerts')+': '+unread}><MarketIcon name="bell"/><small>{l('الإشعارات','Notifications','Alerts')}</small>{unread==='—'||unread>0?<span>{unread>99?'99+':unread}</span>:null}</button>
        </div>
        {children}
      </div>
      <nav aria-label={l('الحساب واللغة','Compte et langue','Account and language')}><button onClick={onBack}>{l('السوق','Catalogue','Market')}</button><LanguageSwitch compact/><button onClick={onLogout}>{l('خروج','Déconnexion','Sign out')}</button></nav>
    </header></>;
}
const navIcons = {overview:'grid',organization:'user',stores:'store',products:'package',drafts:'eye',rfq:'message',direct:'message',sourcing:'search',notifications:'bell',wholesale:'truck',jobs:'camera',verification:'user',reviews:'heart',trades:'package'};
const primaryKeys=['overview','rfq','products','direct'];
export function SupplierSidebar({ profile,tabs,tab,onTab }) {
  const l=useLabels();
  const [expanded,setExpanded]=useState(()=>window.innerWidth>700);
  useEffect(()=>{
    const media=window.matchMedia?.('(max-width:700px)');
    if(!media)return;
    const change=()=>setExpanded(!media.matches);
    change();media.addEventListener('change',change);
    return()=>media.removeEventListener('change',change);
  },[]);
  const allowed=tabs.filter(([key,,ok])=>ok&&key!=='add');
  const item=([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>{onTab(key);if(window.innerWidth<=700)setExpanded(false)}}><MarketIcon name={navIcons[key]}/><span>{label}</span></button>;
  return <aside className="supplier-sidebar">
    <BrandHomeLink className="supplier-brand"><span>ج</span><div><strong>{profile.name}</strong><small>{l('مساحة المورد','Espace fournisseur','Supplier office')}</small></div></BrandHomeLink>
    <nav aria-label={l('أقسام المورد','Espace fournisseur','Supplier sections')}>
      <div className="supplier-primary-nav">{primaryKeys.map(key=>allowed.find(row=>row[0]===key)).filter(Boolean).map(item)}</div>
      <details open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}><summary><MarketIcon name="grid"/><span>{l('المزيد','Plus','More')}</span></summary><div className="supplier-extra-nav">{allowed.filter(([key])=>!primaryKeys.includes(key)).map(item)}</div></details>
    </nav>
    <p className="supplier-sidebar-note">{l('متجر معتمد للنشر. توثيق تجاري اختياري.', 'Boutique approuvée pour publier. Vérification commerciale facultative.','Approved store required for publication. Commercial verification is optional.')}</p>
  </aside>;
}
