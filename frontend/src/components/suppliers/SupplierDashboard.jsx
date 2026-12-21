import {ExternalLinkPanel} from '../auth/ExternalAuthPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../api/config';
import ProtectedImage from '../common/ProtectedImage';
import CommercialAgreement, { agreedProduct } from '../common/CommercialAgreement';
import AtlasDialog from '../common/AtlasDialog';
import { NegotiationMessages, OfferHistory } from '../common/NegotiationUI';
import { useLabels, formatMoney, statusLabel, notificationLabel } from '../../i18n/useLabels';
import { useTranslation } from '../../i18n/LanguageContext';
import { Notice } from '../common/WorkspaceUI';
import RfqMessageComposer from '../common/RfqMessageComposer';
import OrganizationPanel from './OrganizationPanel';
import StoresPanel from './StoresPanel';
import ProductEditor from './ProductEditor';
import WholesaleWorkspace from '../wholesale/WholesaleWorkspace';
import SupplierVerificationPanel from './SupplierVerificationPanel';
import TradeCompletionPanel from '../common/TradeCompletionPanel';
import DirectConversationPanel,{DirectNoticeDialog,isDirectNotice} from '../common/DirectConversation';
import SupplierReviewReply from './SupplierReviewReply';
import { reviewBasisLabel, validReviewRows, validReviewStars } from '../reviews/reviewPresentation';
import JobsPanel from './JobsPanel';
import { SupplierHeader, SupplierSidebar, SupplierSectionNav, supplierSectionTitle } from './SupplierWorkspace';
import OfficeFrame, { officeTabs, OfficeSubnav } from './office/OfficeFrame';
import useOfficeBook from './office/useOfficeBook';
import { matchRequests, matchText, stillOpen } from './office/opportunities';
import { quoteStock } from './office/quoteCheck';
import MerchantPanels from './office/MerchantPanels';
import '../../styles/seller-tools.css';
import SellerSignals from './SellerSignals';
import BulkPrices from './BulkPrices';
import { readCatalogue } from './sellerData';
import SupplierOfficeOverview from './SupplierOfficeOverview';
import SupplierOfferForm from './SupplierOfferForm';
import SourcingOfferForm from './SourcingOfferForm';
import SourcingQuoteTerms from '../common/SourcingQuoteTerms';
import useSupplierRejection from './useSupplierRejection';
import { getSessionToken, useSessionToken } from '../../api/session';
export default function SupplierDashboard(props){
 const token=useSessionToken();
 return <SupplierContent key={token+':'+(props.supplier?._id||props.supplier?.id||'')} {...props}/>;
}
function SupplierContent({
  supplier,
  onLogout,
  onBack,
  onGoAdmin
}) {
  const l = useLabels(),
    {
      lang
    } = useTranslation();
  const [profile, setProfile] = useState(supplier),
    [tab, setTab] = useState('overview'),
    [revision, setRevision] = useState(0);
  const [loadedMetrics, setLoadedMetrics] = useState({}), [storeTotal, setStoreTotal] = useState(null);
  const [products, setProducts] = useState([]),
    [stores, setStores] = useState([]),
    [rfqs, setRfqs] = useState([]),
    [sourcing, setSourcing] = useState(null),
    [reviews, setReviews] = useState([]);
  const [notifications, setNotifications] = useState([]),
    [analytics, setAnalytics] = useState(null);
  const [unreadTotal, setUnreadTotal] = useState(null);
  const [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [total, setTotal] = useState(0),
    [editing, setEditing] = useState(null);
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const [recoveredDraft, setRecoveredDraft] = useState(null);
  const [pendingTab, setPendingTab] = useState(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const leaveWarning = useRef(null);
  useEffect(() => {
    if (!editorDirty) setPendingTab(null);
    else if (pendingTab) leaveWarning.current?.focus();
  }, [editorDirty, pendingTab]);
  const [offerCloseBlocked, setOfferCloseBlocked] = useState(false);
  const [drafts, setDrafts] = useState([]), [draftLoading, setDraftLoading] = useState(false), [draftReady, setDraftReady] = useState(false), [failedJobs, setFailedJobs] = useState(null);
  const [selected, setSelected] = useState(null),
    [thread, setThread] = useState(null);
  const [quoteRecord, setQuoteTarget] = useState(null);
  const [sourcingSession, setSourcingSession] = useState('');
  const liveSession = useSessionToken();
  const quoteTarget = sourcingSession === liveSession ? quoteRecord : null;
  const [sourcingCloseBlocked, setSourcingCloseBlocked] = useState(false);
  const sourcingContext = useRef({ active: true, generation: 0, controller: null });
  useEffect(() => { const context = sourcingContext.current; context.active = true; return () => { context.active = false; context.generation++; context.controller?.abort(); } }, []);
  const can = useCallback(permission => ['supplier', 'admin'].includes(profile.role) || profile.permissions?.includes(permission), [profile.role, profile.permissions]);
  const [directNotice,setDirectNotice]=useState(null);
  const [openingTarget,setOpeningTarget]=useState(false),[noticeReadError,setNoticeReadError]=useState('');
  const targetScope=useRef({active:true,generation:0,controller:null});
  const owner=String(profile.ownerId||profile._id||profile.id||'');
  const merchant = profile.role === 'supplier' && profile.merchantOffice === true;
  const [dark, setDark] = useState(false);
  const [search, setSearch] = useState('');
  const pricing = merchant && ['pending','responded'].includes(selected?.status);
  const office = useOfficeBook(merchant ? owner + ':' + (profile.organizationId || '') : '', revision, tab, pricing ? selected._id : merchant && quoteTarget ? quoteTarget._id : '');
  const priceCheck = pricing ? quoteStock(selected,office.quoteBook?.products.find(p => p._id === selected.productId?._id)) : undefined;
  const officeLocked = office.busy || office.error === 'UNCERTAIN';
  const targetAllowed=Boolean(can('manage_rfq'));
  const targetAccess=useRef(null);targetAccess.current={owner,allowed:targetAllowed};
  function cancelTarget(){
    const t=targetScope.current;t.generation++;t.controller?.abort();t.controller=null;setOpeningTarget(false);
  }
  useEffect(()=>{
    const t=targetScope.current;t.active=true;
    return ()=>{t.active=false;t.generation++;t.controller?.abort();t.controller=null;};
  },[]);
  useEffect(()=>{
    const t=targetScope.current;
    t.generation++;t.controller?.abort();t.controller=null;setOpeningTarget(false);
    conversation.current.id=null;conversation.current.read?.abort();conversation.current.write?.abort();conversationRevision.current++;
    sourcingContext.current.generation++;sourcingContext.current.controller?.abort();
    setSelected(null);setThread(null);setQuoteTarget(null);setThreadError('');setThreadLoading(false);setSendBusy(false);setOfferCloseBlocked(false);setSourcingCloseBlocked(false);
  },[owner,targetAllowed]);
  const conversationRevision = useRef(0);
  const conversation = useRef({id:null,read:null,write:null,uncertain:false});
  const [threadLoading,setThreadLoading] = useState(false), [threadError,setThreadError] = useState('');
  const [sendBusy,setSendBusy] = useState(false);
  const labels = useRef(l); labels.current=l;
  useEffect(()=>{
    const c=conversation.current;
    return ()=>{c.id=null;c.read?.abort();c.write?.abort();conversationRevision.current++;};
  },[liveSession]);
  const rejection = useSupplierRejection({ rfqId: selected?._id, progress: thread?.rejection, status: selected?.status,
    onUpdated: result => {
      conversationRevision.current += 1;
      setSelected(current => current?._id === result.rfq?._id ? { ...current, status: result.rfq.status, revision: result.rfq.revision } : current);
      setThread(current => current ? { ...current, rejection: result.rejection } : current);
      refresh();
    } });
  const refreshConversation = useCallback(async (id,explicit=false) => {
    const c=conversation.current;
    if (c.id!==id || c.write || (c.uncertain && !explicit)) return;
    const revision = ++conversationRevision.current, token = getSessionToken();
    c.read?.abort(); const controller=new AbortController(); c.read=controller;
    const valid=()=>c.id===id && revision===conversationRevision.current && !controller.signal.aborted && token===getSessionToken();
    setThreadLoading(true);
    try {
      const result=await apiRequest('/rfq/' + id + '/thread', {token,signal:controller.signal,cache:'no-store'});
      if(!valid())return;
      if(!result || (result.rfq && result.rfq._id!==id) || (result.thread?.rfqId && String(result.thread.rfqId)!==id))
        throw new Error(labels.current('بيانات المحادثة غير مطابقة للطلب.','Conversation non conforme à la demande.','Conversation does not match this request.'));
      if(!result.thread) throw new Error(labels.current('المحادثة غير متاحة حالياً.','Conversation indisponible.','Conversation unavailable.'));
      setThread(result);setThreadError('');c.uncertain=false;
      if(result.rfq) setSelected(current=>current?._id===id?{
        ...current,status:result.rfq.status,decision:result.rfq.decision,currentOfferId:result.rfq.currentOfferId,
        offer:result.rfq.offer,revision:result.rfq.revision
      }:current);
    }catch(error){if(valid())setThreadError(error.message);}
    finally{if(c.read===controller)c.read=null;if(valid())setThreadLoading(false);}
  }, []);
  useEffect(() => {
    const id = selected?._id;
    if (!id) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshConversation(id).catch(e => setError(e.message));
    }, 10000);
    return () => clearInterval(timer);
  }, [selected?._id, refreshConversation]);
  const refresh = () => setRevision(n => n + 1);
  useEffect(() => {
    let active = true;
    apiRequest('/suppliers/me/profile').then(d => {
      if (active) {
        setProfile(d);
      }
    }).catch(e => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    let active = true;
    setError('');
    const tasks = [];
    const token = getSessionToken();
    setLoadedMetrics({});
    setSourcing(null);
    const fetchInto = (path, setter, metric) => tasks.push(apiRequest(path,{token}).then(data => {
      if (active && token === getSessionToken()) {
        setter(data);
        if (metric) setLoadedMetrics(previous => ({...previous,[metric]:true}));
      }
    }));
    if (can('manage_store') || can('manage_products')) fetchInto('/stores/mine?limit=100', d => {setStores(d.data || []);setStoreTotal(Number.isSafeInteger(d.pagination?.total) && d.pagination.total>=0 ? d.pagination.total : null);}, 'stores');
    if (can('manage_products') && tab !== 'drafts') fetchInto('/products/mine?page=' + (tab === 'sourcing' ? 1 : page) + '&limit=12', d => {
      if (!Array.isArray(d.data) || !Number.isSafeInteger(d.pagination?.pages) || d.pagination.pages<0) throw new Error('Invalid private product list');
      setProducts(d.data);
      setPages(d.pagination?.pages || 1);
      setTotal(Number.isSafeInteger(d.pagination?.total) && d.pagination.total>=0 ? d.pagination.total : null);
    }, 'products');
    if (tab === 'overview' && can('manage_products')) fetchInto('/jobs/mine?status=failed&limit=1', d => setFailedJobs(d.pagination?.total ?? null),'jobs');
    if (can('manage_rfq')) {
      fetchInto('/rfq/supplier', d => {if(!Array.isArray(d.data)) throw new Error('Invalid RFQ list');setRfqs(d.data);},'rfq');
      const sourcePage = tab === 'sourcing' ? page : 1;
      const sourceQuery = tab === 'overview' ? '&limit=100' : sourcePage > 1 ? '&page=' + sourcePage : '';
      fetchInto('/sourcing?status=open' + sourceQuery, d => {
        if (!Array.isArray(d?.data)) throw new Error(labels.current('تعذر تحميل فرص التوريد.', 'Demandes indisponibles.', 'Unable to load sourcing requests.'));
        const { total, pages } = d.pagination || {};
        setSourcing({
          rows: d.data,
          total: Number.isSafeInteger(total) && total >= d.data.length ? total : null,
          pages: Number.isSafeInteger(pages) && pages > 0 ? pages : 1
        });
      });
    }
    fetchInto('/notifications?limit=50', d => {setNotifications(d.data || []);setUnreadTotal(Number.isSafeInteger(d.unreadCount) && d.unreadCount>=0 ? d.unreadCount : null);},'notifications');
    if (['overview', 'reviews'].includes(tab) && profile.role === 'supplier') {
      setReviews([]);
      fetchInto('/suppliers/me/reviews', d => {if(!validReviewRows(d.data,owner))throw Error('Invalid review list');setReviews(d.data);},'reviews');
    }
    if (tab === 'overview' && can('manage_products')) fetchInto('/suppliers/me/analytics', setAnalytics);
    Promise.allSettled(tasks).then(results => {
      if (active) {
        const fail = results.find(r => r.status === 'rejected');
        if (fail) setError(fail.reason.message);
      }
    });
    return () => {
      active = false;
    };
  }, [can, page, tab, revision, profile.role, owner, merchant]);
  useEffect(() => {
    if (tab !== 'notifications') return;
    let active = true, controller;
    const token = getSessionToken();
    const timer = setInterval(() => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      const current = () => active && !signal.aborted && token === getSessionToken();
      apiRequest('/notifications?limit=50',{token,signal,cache:'no-store'}).then(d => {
        if (current()) {
          setNotifications(d.data || []);
          setUnreadTotal(Number.isSafeInteger(d.unreadCount) && d.unreadCount>=0 ? d.unreadCount : null);
          setLoadedMetrics(previous=>({...previous,notifications:true}));
        }
      }).catch(e => {if(current()){setUnreadTotal(null);setError(e.message);}});
    }, 30000);
    return () => {active=false;controller?.abort();clearInterval(timer);};
  }, [tab]);
  useEffect(() => {
    if (tab !== 'drafts' || !can('manage_products')) return;
    const controller = new AbortController(); let active = true;
    const token = getSessionToken();
    const current = () => active && !controller.signal.aborted && token === getSessionToken();
    setDraftLoading(true); setDraftReady(false); setDrafts([]);
    async function load() {
      const collected = []; let number = 1, count = null;
      do {
        const result = await apiRequest('/products/mine?page=' + number + '&limit=100', { token, signal: controller.signal, cache:'no-store' });
        if (!current()) return;
        const pages = result.pagination?.pages;
        if (!Array.isArray(result.data) || !Number.isSafeInteger(pages) || pages<0 || (count!==null && count!==pages))
          throw new Error('Unconfirmed private draft pagination');
        collected.push(...result.data.filter(p => p.isDraft));
        count = pages; number++;
      } while (number <= count);
      if (current()) {
        setDrafts([...new Map(collected.map(p => [p._id, p])).values()]);
        setDraftReady(true);
      }
    }
    load().catch(e => { if (current() && e.name !== 'AbortError') setError(e.message); }).finally(() => { if (current()) setDraftLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [tab, revision, can, liveSession]);
  async function action(fn, success) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
      if (success) setMessage(success);
      refresh();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function openThread(rfq) {
    const c=conversation.current;
    if(c.write||!can('manage_rfq'))return;
    cancelTarget();setNoticeReadError('');c.read?.abort();c.id=rfq._id;c.uncertain=false;
    setSelected(rfq);setThread(null);setThreadError('');
    await refreshConversation(rfq._id);
  }
  async function openSourcing(id, expected) {
    if(!can('manage_rfq')||typeof id!=='string'||!id)return;
    cancelTarget();setNoticeReadError('');
    const context = sourcingContext.current, revision = ++context.generation, token = getSessionToken();
    context.controller?.abort(); context.controller = new AbortController();
    const valid = () => context.active && revision === context.generation && token === getSessionToken();
    try { const data = await apiRequest('/sourcing/'+id, { token, signal: context.controller.signal, cache: 'no-store' });
      if (!valid()) return;
      if (data?._id !== id) throw new Error(l('بيانات الطلب غير مطابقة.','Demande non conforme.','Request mismatch.'));
      if (expected && !stillOpen(expected,data)) {
        setError(l('تبدّل الطلب أو ما بقاش متاح. حدّث الطلبات قبل تقديم العرض.',
          'Demande modifiée ou indisponible. Actualisez les demandes avant de proposer un prix.',
          'Request changed or unavailable. Refresh the requests before quoting.'));
        return;
      }
      setSourcingSession(token); setQuoteTarget(data); setTab('sourcing'); setError(''); setMessage('');
    } catch(e) { if (valid() && e.name !== 'AbortError') setError(e.message); }
  }
  const supportedNotice=n=>n?.resourceType==='rfq'?['rfq_created','offer_decision','message_received'].includes(n.type):n?.resourceType==='sourcing'&&n.type==='sourcing_decision';
  async function openNotice(n){
    if(isDirectNotice(n)){if(profile.role==='supplier'&&!busy&&!openingTarget&&!selected&&!quoteTarget&&!directNotice)setDirectNotice(n);return;}
    const t=targetScope.current, token=getSessionToken(), scope=targetAccess.current;
    if(t.controller||busy||selected||quoteTarget||!scope.allowed||!token)return;
    const unavailable=()=>labels.current('تعذر تأكيد الطلب المرتبط بهذا الإشعار. حدّث القائمة أو تحقق من الصلاحيات.','Impossible de confirmer la demande liée à cette notification. Actualisez ou vérifiez les droits.','The notification target could not be confirmed. Refresh or check access.');
    if(!supportedNotice(n)||typeof n.resourceId!=='string'||!n.resourceId||typeof n._id!=='string'||!n._id){setError(unavailable());return;}
    const generation=++t.generation,controller=new AbortController();t.controller=controller;setOpeningTarget(true);setError('');setMessage('');setNoticeReadError('');
    const valid=()=>t.active&&t.generation===generation&&t.controller===controller&&!controller.signal.aborted&&token===getSessionToken()&&targetAccess.current?.allowed&&targetAccess.current.owner===scope.owner;
    const options={token,signal:controller.signal,cache:'no-store'},id=n.resourceId;
    const ownerId=value=>String(value?._id||value||'');
    const states=['pending','responded','offering','deciding','accepted','rejected'];
    try{
      if(n.resourceType==='rfq'){
        const record=await apiRequest('/rfq/'+encodeURIComponent(id),options);
        if(!valid())return;
        if(record?._id!==id||ownerId(record.supplierId)!==scope.owner||typeof record.buyerId!=='string'||!record.buyerId||!states.includes(record.status))throw Error(unavailable());
        const result=await apiRequest('/rfq/'+encodeURIComponent(id)+'/thread',options);
        if(!valid())return;
        if(result?.rfq?._id!==id||ownerId(result.rfq.supplierId)!==scope.owner||!states.includes(result.rfq.status)||
          result.rfq.buyerId!==record.buyerId||result.thread?.rfqId!==id||ownerId(result.thread.supplierId)!==scope.owner||result.thread.buyerId!==record.buyerId||
          !Array.isArray(result.thread.messages)||!Array.isArray(result.offers))throw Error(unavailable());
        const c=conversation.current;c.read?.abort();c.id=id;c.uncertain=false;conversationRevision.current++;
        setSelected({...record,status:result.rfq.status,decision:result.rfq.decision,currentOfferId:result.rfq.currentOfferId,offer:result.rfq.offer,revision:result.rfq.revision});
        setThread(result);setThreadError('');setThreadLoading(false);setTab('rfq');
      }else{
        const data=await apiRequest('/sourcing/'+encodeURIComponent(id),options);
        if(!valid())return;
        if(data?._id!==id||typeof data.productName!=='string'||!['open','quoted','fulfilled','closed'].includes(data.status)||!Array.isArray(data.quotes)||
          data.quotes.some(q=>ownerId(q.supplierId)!==scope.owner)||!data.quotes.length)throw Error(unavailable());
        setSourcingSession(token);setQuoteTarget(data);setPage(1);setTab('sourcing');
      }
      if(!n.readAt){
        try{
          const ack=await apiRequest('/notifications/'+encodeURIComponent(n._id)+'/read',{...options,method:'PUT'});
          if(!valid())return;
          if(ack?.notification?._id!==n._id||!ack.notification.readAt||!Number.isFinite(Date.parse(ack.notification.readAt)))throw Error(unavailable());
          setNotifications(rows=>rows.map(row=>row._id===n._id?{...row,readAt:ack.notification.readAt}:row));refresh();
        }catch(e){if(valid()){setNoticeReadError(labels.current('تم فتح الطلب، لكن لم يتأكد تعليم الإشعار كمقروء.','Demande ouverte, mais lecture de la notification non confirmée.','Request opened, but notification read state is unconfirmed.'));setUnreadTotal(null);}}
      }
    }catch(e){if(valid()&&e.name!=='AbortError')setError(e.message||unavailable());}
    finally{if(t.controller===controller){t.controller=null;if(t.active&&token===getSessionToken())setOpeningTarget(false);}}
  }
  const unread = loadedMetrics.notifications && unreadTotal!=null ? unreadTotal : '—';
  const metric = (key,value) => loadedMetrics[key] && value!=null ? value : '—';
  const wholesaleTab = ['wholesale', l('فرص الجملة', 'Opportunités de gros'), can('manage_products')];
  const tabs = [['overview', l('مكتبي', 'Mon bureau','My office'), true], ['organization', l('الشركة والفريق', 'Entreprise et équipe'), true], ['stores', l('متاجري', 'Mes boutiques'), can('manage_store')], ['products', l('منتجاتي', 'Mes produits'), can('manage_products')], ['drafts', l('المسودات', 'Brouillons'), can('manage_products')], ['add', l('إضافة منتج', 'Ajouter un produit'), can('manage_products')], ['jobs', l('مهام الصور', 'Tâches des images'), can('manage_products')], ['rfq', l('طلبات الأسعار', 'Demandes de devis'), can('manage_rfq')], ['direct', l('المحادثات المباشرة','Conversations directes','Direct conversations'), profile.role === 'supplier'], ['sourcing', merchant ? l('فرص التوريد', 'Demandes d’achat', 'Buying requests') : l('فرص التوريد', 'Opportunités de sourcing'), can('manage_rfq')], ['verification', l('توثيق المورد', 'Vérification'), profile.role === 'supplier'], ['trades', l('تأكيد التعاملات','Confirmation des transactions','Confirm transactions'), profile.role === 'supplier'], ['reviews', l('التقييمات', 'Avis'), profile.role === 'supplier'], ['notifications', l('الإشعارات', 'Notifications') + ' (' + unread + ')', true]];
  tabs.splice(tabs.findIndex(([key]) => key === 'drafts'), 0, wholesaleTab);
  const [cataloguePage,setCataloguePage]=useState(null);
  const insightsAllowed=targetAllowed && can('manage_products');
  useEffect(()=>{
    if(merchant || !insightsAllowed || !['overview','sourcing'].includes(tab))return;
    const ctrl=new AbortController();
    setCataloguePage(null);
    readCatalogue(ctrl.signal).then(list=>{
      if(!ctrl.signal.aborted)setCataloguePage({owner,revision,list});
    }).catch(()=>{if(!ctrl.signal.aborted)setCataloguePage({owner,revision,list:false});});
    return ()=>ctrl.abort();
  },[merchant,owner,insightsAllowed,revision,tab]);
  const catalogue = merchant ? office.book?.products :
    cataloguePage?.owner===owner && cataloguePage.revision===revision ? cataloguePage.list : null;
  const matches = useMemo(() => insightsAllowed && catalogue && sourcing && ['overview','sourcing'].includes(tab)
    ? matchRequests(sourcing.rows,catalogue) : new Map(), [insightsAllowed,catalogue,sourcing,tab]);
  const quoteProducts = office.quoteBook?.products;
  const quoteMatch = useMemo(() => merchant && targetAllowed && quoteTarget && quoteProducts
    ? matchRequests([quoteTarget],quoteProducts).get(quoteTarget._id) : null, [merchant,targetAllowed,quoteTarget,quoteProducts]);
  function showOpportunity(request) {
    if (officeLocked || !insightsAllowed || !matches.has(request._id)) return;
    moveTab('sourcing');
    openSourcing(request._id,request);
  }
  const signals = insightsAllowed && tab==='overview' && <SellerSignals catalogue={catalogue} owner={owner}
    requests={loadedMetrics.rfq ? rfqs : error ? false : null} matches={matches} compact={merchant}
    onOpportunity={showOpportunity} onTab={chooseTab} refresh={refresh}/>;
  const extra = merchant ? officeTabs(l) : [];
  tabs.push(...extra);
  const registerPanel = merchant && (tab === 'overview' || extra.some(([id]) => id === tab));
  const Header = merchant ? OfficeFrame : SupplierHeader;
  const headerProps = merchant ? {profile, tab, dark, setDark, book:office.book, stores:loadedMetrics.stores ? stores : [],
    onSearch:setSearch, locked:officeLocked} : {};
  function moveTab(key) {
    if (merchant) {
      office.clear();
      if (key !== 'stock') setSearch('');
      document.documentElement.scrollTop = 0;
    }
    cancelTarget();setNoticeReadError('');sourcingContext.current.generation++;sourcingContext.current.controller?.abort();
    setPendingTab(null);
    if (key === 'market') { onBack?.(); return; }
    setTab(key); setPage(1); setError(''); setMessage('');
    if (key === 'add') { setEditing(null); setRecoveredDraft(null); }
  }
  function chooseTab(key) {
    if (officeLocked || key === tab || (key!=='market'&&!tabs.some(([id,,allowed])=>id===key&&allowed))) return;
    if (tab === 'add' && editorDirty) { setPendingTab(key); return; }
    moveTab(key);
  }
  const listReady = tab === 'drafts' ? draftReady && !draftLoading : Boolean(loadedMetrics.products);
  const listProducts = !listReady ? [] : tab === 'drafts' ? drafts.slice((page - 1) * 12, page * 12) : products;
  const listPages = tab === 'drafts' ? Math.ceil(drafts.length / 12) : pages;
  useEffect(()=>{if (['products','drafts'].includes(tab) && listReady && page>Math.max(1,listPages)) setPage(Math.max(1,listPages));},[tab,listReady,page,listPages]);
  return <div className={merchant ? 'atlas-supplier merchant-office' : 'atlas-supplier'} data-office-mode={merchant ? 'merchant' : 'unified'}
    data-theme={merchant && dark ? 'dark' : undefined} data-office-tab={tab}><Header {...headerProps} title={supplierSectionTitle(tab,tabs,l)} tabs={tabs} onTab={chooseTab} unread={unread} requestCount={metric("rfq",rfqs.filter(r=>r.status==="pending").length)} messageCount={metric("notifications",notifications.filter(n=>!n.readAt&&((profile.role==='supplier'&&isDirectNotice(n))||(can('manage_rfq')&&n.type==='message_received'&&n.resourceType==='rfq'&&typeof n.resourceId==='string'&&n.resourceId))).length)} onNotifications={()=>chooseTab('notifications')} onBack={()=>chooseTab('market')} onLogout={onLogout}>
      {tab!=='add'&&<button type="button" className="supplier-refresh" disabled={busy || officeLocked} onClick={refresh} aria-label={l('\u062a\u062d\u062f\u064a\u062b \u0645\u0633\u0627\u062d\u0629 \u0627\u0644\u0639\u0645\u0644',"Actualiser l'espace",'Refresh workspace')}>{l('\u062a\u062d\u062f\u064a\u062b','Actualiser','Refresh')}</button>}
      {can('manage_products')&&tab!=='add'&&tab!=='overview'&&<button className="primary" onClick={()=>chooseTab('add')}>{l('إضافة منتج','Ajouter un produit','Add product')}</button>}
      {profile.role==='admin'&&<button onClick={onGoAdmin}>{l('الإشراف','Administration','Administration')}</button>}
    </Header>
    <div className="supplier-shell">{!merchant && <SupplierSidebar profile={profile} tabs={tabs} tab={tab} onTab={chooseTab}/>}<main id="supplier-main" tabIndex="-1" className="supplier-content">
    {pendingTab && <section className="supplier-leave-warning" role="alert" ref={leaveWarning} tabIndex={-1}><strong>{l('احفظ مسودتك قبل المغادرة','Enregistrez votre brouillon avant de quitter')}</strong><p>{l('ستفقد المدخلات غير المحفوظة إذا غادرت المحرر. يمكنك البقاء وحفظ مسودة، أو المغادرة دون حفظ.', 'Les saisies non enregistrées seront perdues. Restez pour enregistrer un brouillon, ou quittez sans enregistrer.')}</p><div className="actions"><button onClick={()=>setPendingTab(null)}>{l('البقاء في المحرر','Rester dans l’éditeur')}</button><button onClick={()=>moveTab(pendingTab)}>{l('مغادرة دون حفظ','Quitter sans enregistrer')}</button></div></section>}
    <Notice error>{error}</Notice>{!selected&&!quoteTarget&&<Notice error>{noticeReadError}</Notice>}<Notice>{message}</Notice>
    {merchant ? <OfficeSubnav tabs={tabs} tab={tab} onTab={chooseTab}/> : <SupplierSectionNav tabs={tabs} tab={tab} onTab={chooseTab}/>}
    {registerPanel && <MerchantPanels key={tab} tab={tab} tabs={tabs} profile={profile} stores={loadedMetrics.stores ? stores : []}
      sourcingTotal={can('manage_rfq') ? sourcing?.total : undefined}
      opportunities={matches} onOpportunity={showOpportunity} signals={signals} refresh={refresh}
      requests={loadedMetrics.rfq ? rfqs : []} notices={loadedMetrics.notifications ? notifications : []} loaded={loadedMetrics}
      onTab={chooseTab} onRequest={openThread} onNotice={openNotice} office={office} search={search} onSearch={setSearch}/>}
    {tab === 'wholesale' && can('manage_products') && <WholesaleWorkspace />}
    {!merchant&&tab==='overview'&&<SupplierOfficeOverview signals={signals} profile={profile} can={can} metric={metric} total={total} storeTotal={storeTotal} rfqs={rfqs} analytics={analytics} failedJobs={failedJobs} onTab={chooseTab} onRequest={openThread}/>}
    {tab === 'organization' && profile.role === 'supplier' && <ExternalLinkPanel account={profile}/>}
    {tab === 'organization'  && <OrganizationPanel profile={profile} onChanged={refresh} />}
    {tab === 'stores' && can('manage_store') && <StoresPanel stores={stores} ready={Boolean(loadedMetrics.stores)} city={profile.city} onChanged={refresh} />}
    {tab === 'jobs' && can('manage_products') && <JobsPanel onReview={draft => { setEditing(null); setRecoveredDraft(draft); setTab('add'); }} />}
    {tab === 'add' && can('manage_products') && <ProductEditor onDirtyChange={setEditorDirty} officeChoice={merchant && !editing && !recoveredDraft} key={editing?._id || recoveredDraft?.jobId || 'new'} product={editing} actorId={profile._id||profile.id} initialDraft={recoveredDraft} stores={stores} city={profile.city} onCancel={() => chooseTab('products')} onSaved={(draft,details) => {
        setPendingTab(null);
        setMessage(details?.indexUnavailable?l('حُفظ المنتج؛ فهرسة الصورة غير مؤكدة. راجع مهام الصور.','Produit enregistré ; indexation non confirmée. Vérifiez les tâches des images.','Product saved; image indexing unconfirmed. Check image jobs.'):(draft ? l('حفظت المسودة الخاصة', 'Brouillon privé enregistré') : l('نشر المنتج بعد اعتمادك', 'Produit publié après confirmation')));
        setTab('products');
        refresh();
      }} />}
    {['products','drafts'].includes(tab) && can('manage_products') && <section className="panel supplier-catalogue"><h2>{tab==='drafts'?l('مسوداتك الخاصة','Vos brouillons privés'):l('منتجاتي المنشورة والمسودات', 'Mes produits publiés et brouillons')}</h2>{tab==='products' && <BulkPrices refresh={refresh}/>}{draftLoading && tab==='drafts' && <p role="status">{l('جارٍ جمع مسوداتك الخاصة…','Chargement de vos brouillons privés…')}</p>}<div className="supplier-catalogue-list">{listProducts.map(p => <article key={p._id} className="supplier-catalogue-row"><ProtectedImage value={p.imageUrl} alt={p.name} /><div className="supplier-catalogue-body"><h3>{p.name || l('مسودة بلا عنوان', 'Brouillon sans titre')}</h3><p><span className="badge">{p.isDraft ? l('مسودة خاصة', 'Brouillon privé') : l('منشور', 'Publié')}</span> {p.moderationStatus === 'hidden' && <span className="badge amber">{l('محجوب إشرافياً', 'Masqué par la modération')}</span>}</p><p>{p.pricingMode === 'on_request' ? l('السعر عند الطلب', 'Prix sur demande') : Number.isFinite(p.price)
                  ? formatMoney(p.price, p.currency, lang)
                  : l('لم تحدد الثمن بعد', 'Prix à renseigner', 'Price not set')}</p><p>MOQ: {p.moq} {p.unit} · <span>{p.availability==="in_stock"?l('متوفر','Disponible','Available'):p.availability==="out_of_stock"?l('غير متوفر','Indisponible','Unavailable'):l('التوفر غير محدد','Disponibilité non définie','Availability unspecified')}</span></p><div className="actions"><button onClick={() => {
                  setRecoveredDraft(null);
                  setEditing(p);
                  setTab('add');
                }}>{l('تعديل ومراجعة', 'Modifier et vérifier')}</button><button className="danger" disabled={busy} onClick={() => {
                  if (window.confirm(l('حذف هذا المنتج؟', 'Supprimer ce produit ?'))) action(() => apiRequest('/products/' + p._id, {
                    method: 'DELETE'
                  }));
                }}>{l('حذف', 'Supprimer')}</button></div></div></article>)}</div>{!listReady && !draftLoading && <p role="status">{l("قائمة المنتجات غير مؤكدة. حدّث مساحة العمل قبل التعديل.", "Liste des produits non confirmée. Actualisez avant de modifier.", "Product list unconfirmed. Refresh before editing.")}</p>}{listReady && !listProducts.length && <p className="empty">{tab==='drafts'?l('لا توجد مسودات محفوظة.','Aucun brouillon enregistré.'):l('لا توجد منتجات بعد. أنشئ متجرك ثم أضف المنتج.', 'Aucun produit. Créez une boutique puis ajoutez votre produit.')}</p>}<div className="pager"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{l('السابق', 'Précédent')}</button><span>{page}/{Math.max(1, listPages)}</span><button disabled={page >= listPages} onClick={() => setPage(p => p + 1)}>{l('التالي', 'Suivant')}</button></div></section>}
    {tab === 'rfq' && can('manage_rfq') && <section className="panel supplier-order-list"><h2>{l('طلبات الأسعار الواردة', 'Demandes de devis reçues','Incoming quote requests')}</h2>{rfqs.map(r => <article className="supplier-order-card" key={r._id}><h3>{agreedProduct(r)?.name}</h3><p>{r.buyerName} · {r.decision?.agreement?.quantity ?? r.quantity} {agreedProduct(r)?.unit}</p><span className="badge">{statusLabel(r.status, lang)}</span>{loadedMetrics.rfq&&['pending','responded','accepted'].includes(r.status)&&<ol className="supplier-order-progress" aria-label={l('تقدم الطلب','Progression de la demande','Request progress')}>{['pending','responded','accepted'].map((state,i)=>{const current=['pending','responded','accepted'].indexOf(r.status);return <li key={state} className={i<current?"done":i===current?"active":""} aria-current={i===current?"step":undefined}>{[l('طلب جديد','Nouvelle demande','New request'),l('أرسلت الثمن','Devis envoyé','Quote sent'),l('قبول العرض','Devis accepté','Quote accepted')][i]}</li>})}</ol>}{r.offer && <p>{formatMoney(r.decision?.agreement?.unitPrice ?? r.offer.unitPrice, r.decision?.agreement?.currency || r.currency || 'MAD', lang)} × {r.decision?.agreement?.quantity ?? r.quantity}</p>}<button disabled={!loadedMetrics.rfq} onClick={() => openThread(r)}>{l('تفاصيل ومحادثة', 'Détails et conversation')}</button></article>)}{!loadedMetrics.rfq && <p role="status">{l('قائمة الطلبات غير مؤكدة. حدّث مساحة العمل.','Demandes non confirmées. Actualisez.','Request list unconfirmed. Refresh.')}</p>}{loadedMetrics.rfq && !rfqs.length && <p className="empty">{l('لا توجد طلبات', 'Aucune demande')}</p>}</section>}
    {tab === 'sourcing' && can('manage_rfq') && <section className="panel"><h2>{l('طلبات توريد مفتوحة', 'Demandes de sourcing ouvertes')}</h2>
      {merchant && <div className="mo mo-flex mo-opportunities">
        <p role="status">{sourcing
          ? sourcing.rows.length
            ? l('اختار طلب شراء وقدّم الثمن ديالك.', 'Choisissez une demande pour proposer un prix.', 'Choose a buying request to send a quote.')
            : l('ما كاين حتى طلب شراء مفتوح هنا دابا.', 'Aucune demande ouverte ici pour le moment.', 'No open buying requests here right now.')
          : error ? l('تعذر تحميل الطلبات.', 'Demandes indisponibles.', 'Requests unavailable.')
            : l('جارٍ تحميل الطلبات…', 'Chargement des demandes…', 'Loading requests…')}</p>
        <button type="button" disabled={!sourcing && !error} onClick={refresh}>{l('تحديث الطلبات','Actualiser les demandes','Refresh requests')}</button>
      </div>}
      {matches.size>0 && <p className="seller-fit">{l('الأقرب لمنتجاتك أولاً فهاد الصفحة','Correspondances en premier sur cette page','Best matches first on this page')} · {matches.size}</p>}
      {sourcing && [...Array.from(matches.values(),m=>m.request),...sourcing.rows.filter(r=>!matches.has(r._id))].map(s => <article className="panel" key={s._id}>
        <h3>{s.productName}</h3><p>{s.quantity} {s.unit} · {s.buyerCity}</p><p>{s.notes}</p>
        {matches.has(s._id) && <p><strong>{l('من متجرك','Dans votre boutique','In your store')}</strong> · {matchText(l,matches.get(s._id))}</p>}
        <p>{l('عدد العروض', 'Nombre d’offres')}: {s.quotesCount}</p>
        <button onClick={() => openSourcing(s._id,matches.get(s._id)?.request)}>
          {s.offerRecovery ? l('استكمال العرض المحفوظ', 'Reprendre l’offre enregistrée') : l('تقديم عرض محفوظ', 'Soumettre une offre')}</button>
      </article>)}
      {sourcing && (page > 1 || sourcing.pages > 1) && <div className="pager">
        <button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>{l('السابق','Précédent','Previous')}</button>
        <span>{page}/{Math.max(page, sourcing.pages)}</span>
        <button type="button" disabled={page >= sourcing.pages} onClick={() => setPage(p => p + 1)}>{l('التالي','Suivant','Next')}</button>
      </div>}
    </section>}
    {tab === 'verification' && profile.role === 'supplier' && <SupplierVerificationPanel owner={profile._id || profile.id} onConfirmed={saved=>{setProfile(merchant ? {...saved, merchantOffice:true} : saved);refresh();}}/>}
    {tab === 'direct' && profile.role === 'supplier' && <DirectConversationPanel user={profile}/>}
    {directNotice&&profile.role==='supplier'&&<DirectNoticeDialog user={profile} notice={directNotice} onClose={()=>{setDirectNotice(null);refresh();}} onRead={()=>refresh()}/>}
    {tab === 'trades' && profile.role === 'supplier' && <TradeCompletionPanel user={profile}/>}
    {tab === 'reviews' && <section className="panel"><h2>{l('تقييمات العملاء', 'Avis clients')}</h2>{loadedMetrics.reviews&&reviews.map(r => <article className="panel" key={r._id}><strong>{r.userName || r.buyerName || r.name}</strong><p>{validReviewStars(r.stars)?'★'.repeat(r.stars):''} {r.comment}</p><p className="muted">{reviewBasisLabel(l,r)}</p>{r.reply?.text && <p className="notice">{r.reply.text}</p>}<SupplierReviewReply key={revision+':'+r._id} review={r} owner={profile._id||profile.id} onSaved={saved=>setReviews(rows=>rows.map(row=>row._id===saved._id?saved:row))} onRefresh={()=>{setReviews([]);refresh();}}/></article>)}{!loadedMetrics.reviews&&<p role="status">{l('قائمة التقييمات غير مؤكدة. حدّث مساحة العمل.','Liste des avis non confirmée. Actualisez.','Review list unconfirmed. Refresh.')}</p>}{loadedMetrics.reviews&&!reviews.length && <p>{l('لا توجد تقييمات', 'Aucun avis','No reviews')}</p>}</section>}
    {tab === 'notifications' && <section className="panel"><div className="actions"><h2>{l('الإشعارات', 'Notifications')}</h2><button disabled={busy||openingTarget} onClick={() => action(() => apiRequest('/notifications/read-all', {
            method: 'PUT'
          }))}>{l('تحديد الكل كمقروء', 'Tout marquer comme lu')}</button></div>{notifications.map(n => <article className="message" key={n._id}><p>{lang === 'en' ? n.titleEn || notificationLabel(n.type, lang) : lang === 'fr' ? n.titleFr || n.title || notificationLabel(n.type, lang) : n.titleAr || n.title || notificationLabel(n.type, lang)}</p><p>{lang === 'en' ? n.bodyEn : lang === 'fr' ? n.bodyFr || n.body || n.message : n.bodyAr || n.body || n.message}</p><button disabled={busy||openingTarget||(isDirectNotice(n)?profile.role!=='supplier':(!can('manage_rfq')||!supportedNotice(n)||!n.resourceId))} onClick={()=>openNotice(n)}>{isDirectNotice(n)?l('فتح المحادثة','Ouvrir la conversation','Open conversation'):l('فتح الطلب', 'Ouvrir la demande')}</button>{!n.readAt && <button disabled={busy||openingTarget} onClick={() => action(() => apiRequest('/notifications/' + n._id + '/read', {
            method: 'PUT'
          }))}>{l('قرأت', 'Marquer comme lu')}</button>}</article>)}</section>}
    </main></div>
    {(selected || quoteTarget) && <AtlasDialog title={selected ? agreedProduct(selected)?.name : quoteTarget.productName} label={l('تفاصيل التفاوض', 'Détails de négociation')} busy={busy || openingTarget || sendBusy || offerCloseBlocked || rejection.loading || sourcingCloseBlocked} onClose={() => {
              conversation.current.id=null;conversation.current.read?.abort();conversation.current.write?.abort();conversationRevision.current += 1;
              setSelected(null);
              setQuoteTarget(null);
            }}><Notice error>{error}</Notice><Notice error>{noticeReadError}</Notice>
      {selected && rejection.phase !== 'idle' && <section className="trade-uncertain">
        <p role="status">{rejection.phase === 'completed' ? l('اكتمل رفض الطلب وحفظ آثاره.', 'Refus finalisé et effets enregistrés.')
          : rejection.phase === 'pending' ? l('نية الرفض محفوظة وقيد الاستكمال؛ الرفض ليس نهائياً بعد.', 'Refus enregistré, finalisation en cours ; il n’est pas encore définitif.')
          : l('نتيجة الرفض غير محسومة. استكمل الطلب نفسه للتحقق.', 'Résultat du refus incertain. Reprenez la même demande pour vérifier.')}</p>
        {rejection.error && <p role="alert">{rejection.error}</p>}
        {rejection.phase !== 'completed' && <button type="button" disabled={rejection.loading || rejection.waiting || threadLoading || Boolean(threadError)} onClick={rejection.submit}>{l('استكمال رفض الطلب', 'Reprendre le refus')}</button>}
      </section>}
      {selected && thread && <div className="trade-negotiation-grid"><aside className="trade-pane"><CommercialAgreement rfq={selected} /><OfferHistory rfq={selected} offers={thread.offers || []}/></aside><section className="trade-pane"><NegotiationMessages messages={thread.thread?.messages || []} offers={thread.offers || []} role="supplier"/>{conversation.current.id===selected._id&&<RfqMessageComposer key={liveSession+':'+selected._id+':'+(profile._id||profile.id)} actorId={profile._id||profile.id||''} rfqId={selected._id} role="supplier" token={liveSession} open={['pending','responded'].includes(selected.status)&&thread.thread?.status!=='closed'} blocked={threadLoading||Boolean(threadError)||rejection.blocked||offerCloseBlocked||Boolean(thread.offerSubmission)||!thread.thread} externalBusy={busy||rejection.loading||offerCloseBlocked} label={l('رسالتك','Votre message')} sendLabel={l('إرسال','Envoyer')} maxLength={4000} onBusy={setSendBusy} onUncertain={()=>{conversation.current.uncertain=true;setThreadError(l('حدّث المحادثة للتحقق من حالتها.','Actualisez la conversation.','Refresh the conversation.'));}} onConfirmed={()=>{refresh();refreshConversation(selected._id,true);}}/>}</section></div>}
      {selected && threadError && <section><Notice error>{threadError}</Notice><button type="button" disabled={threadLoading || sendBusy} onClick={()=>refreshConversation(selected._id,true)}>{l('تحديث المحادثة','Actualiser la conversation','Refresh conversation')}</button></section>}{selected && !thread && !threadError && <p role="status">{l('تحميل تفاصيل الطلب…','Chargement de la demande…')}</p>}
      {selected && thread && (['pending', 'responded', 'offering'].includes(selected.status) || thread.offerSubmission) && <SupplierOfferForm rfq={selected} priceCheck={priceCheck} progress={thread.offerSubmission} onBlockClose={setOfferCloseBlocked} disabled={busy || sendBusy || threadLoading || Boolean(threadError) || rejection.blocked} onReject={rejection.submit} onUpdated={() => { refresh(); refreshConversation(selected._id).catch(e => setError(e.message)); }}/>}
      {quoteTarget && <section><p>{statusLabel(quoteTarget.status,lang)}</p>
        {merchant && <p>{quoteTarget.quantity} {quoteTarget.unit} · {quoteTarget.buyerCity}</p>}
        {merchant && quoteTarget.notes && <p>{quoteTarget.notes}</p>}
        {quoteMatch && <p><strong>{l('من متجرك','Dans votre boutique','In your store')}</strong> · {matchText(l,quoteMatch)}</p>}
        {quoteTarget.quotes?.map(q=><section key={q._id}><p>{statusLabel(q.status,lang)}</p><SourcingQuoteTerms quote={q} sourcing={quoteTarget}/></section>)}</section>}
      {quoteTarget && <SourcingOfferForm sourcing={quoteTarget} supplier={profile} sessionToken={sourcingSession} onBlockClose={setSourcingCloseBlocked} onUpdated={result => {
        refresh();
        if (result.processing) setQuoteTarget(result.sourcing);
        else { setQuoteTarget(null); setMessage(l('تم حفظ عرض التوريد', 'Offre enregistrée')); }
      }}/>}

    </AtlasDialog>}
  </div>;
}
