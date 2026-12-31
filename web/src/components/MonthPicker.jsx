import { ChevronLeft, ChevronRight } from 'lucide-react';
import { monthLabel, shiftMonthStr, thisMonth } from '../format';

/** Month stepper, value "YYYY-MM". */
export default function MonthPicker({ value, onChange }) {
  return (
    <div className="month-picker" role="group" aria-label="Month">
      <button type="button" className="btn btn-secondary icon-btn" onClick={() => onChange(shiftMonthStr(value, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
      <b>{monthLabel(value)}</b>
      <button type="button" className="btn btn-secondary icon-btn" onClick={() => onChange(shiftMonthStr(value, 1))} aria-label="Next month"><ChevronRight size={16} /></button>
      {value !== thisMonth() && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(thisMonth())}>This month</button>}
    </div>
  );
}
