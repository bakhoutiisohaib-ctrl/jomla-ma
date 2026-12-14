import { useEffect, useRef, useState } from 'react';
import { useLabels } from '../../i18n/useLabels';
import { makeClip, videoType, enhancePhoto } from './photoStudio';
import { MIN_PHOTOS } from './useProductPhotos';

export default function LocalStudio({ photos, selected }) {
  const l = useLabels();
  const { items, replace, busy } = photos;
  const [previewUrls,setPreviewUrls] = useState(null);
  const [showOriginal,setShowOriginal] = useState(false);
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [working,setWorking] = useState('');
  const job = useRef(null);
  const local = items.filter(p => p.file);
  const enough = local.length >= MIN_PHOTOS;
  const edit = selected.file && !selected.url;
  const video = enough && videoType();
  useEffect(() => {
    setResult(null);
    setWorking('');
    setError('');
    return () => {
      job.current?.abort();
      job.current = null;
    };
  }, [items,selected,busy]);
  useEffect(() => {
    if (!result) {
      setPreviewUrls(null);
      return;
    }
    const url = URL.createObjectURL(result.data);
    const original = result.kind === 'video' ? '' : URL.createObjectURL(result.selected.original);
    setPreviewUrls({ result, url, original });
    return () => {
      URL.revokeObjectURL(url);
      if (original) URL.revokeObjectURL(original);
    };
  }, [result]);
  if (!window.createImageBitmap || (!edit && !video)) return null;
  function applySelectedPhoto(file) {
    replace(items.map(p => p === selected ? { ...p, file } : p), selected.id);
  }
  async function prepare(kind) {
    if (job.current || busy) return;
    setResult(null); setShowOriginal(false); setError(''); setWorking(kind);
    const task = new AbortController();
    job.current = task;
    try {
      const data = kind === 'video' ? await makeClip(local,task.signal) : await enhancePhoto(selected.original,task.signal,kind);
      if (!task.signal.aborted) setResult({ kind, data, items, selected });
    } catch {
      if (!task.signal.aborted) setError(kind === 'video'
        ? l('تأكد من اختلاف الصور وخلي الصفحة مفتوحة أثناء التصدير.','Utilisez des photos différentes et gardez la page ouverte.','Use distinct photos and keep this page open.')
        : kind === 'light'
        ? l('ما لقيناش تحسين واضح للإضاءة. خلّي الصورة الأصلية.','Aucun gain de lumière net. Gardez l’original.','No clear lighting improvement. Keep the original.')
        : l('ما قدرناش نفصل الخلفية بثقة. جرّب خلفية موحّدة أو احتفظ بالأصل.','Fond difficile à isoler. Essayez un fond uni ou gardez l’original.','Could not isolate the background. Try a plain backdrop or keep the original.'));
    } finally {
      if (job.current === task) { setWorking(''); job.current = null; }
    }
  }
  const url = previewUrls?.url;
  const preview = !busy && result && result.items === items && result.selected === selected && previewUrls?.result === result;
  return <details className="pg-optional">
    <summary>{l('استوديو الصور والفيديو','Studio photo et vidéo','Photo and video studio')}</summary>
    <p>{l('المعالجة على جهازك. اختَر 3 صور مختلفة أو أكثر لصنع فيديو.','Traitement sur votre appareil. Choisissez au moins 3 photos différentes pour une vidéo.','Processed on your device. Choose at least 3 different photos for a video.')}</p>
    <div className="pg-studio-actions">
      {edit && <button type="button" disabled={busy || !!working} onClick={() => selected.file !== selected.original ? applySelectedPhoto(selected.original) : prepare('photo')}>
        {selected.file !== selected.original ? l('استرجاع الأصل','Rétablir l’original','Restore original') : l('خلفية بيضاء ذكية','Fond blanc intelligent','Smart white backdrop')}
      </button>}
      {video && <button type="button" disabled={busy || !!working} onClick={() => prepare('video')}>
        {l('صنع فيديو','Créer une vidéo','Create video') + ' (' + local.length + ')'}
      </button>}
      {edit && selected.file === selected.original && <button type="button" disabled={busy || !!working} onClick={() => prepare('light')}>
        {l('تحسين الإضاءة','Éclaircir','Improve lighting')}
      </button>}
    </div>
    {enough && !video && <p>{l('المتصفح لا يدعم تصدير الفيديو.','Export vidéo non pris en charge.','This browser cannot export video.')}</p>}
    {working && <div className="pg-studio-actions" role="status">
      {l('جارٍ التحضير…','Préparation…','Preparing…')}
      <button type="button" onClick={() => { job.current?.abort(); job.current=null; setWorking(''); }}>{l('توقف','Arrêter','Stop')}</button>
    </div>}
    {error && <p className="pg-warning" role="alert">{error}</p>}
    {preview && (result.kind === 'video' ? <>
      <video className="pg-result" controls playsInline muted src={url}/>
      <a href={url} download={'product.'+(result.data.type === 'video/mp4' ? 'mp4' : 'webm')}>{l('تحميل الفيديو على جهازك','Télécharger la vidéo','Download video')}</a>
      <p>{l('الفيديو للتحميل فقط، ما كيتنشرش مع المنتج.','Téléchargement uniquement, sans publication.','Download only. Not published with the listing.')}</p>
    </> : <>
      <img className="pg-result" src={showOriginal ? previewUrls.original : url}
        alt={showOriginal ? l('الصورة الأصلية','Photo originale','Original photo') : l('النتيجة المقترحة','Résultat proposé','Proposed change')}/>
      <div className="pg-studio-actions">
        <button type="button" onClick={() => setShowOriginal(value => !value)}>
          {showOriginal ? l('شوف التعديل','Voir la retouche','Show edit') : l('قارن بالأصل','Comparer à l’original','Compare with original')}
        </button>
      </div>
      <p>{l('تأكد أن الحواف والكتابة والتفاصيل بقاو صحيحين.','Vérifiez les contours, textes et détails.','Check edges, labels and details carefully.')}</p>
      <div className="pg-studio-actions">
        <button type="button" className="pg-use" disabled={busy || showOriginal} onClick={() => applySelectedPhoto(result.data)}>{l('استعمل النتيجة','Utiliser','Use result')}</button>
        <button type="button" onClick={() => setResult(null)}>{l('خلي الأصل','Garder l’original','Keep original')}</button>
      </div>
    </>)}
  </details>;
}
