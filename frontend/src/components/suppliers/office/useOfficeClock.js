import { useEffect, useState } from 'react';

// Refresh an open report or queue after time passes or the tab regains focus.
// Sample again on every render so a newly committed sale appears immediately.
export default function useOfficeClock() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const tick = () => refresh(value => value + 1);
    const id = setInterval(tick, 30000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(id); window.removeEventListener('focus', tick); };
  }, []);
  return new Date();
}
