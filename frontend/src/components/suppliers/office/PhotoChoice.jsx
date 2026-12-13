import { useRef } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import AtlasDialog from '../../common/AtlasDialog';
import Icon from './OfficeIcon';

// Reuse ProductEditor's validation, preview and rights confirmation. No automatic upload.
export default function PhotoChoice({ selectFile, close, manual }) {
  const l = useLabels();
  const camera = useRef(null);
  const gallery = useRef(null);
  const selected = event => {
    if (event.target.files?.length) { selectFile(event); close(); }
  };
  const accept = 'image/png,image/jpeg,image/webp,image/gif';
  return <AtlasDialog title={l('إضافة منتج جديد','Ajouter un produit','Add a product')}
    subtitle={l('اختر طريقة إضافة سلعتك','Choisissez une méthode','Choose a method')} onClose={close} closeIcon>
    <div className="mo mo-form mo-choice">
      <input ref={camera} type="file" hidden capture="environment" accept={accept} onChange={selected}/>
      <input ref={gallery} type="file" hidden accept={accept} onChange={selected}/>
      <button type="button" onClick={() => camera.current.click()}><Icon name="camera" size={24}/>
        {l('التقاط صورة بالكاميرا','Prendre une photo','Take a photo')}</button>
      <button type="button" onClick={() => gallery.current.click()}><Icon name="image" size={24}/>
        {l('اختيار صورة من الهاتف أو الحاسوب','Choisir une photo','Choose an image')}</button>
      <button type="button" onClick={() => { close(); manual(); }}><Icon name="plus" size={24}/>
        {l('إضافة يدوية كمسودة','Brouillon manuel','Manual draft')}</button>
      <small>{l('ما كترتفع الصورة حتى تأكد حق الاستعمال وتختار الرفع.','Envoi uniquement après confirmation des droits et validation.',
        'Nothing is uploaded until you confirm image rights and choose upload.')}</small>
    </div>
  </AtlasDialog>;
}
