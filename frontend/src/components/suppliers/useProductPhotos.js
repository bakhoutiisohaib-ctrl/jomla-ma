import { useRef, useState } from 'react';
import { apiRequest } from '../../api/config';
import { getSessionToken } from '../../api/session';
import { mediaUrl } from '../../api/media';
import { firstCopy } from './photoStudio';
import { waitForJob } from '../../api/jobs';
import { useLabels } from '../../i18n/useLabels';

export const MIN_PHOTOS = 3, MAX_PHOTOS = 10;
export const PHOTO_TYPES = 'image/png,image/jpeg,image/webp,image/gif';
export function canPublishPhotos(list) {
  return list.length >= MIN_PHOTOS && list.length <= MAX_PHOTOS &&
    list.every(p => mediaUrl(p.url)) && new Set(list.map(p => p.url)).size === list.length;
}

// Files live only in the current editor, never in a save attempt or localStorage.
// The first row is the cover. Partial success preserves both order and pending files.
export default function useProductPhotos({ initial, controller, revision, saving, recoveryPending, mounted,
  setError, setMessage, setApproved, setForm, source, license }) {
  const l = useLabels();
  const serial = useRef(0);
  const [items, setItems] = useState(() => [initial.imageUrl, ...(initial.images || [])]
    .filter(Boolean).map((url, i) => ({ id: 'saved-' + i, url })));
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState('');
  const pending = items.filter(p => !p.url);
  const fields = { imageUrl: items[0]?.url || '', images: items.slice(1).map(p => p.url).filter(Boolean) };
  function invalidate() {
    controller.current?.abort();
    controller.current = null;
    revision.current++;
    setApproved(false);
    setConfirmed(false);
    setBusy(false);
    setProgress('');
    setMessage('');
    setError('');
  }
  function replace(next, selected) {
    if (saving.current || recoveryPending) return;
    invalidate();
    setItems(next);
    setActive(selected);
  }
  function selectFile(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length || saving.current || recoveryPending || controller.current) return;
    if (items.length + files.length > MAX_PHOTOS) {
      setError(l('الحد الأقصى 10 صور مع الغلاف. الأماكن المتبقية: ', '10 photos au maximum. Places restantes : ', '10 photos maximum. Spaces left: ') + (MAX_PHOTOS - items.length));
      return;
    }
    if (files.some(f => !PHOTO_TYPES.split(',').includes(f.type) || f.size < 1 || f.size > 10 * 1024 * 1024)) {
      setError(l('اختر صور PNG أو JPEG أو WebP أو GIF حتى 10MB للصورة.', 'PNG, JPEG, WebP ou GIF, 10 Mo par photo.', 'PNG, JPEG, WebP or GIF, 10 MB per photo.'));
      return;
    }
    const seen = new Set(items.map(p => p.original).filter(Boolean));
    const added = [];
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      added.push({ id: 'local-' + (++serial.current), file, original:file });
    }
    if (added.length) replace([...items, ...added], added[0].id);
    if (added.length !== files.length) setError(l('تجاهلنا الصور المكررة.', 'Doublons ignorés.', 'Duplicate photos skipped.'));
  }

  async function upload(analyze = false) {
    if (!pending.length || saving.current || recoveryPending || controller.current) return;
    if (source === 'licensed' && !license.trim()) return setError(l('أدخل مرجع الترخيص.', 'Renseignez la référence de la licence.', 'Enter the license reference.'));
    const task = new AbortController();
    const token = getSessionToken(), version = revision.current;
    const current = () => mounted.current && !task.signal.aborted && controller.current === task && token === getSessionToken();
    controller.current = task;
    setBusy(true); setApproved(false); setError(''); setMessage('');
    const known = new Set(items.map(p => p.url).filter(Boolean));
    const remember = (photo, url) => {
      if (!mediaUrl(url) || known.has(url)) throw Error(l('تعذر تأكيد الصورة المرفوعة.', 'Image importée non confirmée.', 'Uploaded image not confirmed.'));
      known.add(url);
      setItems(list => list.map(p => p.id === photo.id ? { ...p, url } : p));
    };
    try {
      if (window.crypto?.subtle && items.length > 1) {
        const copy = await firstCopy(items);
        if (!current()) return;
        if (copy !== -1) {
          setActive(items[copy].id);
          throw Error(l('احذف الصورة المكررة رقم ', 'Retirez la photo en double n° ', 'Remove duplicate photo #') + (copy + 1));
        }
      }
      for (const [index, photo] of pending.entries()) {
        if (!current()) return;
        const describe = analyze && items[0] === photo;
        setProgress((index + 1) + ' / ' + pending.length);
        const body = new FormData();
        body.append('image', photo.file);
        // Only reached from a deliberate upload action with the rights notice.
        body.append('hasImageRights', 'true');
        let data;
        try {
          data = await apiRequest(describe ? '/product-ai/enhance' : '/product-ai/upload', {
            method:'POST', body, token, signal:task.signal
          });
        } catch (e) {
          if (current() && describe && e.status === 503 && mediaUrl(e.data?.imageUrl)) remember(photo, e.data.imageUrl);
          throw e;
        }
        if (!current()) return;
        remember(photo, data?.imageUrl);
        if (describe && data.job) {
          const coverUrl = data.imageUrl;
          setMessage(l('الصورة محفوظة، والتحليل جارٍ في الخلفية…', 'Image enregistrée, analyse en cours en arrière-plan…', 'Photo saved. Analysing…'));
          data = await waitForJob(data.job, { signal:task.signal, token });
          if (!current()) return;
          if (!data || (data.imageUrl && data.imageUrl !== coverUrl)) throw Error(l('تعذر تأكيد نتيجة الصورة.', 'Résultat non confirmé.', 'Photo result not confirmed.'));
        }
        if (describe && data.draft && revision.current === version) {
          setForm(f => ({ ...f, name:data.draft.title, category:data.draft.category, description:data.draft.description }));
        }
      }
      setConfirmed(true);
      setMessage(analyze
        ? l('راجع الوصف المرئي، وأدخل الأسعار والتوفر والمواصفات بنفسك.', 'Vérifiez la description et complétez les informations.', 'Check the suggested description and add pricing and details.')
        : l('تم رفع الصور. راجع البيانات قبل النشر.', 'Photos importées. Vérifiez les données avant publication.', 'Photos uploaded. Review before publishing.'));
    } catch (e) {
      if (current() && e.name !== 'AbortError') { setMessage(''); setError(e.message); }
    } finally {
      if (current()) { controller.current = null; setBusy(false); setProgress(''); }
    }
  }
  return { items, active, setActive, replace, invalidate, selectFile, pending:pending.length, upload, busy, progress, fields, confirmed };
}
