// Morocco returned to GMT at 02:00 local time on 20 September 2026
// (decree 2.26.530). Keep historical offsets and prefer current IANA rules.
const zone = 'Africa/Casablanca';
const transition = Date.UTC(2026, 8, 20, 1);
const options = { hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' };
const formatter = timeZone => new Intl.DateTimeFormat('en-GB', { ...options, timeZone });
const civil = formatter(zone);
const utc = formatter('UTC');
const stale = civil.format(transition) !== utc.format(transition);
export const officeZone = instant => stale && instant >= transition ? 'UTC' : zone;

export function nowLocal(instant = new Date()) {
  const clock = officeZone(instant) === zone ? civil : utc;
  const parts = Object.fromEntries(clock.formatToParts(instant).map(({type,value}) => [type,value]));
  return { day:parts.year + '-' + parts.month + '-' + parts.day, time:parts.hour + ':' + parts.minute };
}

// Calendar days for reports and deadlines. Waiting time counts full 24-hour intervals.
export function age(instant, today) {
  if (!instant || !Number.isFinite(Date.parse(instant))) return null;
  return (Date.parse(today) - Date.parse(nowLocal(new Date(instant)).day)) / 86400000;
}

export function waitedDays(instant, asOf) {
  const created = Date.parse(instant);
  return Number.isFinite(created) ? Math.max(0, Math.floor((asOf - created) / 86400000)) : 0;
}
