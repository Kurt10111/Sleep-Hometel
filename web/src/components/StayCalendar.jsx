import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays } from '../format';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** 'YYYY-MM' + n months */
const shiftMonth = (ym, n) => {
  const d = new Date(`${ym}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/**
 * Month calendar for picking a stay.
 *   range = true : tap check-in day, then check-out day (overnight stays).
 *                  With `picking` set by the parent, the next later tap sets check-out;
 *                  onChange gets { start, end, picking } (end is null right after a check-in tap).
 *   range = false: tap one day (12-hour stays)
 * Dates are 'YYYY-MM-DD' strings in hotel time.
 */
export default function StayCalendar({ start, end, range, picking, min, max, maxNights = 30, onChange }) {
  const [month, setMonth] = useState((start || min).slice(0, 7));
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = first.getUTCDay();
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];

  // While picking check-out, days up to maxNights after check-in are allowed
  const pickingEnd = range && start && (picking ?? !end);
  const lastOut = pickingEnd ? addDays(start, maxNights) : max;

  const pick = (d) => {
    if (!range) return onChange({ start: d, end: null });
    if (pickingEnd && d > start && d <= lastOut) return onChange({ start, end: d, picking: false });
    return onChange({ start: d, end: null, picking: true }); // new check-in (also when tapping on/before the current one)
  };

  const canPrev = month > min.slice(0, 7);
  const canNext = month < max.slice(0, 7);

  return (
    <div className="stay-cal">
      <div className="stay-cal-head">
        <button type="button" className="stay-cal-nav" onClick={() => setMonth(shiftMonth(month, -1))} disabled={!canPrev} aria-label="Previous month"><ChevronLeft size={20} /></button>
        <b>{MONTHS[first.getUTCMonth()]} {first.getUTCFullYear()}</b>
        <button type="button" className="stay-cal-today" onClick={() => setMonth(min.slice(0, 7))} disabled={month === min.slice(0, 7)}>Today</button>
        <button type="button" className="stay-cal-nav" onClick={() => setMonth(shiftMonth(month, 1))} disabled={!canNext} aria-label="Next month"><ChevronRight size={20} /></button>
      </div>
      <div className="stay-cal-grid" role="grid">
        {WEEK.map((w) => <span key={w} className="stay-cal-wd">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const off = d < min || d > max || (pickingEnd && d > lastOut);
          const isStart = d === start;
          const isEnd = d === end;
          const inRange = range && start && end && d > start && d < end;
          const cls = ['stay-cal-day', isStart && 'start', isEnd && 'end', inRange && 'in', range && end && isStart && 'has-end'].filter(Boolean).join(' ');
          return (
            <button key={d} type="button" className={cls} disabled={off} onClick={() => pick(d)}
              aria-pressed={isStart || isEnd} aria-label={d}>
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
