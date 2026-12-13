const shapes = {
  'camera': <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.5"/></>,
  'chevron-left': <><path d="m15 18-6-6 6-6"/></>,
  'arrow-up-left': <><path d="M17 17 7 7M7 17V7h10"/></>,
  'search': <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  'bell': <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  'message-square-text': <><path d="M21 4H3v14h4l-1 4 5-4h10zM7 9h10M7 13h7"/></>,
  'clipboard-list': <><rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 10h6M9 14h6M9 18h6"/></>,
  'box': <><path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7 4.5l10 5.5"/></>,
  'boxes': <><path d="m7 3 5 3v6l-5 3-5-3V6zM17 9l5 3v6l-5 3-5-3v-6zM7 15l5-3M7 3v6l5 3M17 9v6l5 3M2 6l5 3"/></>,
  'layout-grid': <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  'scan-line': <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 12h18"/></>,
  'file-text': <><path d="M14 2H5v20h14V7zM14 2v5h5M8 12h8M8 16h8"/></>,
  'wallet': <><path d="M20 8V4H4v16h16v-4M20 9h2v6h-8a3 3 0 0 1 0-6zM15 12h1"/></>,
  'credit-card': <><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></>,
  'banknote': <><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.1M18 12h.1"/></>,
  'eye': <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></>,
  'plus': <><path d="M12 5v14M5 12h14"/></>,
  'x': <><path d="m6 6 12 12M18 6 6 18"/></>,
  'menu': <><path d="M3 6h18M3 12h18M3 18h18"/></>,
  'moon': <><path d="M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10z"/></>,
  'sun': <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></>,
  'users': <><circle cx="9" cy="7" r="3"/><path d="M2 20v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m1 3a5 5 0 0 1 5 5v2"/></>,
  'settings': <><circle cx="12" cy="12" r="3"/><path d="m9 2 1 3h4l1-3 3 2-1 3 2 3 3 1v3l-3 1-2 3 1 3-3 1-1-3h-4l-1 3-3-2 1-3-2-3-3-1v-3l3-1 2-3-1-3z"/></>,
  'alert-triangle': <><path d="m12 3 10 18H2zM12 9v5m0 3h.01"/></>,
  'shopping-bag': <><path d="M4 7h16l1 14H3zM8 8V6a4 4 0 0 1 8 0v2"/></>,
  'receipt': <><path d="M5 3h14v19l-3-2-4 2-4-2-3 2zM8 8h8M8 12h8M8 16h5"/></>,
  'printer': <><path d="M7 8V3h10v5M7 17H3V9h18v8h-4M7 14h10v7H7z"/></>,
  'globe': <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
  'trash-2': <><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>,
  'check-circle-2': <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
  'user-plus': <><circle cx="9" cy="7" r="3"/><path d="M2 20v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m1 3a5 5 0 0 1 5 5v2"/></>,
  'package-check': <><path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7 4.5l10 5.5"/></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m3 18 5-5 3 3 5-6 5 6"/></>,
  cart: <><path d="M2 4h3l3 12h11l2-8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></>
}

export default function OfficeIcon({ name, size = 18 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" fill="none">{shapes[name]}</svg>;
}
