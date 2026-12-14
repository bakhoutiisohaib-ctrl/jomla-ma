import { useEffect, useRef, useState } from 'react';
import { useLabels } from '../../i18n/useLabels';
import ProtectedImage from '../common/ProtectedImage';
import { Field } from '../common/WorkspaceUI';
import Icon from './office/OfficeIcon';
import { MAX_PHOTOS, MIN_PHOTOS, PHOTO_TYPES, canPublishPhotos } from './useProductPhotos';
import GoogleMediaPilot from './GoogleMediaPilot';
import LocalStudio from './LocalStudio';
import '../../styles/product-photos.css';

function Photo({ item, alt = '' }) {
  const [src, setSrc] = useState(null);
  const { url, file } = item;
  useEffect(() => {
    if (url || !file || !URL.createObjectURL) return;
    const temp = URL.createObjectURL(file);
    setSrc({ temp, file });
    return () => URL.revokeObjectURL(temp);
  }, [url, file]);
  if (url) return <ProtectedImage value={url} alt={alt}/>;
  return src?.file === file && src?.temp ? <img src={src.temp} alt={alt}/> : null;
}

export default function ProductPhotos({ photos, source, setSource, license, setLicense }) {
  const l = useLabels();
  const camera = useRef(null), picker = useRef(null), current = useRef(null);
  const { items, active, setActive, selectFile, replace, busy } = photos;
  const count = items.length;
  const editor = useRef(null);
  const position = Math.max(0, items.findIndex(p => p.id === active));
  const selected = items[position];
  const full = count >= MAX_PHOTOS;
  const cover = l('الغلاف','Couverture','Cover');
  const hints = [
    l('صوّر واجهة السلعة','Photographiez la face avant','Show the front'),
    l('صوّر الجهة الأخرى','Montrez un autre angle','Show another angle'),
    l('قرّب الكاميرا للتفاصيل','Photographiez les détails','Show a close-up'),
    l('زيد صورة التغليف','Ajoutez l’emballage','Show the packaging'),
    l('بيّن الحجم أو طريقة الاستعمال','Montrez la taille ou l’usage','Show scale or use')
  ];
  function move(to) {
    if (to < 0 || to >= count || busy) return;
    const order = [...items];
    order.splice(position, 1);
    order.splice(to, 0, selected);
    replace(order, selected.id);
  }
  function remove() {
    const rest = items.filter(p => p !== selected);
    replace(rest, rest[Math.min(position, rest.length - 1)]?.id);
  }
  useEffect(() => {
    if (!active || !current.current || !editor.current) return;
    // Only move the strip horizontally. Scrolling the thumbnail into view can
    // otherwise push the large preview behind the office's sticky header.
    const strip = current.current.parentElement;
    const thumb = current.current.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    const dx = thumb.left < bounds.left ? thumb.left - bounds.left - 3 :
      thumb.right > bounds.right ? thumb.right - bounds.right + 3 : 0;
    if (dx) strip.scrollBy?.({ left:dx, behavior:'instant' });
    if (window.innerWidth > 700) return;
    const panel = editor.current;
    const header = panel.closest('.atlas-supplier')?.querySelector('.mo-header, .supplier-header');
    const inset = header && ['sticky','fixed'].includes(getComputedStyle(header).position)
      ? header.getBoundingClientRect().height : 0;
    panel.style.scrollMarginTop = Math.ceil(inset + 10) + 'px';
    panel.scrollIntoView?.({ block:'start', behavior:'instant' });
  }, [active, position, count]);
  return <div className="pg-editor" ref={editor}>
    <div className="pg-guide" role="status">
      <span>{count < MIN_PHOTOS
        ? l('3 صور مختلفة على الأقل للنشر','3 photos différentes pour publier','3 different photos to publish')
        : count < 5 ? l('5 إلى 7 صور أفضل للعرض','5 à 7 photos conseillées','5 to 7 photos recommended')
        : l('الصورة الأولى هي الغلاف','La première photo est la couverture','The first photo is the cover')}</span>
      <bdi dir="ltr">{count} / {MAX_PHOTOS}</bdi>
    </div>
    <div className="pg-stage">
      {selected ? <>
        <Photo item={selected} alt={l('معاينة الصورة','Aperçu de la photo','Photo preview') + ' ' + (position + 1)}/>
        <span>{position === 0 ? cover : position + 1}</span>
      </> : <><Icon name="camera" size={54}/><strong>{hints[0]}</strong></>}
    </div>
    {selected && <>
      <div className="pg-strip" role="group" aria-label={l('صور المنتج','Photos du produit','Product photos')}>
        {items.map((p,i) => <button key={p.id} type="button" ref={i === position ? current : null}
          aria-pressed={i === position} onClick={() => setActive(p.id)}
          aria-label={l('عرض الصورة','Voir la photo','View photo')+' '+(i + 1)+(i ? '' : ' · '+cover)}>
          <Photo item={p}/>{!p.url && <i aria-label={l('لم تُرفع بعد','À importer','Not uploaded')}/>}
        </button>)}
      </div>
      <div className="pg-tools">
        {position > 0 && <button type="button" disabled={busy} onClick={() => move(0)}>{l('اجعلها الغلاف','En couverture','Make cover')}</button>}
        {position > 1 && <button type="button" disabled={busy} onClick={() => move(position-1)}>{l('تقديم','Avancer','Earlier')}</button>}
        {position + 1 < count && <button type="button" disabled={busy} onClick={() => move(position+1)}>{l('تأخير','Reculer','Later')}</button>}
        <button type="button" className="pg-remove" onClick={remove}
          aria-label={position ? l('إزالة الصورة','Retirer la photo','Remove photo')+' '+(position + 1) : l('إزالة الرئيسية','Retirer la principale','Remove cover')}>
          <Icon name="x" size={16}/>{l('حذف','Retirer','Remove')}
        </button>
      </div>
    </>}
    {selected && hints[count] && <p className="pg-hint">{hints[count]}</p>}
    <div className="pg-picker">
      <input type="file" ref={camera} hidden capture="environment" accept={PHOTO_TYPES} onChange={selectFile}
        aria-label={l('التقاط صورة بالكاميرا','Prendre une photo','Take a photo')}/>
      <input type="file" ref={picker} hidden multiple accept={PHOTO_TYPES} onChange={selectFile}
        aria-label={l('ملف الصورة (حتى 10MB)','Photos (10 Mo chacune)','Image files (10 MB each)')}/>
      <button type="button" disabled={busy || full} onClick={() => camera.current.click()}>
        <Icon name="camera" size={21}/>{l('التقاط صورة','Appareil photo','Take photo')}
      </button>
      <button type="button" disabled={busy || full} onClick={() => picker.current.click()}>
        <Icon name="image" size={21}/>{l('اختيار صور','Galerie','Choose photos')}
      </button>
    </div>
    {full && <p className="pg-hint">{l('وصلت إلى 10 صور. احذف واحدة لتغييرها.','10 photos. Retirez-en une pour la remplacer.','10 photos. Remove one to replace it.')}</p>}
    {selected && <LocalStudio photos={photos} selected={selected}/>}
    {process.env.REACT_APP_GOOGLE_MEDIA_PILOT === 'true' && !busy && canPublishPhotos(items) &&
      <GoogleMediaPilot key={items.slice(0, 3).map(p => p.url).join('|')} images={items.slice(0, 3).map(p => p.url)}/>}
    {items[0]?.file && !items[0].url && <details className="pg-optional">
      <summary>{l('وصف من صورة الغلاف','Description depuis la couverture','Description from cover')}</summary>
      <p>{l('سيتم رفع الصور وإرسال الغلاف للتحليل إن كانت الخدمة متاحة. بالرفع تؤكد حق استعمالها.','Importez les photos et envoyez la couverture pour analyse si disponible. Vous confirmez vos droits.','Upload photos and send the cover for analysis if available. Uploading confirms your rights.')}</p>
      <button type="button" onClick={() => photos.upload(true)} disabled={busy}>{l('اقتراح وصف من الصورة','Proposer une description visuelle','Suggest a description')}</button>
    </details>}
    <details className="pg-optional" open={source === 'licensed' || undefined}>
      <summary>{l('صور بترخيص؟','Photos sous licence ?','Licensed photos?')}</summary>
      <Field label={l('مصدر حق الصورة','Droits de l’image','Image rights')}><select value={source} onChange={e=>setSource(e.target.value)}>
        <option value="owned">{l('صوري','Mes photos','My photos')}</option>
        <option value="licensed">{l('لدي ترخيص','Sous licence','Licensed')}</option>
      </select></Field>
      {source === 'licensed' && <Field label={l('مرجع الترخيص','Référence de la licence','License reference')} maxLength={1000} value={license} onChange={e=>setLicense(e.target.value)}/>}
    </details>
  </div>;
}
