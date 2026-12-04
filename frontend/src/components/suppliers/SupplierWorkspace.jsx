import BrandHomeLink from '../common/BrandHomeLink';
import LanguageSwitch from '../../i18n/LanguageSwitch';
import { useEffect, useState } from 'react';
import { useLabels } from '../../i18n/useLabels';
import { MarketIcon } from '../common/MarketLayout';
import '../../styles/atlas-supplier.css';

export function SupplierHeader({ title, advanced, onModeChange, unread, onNotifications, onBack, onLogout, children }) {
  const l = useLabels();
  return <><a className="supplier-skip" href="#supplier-main">{l('تجاوز إلى المحتوى','Aller au contenu','Skip to content')}</a>
    <header className="supplier-header">
      <h1>{title}</h1>
      <div className="supplier-top-actions">
        <div className="supplier-mode" role="group" aria-label={l('طريقة عرض المكتب','Mode du bureau','Office mode')}>
          <button type="button" aria-pressed={!advanced} onClick={()=>onModeChange(false)}>{l('مبسط','Simple','Simple')}</button>
          <button type="button" aria-pressed={advanced} onClick={()=>onModeChange(true)}>{l('متقدم','Avancé','Advanced')}</button>
        </div>
        {children}
      </div>
      <nav aria-label={l('الحساب واللغة','Compte et langue','Account and language')}><button onClick={onBack}>{l('السوق','Catalogue','Market')}</button><LanguageSwitch compact/><button className="supplier-bell" onClick={onNotifications} aria-label={l('تنبيهات الحساب','Alertes du compte','Account alerts')+': '+unread}><MarketIcon name="bell"/>{unread>0&&<span>{unread>99?'99+':unread}</span>}</button><button onClick={onLogout}>{l('خروج','Déconnexion','Sign out')}</button></nav>
    </header></>;
}
export const advancedSupplierTabs = ['wholesale','jobs','verification','reviews','trades'];
const navIcons = {overview:'grid',organization:'user',stores:'store',products:'package',drafts:'eye',rfq:'message',direct:'message',sourcing:'search',notifications:'bell',wholesale:'truck',jobs:'camera',verification:'user',reviews:'heart',trades:'package'};
const primaryKeys=['overview','rfq','products','direct'];
export function SupplierSidebar({ profile,tabs,tab,onTab,advanced }) {
  const l=useLabels();
  const [expanded,setExpanded]=useState(()=>window.innerWidth>700);
  useEffect(()=>{
    const media=window.matchMedia?.('(max-width:700px)');
    if(!media)return;
    const change=()=>setExpanded(!media.matches);
    change();media.addEventListener('change',change);
    return()=>media.removeEventListener('change',change);
  },[]);
  const allowed=tabs.filter(([key,,ok])=>ok&&key!=='add'&&(advanced||!advancedSupplierTabs.includes(key)));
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
