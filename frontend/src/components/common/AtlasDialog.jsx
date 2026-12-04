import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLabels } from '../../i18n/useLabels';
import '../../styles/atlas-negotiation.css';

export default function AtlasDialog({ title, label, subtitle, onClose, busy=false, closeIcon=false, variant, headerActions, children }) {
  const l=useLabels(), id=useId(), dialog=useRef(null), close=useRef(null), state=useRef({onClose,busy});
  state.current={onClose,busy};
  useEffect(()=>{
    const trigger=document.activeElement, overflow=document.body.style.overflow;
    const root=document.documentElement;
    const stableViewport=['app-coming','product-gallery','product-preview'].includes(variant);
    const preserveGutter=stableViewport && window.innerWidth>root.clientWidth && getComputedStyle(root).scrollbarGutter==='auto';
    const gutter=root.style.getPropertyValue('scrollbar-gutter'), gutterPriority=root.style.getPropertyPriority('scrollbar-gutter');
    if(preserveGutter)root.style.setProperty('scrollbar-gutter','stable');
    document.body.style.overflow='hidden';if(stableViewport)close.current?.focus({preventScroll:true});else close.current?.focus();
    function key(event) {
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!state.current.busy)state.current.onClose();}
      if(event.key==='Tab'){
        const items=[...dialog.current.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')].filter(e=>!e.disabled && e.tabIndex>=0 && !e.closest('[hidden]') && e.getClientRects().length);
        const first=items[0],last=items[items.length-1];
        if(!first){event.preventDefault();dialog.current.focus();}
        else if(event.shiftKey && (document.activeElement===first || !dialog.current.contains(document.activeElement))){event.preventDefault();last.focus();}
        else if(!event.shiftKey && (document.activeElement===last || !dialog.current.contains(document.activeElement))){event.preventDefault();first.focus();}
      }
    }
    document.addEventListener('keydown',key,true);
    return ()=>{document.removeEventListener('keydown',key,true);document.body.style.overflow=overflow;if(preserveGutter){if(gutter)root.style.setProperty('scrollbar-gutter',gutter,gutterPriority);else root.style.removeProperty('scrollbar-gutter');}if(trigger?.isConnected){if(stableViewport)trigger.focus({preventScroll:true});else trigger.focus();}};
  },[variant]);
  return createPortal(<div className={variant==='app-coming'?'atlas-trade-backdrop atlas-app-coming-backdrop':variant==='product-gallery'?'atlas-trade-backdrop atlas-product-gallery-backdrop':variant==='product-preview'?'atlas-trade-backdrop atlas-product-preview-backdrop':'atlas-trade-backdrop'} onClick={variant==='app-coming'?event=>{if(event.target===event.currentTarget&&!busy)onClose();}:undefined}><section ref={dialog} tabIndex="-1" role="dialog" aria-modal="true" aria-label={label} aria-labelledby={label?undefined:id} className={variant==='app-coming'?'atlas-trade-dialog atlas-app-coming-dialog':variant==='product-gallery'?'atlas-trade-dialog atlas-product-gallery-dialog':variant==='product-preview'?'atlas-trade-dialog atlas-product-preview-dialog':'atlas-trade-dialog'}>
    <header className="trade-dialog-header"><div><small>{subtitle ?? l('التفاوض وعرض السعر','Négociation et devis')}</small><h2 id={id}>{title}</h2></div><button ref={close} type="button" disabled={busy} onClick={onClose} aria-label={closeIcon?l('إغلاق','Fermer','Close'):undefined}>{closeIcon?<span aria-hidden="true">×</span>:l('إغلاق','Fermer')}</button>{headerActions}</header>
    <div className="trade-dialog-body">{children}</div>
  </section></div>,document.body);
}
