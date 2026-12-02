import { useLabels } from '../../i18n/useLabels';
import { MarketIcon } from './MarketLayout';
import { useState } from 'react';
import AtlasDialog from './AtlasDialog';
import '../../styles/atlas-business-types.css';

export const BUSINESS_TYPES = [
  ['manufacturer', 'factory', 'المصنعون', 'Fabricants', 'Manufacturers', 'مصنّع', 'Fabricant', 'Manufacturer'],
  ['importer', 'ship', 'المستوردون', 'Importateurs', 'Importers', 'مستورد', 'Importateur', 'Importer'],
  ['distributor', 'truck', 'الموزعون', 'Distributeurs', 'Distributors', 'موزع', 'Distributeur', 'Distributor'],
  ['wholesaler', 'warehouse', 'تجار الجملة', 'Grossistes', 'Wholesalers', 'تاجر جملة', 'Grossiste', 'Wholesaler'],
  ['farmer', 'farm', 'فلاحون ومنتجون', 'Agriculteurs et producteurs', 'Farmers & growers', 'فلاح أو منتج فلاحي', 'Agriculteur ou producteur', 'Farmer or grower'],
  ['artisan', 'pottery', 'حرفيون وتعاونيات', 'Artisans et coopératives', 'Artisans & co-ops', 'حرفي أو تعاونية', 'Artisan ou coopérative', 'Artisan or co-op']
];
export const canonicalTypes = values => BUSINESS_TYPES.map(([key]) => key).filter(key => Array.isArray(values) && values.includes(key));
export function validTypes(values) {
  return Array.isArray(values) && canonicalTypes(values).length === values.length;
}
const referenceTypePaths={
  factory:'M3 21V10l6 3v-3l6 3V5h6v16zM7 17h2M12 17h2M17 17h2',
  store:'M3 10 5 4h14l2 6v3a3 3 0 0 1-5 2 3 3 0 0 1-4 0 3 3 0 0 1-4 0 3 3 0 0 1-5-2zM5 16v5h14v-5M10 21v-5h4v5',
  farm:'m3 11 9-8 9 8v10H3zM9 21v-7h6v7M12 14V8M7 8l5-5 5 5M4 16h5M15 16h5',
  pottery:'M8 3h8M10 3v3c-4 3-6 6-6 10 0 4 3 5 8 5s8-1 8-5c0-4-2-7-6-10V3M8 10h8M7 16h10',
  ship:'M4 21h16M5 14l7 7 7-7-2-3H7zM12 11V3M8 6h8M4 17h16'
};
function ReferenceTypeIcon({name}) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={referenceTypePaths[name]}/></svg>;
}
export function BusinessTypeFilter({ selected, onSelect, referenceHome=false }) {
  const l = useLabels();
  const [groupOpen,setGroupOpen]=useState(false);
  if(referenceHome) {
    const groups=[
      {key:'manufacturer',icon:'factory',label:l('مصانع ومصنّعون','Fabricants et usines','Factories & makers')},
      {key:'wholesale-group',icon:'store',label:l('تجار الجملة والموزعون','Grossistes et distributeurs','Wholesalers & distributors')},
      {key:'farmer',icon:'farm',label:l('فلاحون ومنتجون','Agriculteurs et producteurs','Farmers & growers')},
      {key:'artisan',icon:'pottery',label:l('حرفيون وتعاونيات','Artisans et coopératives','Artisans & co-ops')},
      {key:'importer',icon:'ship',label:l('مستوردون','Importateurs','Importers')}
    ];
    const grouped=['wholesaler','distributor'].includes(selected);
    const title=l('استكشف حسب نوع المورد','Découvrir les vendeurs par activité','Discover by supplier type');
    const groupTitle=groups[1].label;
    return <section className="atlas-business-types atlas-reference-types" aria-label={title}>
      <div className="atlas-business-heading"><h2>{title}</h2>{selected?
        <button type="button" className="atlas-types-clear" onClick={()=>onSelect('')}>{l('كل الموردين','Tous les fournisseurs','All suppliers')}</button>:
        <small>{l('تصفح بحسب النشاط','Par activité','By role')}</small>}</div>
      <div className="atlas-types-grid">{groups.map(({key,icon,label})=><button key={key} type="button" data-type-group={key} aria-pressed={key==='wholesale-group'?grouped:selected===key} aria-haspopup={key==='wholesale-group'?'dialog':undefined}
        onClick={()=>key==='wholesale-group'?setGroupOpen(true):onSelect(selected===key?'':key)}>
        <span className="atlas-reference-type-icon"><ReferenceTypeIcon name={icon}/></span><span>{label}</span></button>)}</div>
      <p className="atlas-types-note">{l('من المصنع أو المزرعة أو متجر الجملة — نشاط المورد تصريح وليس توثيقاً','De l’usine au grossiste — activité déclarée par le vendeur, non certifiée','From factory to farm or wholesale — supplier-declared activity, not certification')}</p>
      {groupOpen&&<AtlasDialog title={groupTitle} subtitle="" closeIcon onClose={()=>setGroupOpen(false)}>
        <p>{l('اختر النشاط المصرح به. الاختيار لا يمنح توثيقاً.','Choisissez l’activité déclarée, sans certification.','Choose the declared activity, not a certification.')}</p>
        <div className="atlas-types-subchoices">{BUSINESS_TYPES.filter(([key])=>['wholesaler','distributor'].includes(key)).map(([key,,ar,fr,en])=><button key={key} type="button" aria-pressed={selected===key} onClick={()=>{setGroupOpen(false);onSelect(selected===key?'':key)}}>{l(ar,fr,en)}</button>)}</div>
      </AtlasDialog>}
    </section>;
  }
  return <section className="atlas-business-types" aria-label={l('مصدر التوريد', 'Source d’approvisionnement', 'Supply source')}>
    <div className="atlas-business-heading"><h2>{l('تسوق حسب مصدر التوريد', 'Achetez par source d’approvisionnement', 'Shop by supply source')}</h2>
    {selected && <button type="button" className="atlas-types-clear" onClick={() => onSelect('')}>{l('كل الموردين', 'Tous les fournisseurs', 'All suppliers')}</button>}</div>
    <div className="atlas-types-grid">{BUSINESS_TYPES.map(([key, icon, ar, fr, en]) => <button key={key} type="button" aria-pressed={selected === key} onClick={() => onSelect(selected === key ? '' : key)}><MarketIcon name={icon}/><span>{l(ar, fr, en)}</span></button>)}</div>
    <p className="atlas-types-note">{l('الأنشطة حسب تصريح المورد، وليست شهادة توثيق.', 'Activités déclarées par les fournisseurs, sans certification.', 'Supplier-declared activities, not certification.')}</p>
  </section>;
}
export function BusinessTypeChoices({ values, onChange, disabled }) {
  const l = useLabels();
  return <fieldset className="atlas-type-choices" disabled={disabled}>
    <legend>{l('نشاطك التجاري (اختياري)', 'Votre activité (facultatif)', 'Your business activity (optional)')}</legend>
    <p>{l('اختر كل ما ينطبق عليك. يظهر التصريح للمشترين ولا يمنح توثيقاً.', 'Choisissez toutes les activités applicables. Déclaration publique, sans certification.', 'Choose all that apply. Public declaration, not certification.')}</p>
    {BUSINESS_TYPES.map(([key, icon, ar, fr, en, singleAr, singleFr, singleEn]) => <label className="check" key={key}><input type="checkbox" checked={values.includes(key)} onChange={e => onChange(canonicalTypes(e.target.checked ? [...values, key] : values.filter(v => v !== key)))} />{l(singleAr, singleFr, singleEn)}</label>)}
  </fieldset>;
}
export function DeclaredBusinessTypes({ values }) {
  const l = useLabels(), types = canonicalTypes(values);
  if (!types.length) return null;
  return <p className="atlas-types-note">{l('نشاط مصرح به', 'Activité déclarée', 'Declared activity')}: {BUSINESS_TYPES.filter(([key]) => types.includes(key)).map(([, , , , , ar, fr, en]) => l(ar, fr, en)).join(' · ')}</p>;
}
