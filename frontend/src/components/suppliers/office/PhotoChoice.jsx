import { useRef } from 'react';
import { useLabels } from '../../../i18n/useLabels';
import { PHOTO_TYPES } from '../useProductPhotos';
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
  const accept = PHOTO_TYPES;
  return <AtlasDialog title={l('إضافة منتج جديد','Ajouter un produit','Add a product')}
    subtitle={l('اختر طريقة إضافة سلعتك','Choisissez une méthode','Choose a method')} onClose={close} closeIcon>
    <div className="mo mo-form mo-choice">
      <input ref={camera} type="file" hidden capture="environment" accept={accept} onChange={selected}/>
      <input ref={gallery} type="file" multiple hidden accept={accept} onChange={selected}/>
      <button type="button" onClick={() => camera.current.click()}><Icon name="camera" size={24}/>
        {l('التقاط صورة بالكاميرا','Prendre une photo','Take a photo')}</button>
      <button type="button" onClick={() => gallery.current.click()}><Icon name="image" size={24}/>
        {l('اختيار صور من الهاتف أو الحاسوب','Choisir des photos','Choose photos')}</button>
      <button type="button" onClick={() => { close(); manual(); }}><Icon name="plus" size={24}/>
        {l('إضافة يدوية كمسودة','Brouillon manuel','Manual draft')}</button>
      <small>{l('3 صور مختلفة على الأقل للنشر. تقدر تكملها من بعد.', '3 photos différentes pour publier. Vous pouvez les ajouter plus tard.', 'Publish with at least 3 different photos. You can add them later.')}</small>
    </div>
  </AtlasDialog>;
}
