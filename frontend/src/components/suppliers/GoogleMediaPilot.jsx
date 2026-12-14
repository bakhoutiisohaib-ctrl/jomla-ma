import { useEffect, useRef, useState } from 'react';
import { API, apiRequest } from '../../api/config';
import { waitForJob } from '../../api/jobs';
import { clearSession, getSessionToken, useSessionToken } from '../../api/session';
import { MEDIA_REFRESH_MS, MEDIA_REVALIDATE_MS } from '../common/ProtectedImage';
import { useLabels } from '../../i18n/useLabels';

const route = '/product-ai/google-media';

// Mounted only for the opt-in trial with three already uploaded views. The
// parent replaces this component whenever their order or selection changes.
export default function GoogleMediaPilot({ images }) {
  const l = useLabels();
  const token = useSessionToken();
  const [session] = useState(getSessionToken);
  const [available, setAvailable] = useState(false);
  const [kind, setKind] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(0);
  const [preview, setPreview] = useState(null);
  const controller = useRef(null);
  const locked = useRef(false);

  useEffect(() => {
    setAvailable(false);
    setPreview(null);
    setKind('');
    setPending(false);
    setFailure(0);
    if (!session || token !== session) return;
    const task = new AbortController();
    controller.current = task;
    apiRequest(route, { token, signal: task.signal, cache: 'no-store' }).then(data => {
      if (!task.signal.aborted && data.available === true) setAvailable(true);
    }).catch(() => {}); // Local tools remain usable if the pilot is unavailable.
    return () => {
      task.abort();
      locked.current = false;
    };
  }, [session, token]);

  // Refresh permission without fetching a whole clip again. A suspended tab,
  // expired session or slow/failed authorization must not keep showing old bytes.
  useEffect(() => {
    if (!preview) return;
    const task = new AbortController();
    let expiry;
    let timer;
    function discard() {
      if (task.signal.aborted) return;
      task.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
      setPreview(null);
    }
    function schedule(started) {
      const elapsed = Date.now() - started;
      if (elapsed >= MEDIA_REVALIDATE_MS || document.hidden) return discard();
      clearTimeout(expiry);
      expiry = setTimeout(discard, MEDIA_REVALIDATE_MS - elapsed);
      timer = setTimeout(refresh, Math.max(0, MEDIA_REFRESH_MS - elapsed));
    }
    async function refresh() {
      if (getSessionToken() !== token || document.hidden) return discard();
      const started = Date.now();
      try {
        const response = await fetch(preview.endpoint, {
          method: 'HEAD', headers: { Authorization: 'Bearer ' + token }, signal: task.signal,
          cache: 'no-store', credentials: 'omit', redirect: 'error'
        });
        if (task.signal.aborted) return;
        if (response.status === 401) clearSession(token);
        if (!response.ok || getSessionToken() !== token) return discard();
        schedule(started);
      } catch { discard(); }
    }
    schedule(preview.started);
    document.addEventListener('visibilitychange', discard);
    return () => {
      task.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
      document.removeEventListener('visibilitychange', discard);
      URL.revokeObjectURL(preview.url);
    };
  }, [preview, token]);

  if (!available || !session || token !== session) return null;
  const image = l('صورة بخلفية بسيطة','Photo sur fond uni','Studio photo');
  const video = l('فيديو 5 ثوانٍ','Vidéo de 5 secondes','5-second video');

  async function confirm() {
    const { signal } = controller.current;
    const current = () => !signal.aborted && getSessionToken() === token;
    if (!current() || locked.current || !kind) return;
    locked.current = true;
    setPending(true);
    setPreview(null);
    setFailure(0);
    try {
      const { job } = await apiRequest(route, {
        method: 'POST', token, signal,
        body: { kind, images, googleConsent: true, hasImageRights: true }
      });
      if (!current()) return;
      if (job?.type !== 'google_product_preview' || !/^[a-f0-9]{24}$/.test(job.id)) throw Error();
      const result = await waitForJob(job, { token, signal, timeoutMs: 210000, intervalMs: 2500 });
      if (!current()) return;
      if (result?.kind !== kind || result.requiresSupplierReview !== true) throw Error();
      const endpoint = API + route + '/' + job.id;
      const started = Date.now();
      const response = await fetch(endpoint, {
        headers: { Authorization: 'Bearer ' + token }, signal, cache: 'no-store', credentials: 'omit', redirect: 'error'
      });
      if (!current()) return;
      if (response.status === 401) clearSession(token);
      if (!response.ok) throw Object.assign(Error(), { status: response.status });
      const file = await response.blob();
      if (!current()) return;
      if (!file.size || file.size > 8 * 1024 * 1024 || file.type !== (kind === 'image' ? 'image/png' : 'video/mp4')) throw Error();
      if (document.hidden || Date.now() - started >= MEDIA_REVALIDATE_MS) throw Error();
      setPreview({ kind, endpoint, started, url: URL.createObjectURL(file) });
    } catch (error) {
      if (current()) setFailure(error.status || -1);
    } finally {
      if (current()) {
        locked.current = false;
        setPending(false);
        setKind('');
      }
    }
  }

  return <details className="pg-optional" data-google-media="">
    <summary>{l('تجربة التوليد مع Google','Essai de génération avec Google','Google generation trial')}</summary>
    <p>{l('غادي نستعملو غير الصور الثلاث الأولى. تجربة واحدة لكل نوع، والنتيجة للمعاينة والتحميل فقط.',
      'Seules les trois premières photos seront utilisées. Un essai par format, pour aperçu et téléchargement uniquement.',
      'Only the first three photos are used. One attempt per format, for preview and download only.')}</p>
    {pending ? <p role="status">{l('كنوجدو المعاينة. إغلاق الصفحة ما كيلغيش الطلب.','Préparation en cours. Fermer la page n’annule pas la demande.','Preparing the preview. Closing this page will not cancel the request.')}</p>
      : kind ? <>
        <strong>{kind === 'image' ? image : video}</strong>
        <p>{l('بالتأكيد كتصرّح أن عندك الحق ترسل هاد الصور إلى Google. العملية ممكن تتخصم من رصيد المنصة.',
          'En confirmant, vous déclarez avoir le droit de transmettre ces photos à Google. Des frais peuvent être facturés à la plateforme.',
          'By confirming, you declare that you may send these photos to Google. The platform may be charged.')}</p>
        <div className="pg-studio-actions">
          <button type="button" className="pg-use" onClick={confirm}>{l('تأكيد الإرسال إلى Google','Confirmer l’envoi à Google','Confirm sending to Google')}</button>
          <button type="button" onClick={() => setKind('')}>{l('رجوع','Retour','Back')}</button>
        </div>
      </> : <div className="pg-studio-actions">
        <button type="button" onClick={() => { setFailure(0); setKind('image'); }}>{image}</button>
        <button type="button" onClick={() => { setFailure(0); setKind('video'); }}>{video}</button>
      </div>}
    {failure !== 0 && <p role="alert" className="pg-warning">{failure === 409
      ? l('سبق استعملتي هاد المحاولة مع صور أخرى.','Cet essai a déjà servi pour d’autres photos.','This attempt was already used with other photos.')
      : l('المعاينة غير متاحة أو انتهت مدتها. الصور الأصلية باقية.','Aperçu indisponible ou expiré. Les originaux sont conservés.','Preview unavailable or expired. Your originals are unchanged.')}</p>}
    {preview && !kind && <>
      {preview.kind === 'video' ? <video className="pg-result" controls muted playsInline src={preview.url}/>
        : <img className="pg-result" src={preview.url} alt={l('الصورة المقترحة','Photo proposée','Suggested photo')}/>}
      <p>{l('قارن الألوان والكتابة والتفاصيل بالأصل قبل الاستعمال.','Vérifiez les couleurs, textes et détails avec l’original.','Check colours, labels and details against the original before use.')}</p>
      <a href={preview.url} download={'product-preview.' + (preview.kind === 'image' ? 'png' : 'mp4')}>
        {l('تحميل المعاينة','Télécharger l’aperçu','Download preview')}
      </a>
    </>}
  </details>;
}
