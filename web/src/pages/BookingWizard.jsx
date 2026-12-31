import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AirVent, ArrowLeft, ArrowRight, BadgePercent, Bath, BedDouble, CalendarDays, CalendarRange, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy,
  Download, ImageUp, Info, LogIn, LogOut, Minus, Moon, PawPrint, Plus, QrCode, ShieldCheck, Sun, Tv, UserRound, Users, Wallet, Wifi, X, ZoomIn,
} from 'lucide-react';
import { api, assetUrl } from '../api';
import { addDays, daysBetween, fmtClock, fmtDay, hourLabel, money, nowStr, TERMS, todayStr } from '../format';
import StayCalendar from '../components/StayCalendar';
import PublicShell from '../components/PublicShell';
import { ContactList, roomLabel, useGuestSettings } from '../components/GuestInfo';
import { PhoneInput } from '../components/PhoneInput';
import { ErrorAlert, Field, Modal } from '../components/ui';
import { readReference } from '../ocr';
import { shrinkImage, UPLOAD_LIMIT } from '../shrinkImage';

/** Down payment due now (mirrors the server: percent of the total, rounded up to the peso). */
const dpOf = (total, pct) => Math.min(total, Math.ceil(total * (Number(pct) || 50) / 100));
const cleanRef = (r) => String(r || '').trim().toUpperCase().replace(/[\s-]+/g, '');
const refOk = (r) => /^[A-Z0-9]{6,40}$/.test(cleanRef(r)) && (cleanRef(r).match(/\d/g) || []).length >= 4;
const NO_PAY = { method: '', file: null, preview: '', ref: '', reading: false, progress: 0, sure: false, note: '' };

const MAX_GUESTS = 7; // largest room capacity; bigger groups are asked to message us
/** Price of the chosen room with `bedding` bed sets and `pets` small pets (mirrors the server). */
function priceFor(room, bedding, fees, pets = 0) {
  const q = room.quote;
  const bed = Math.min(bedding, q.extra_guests);
  const extras = (bed * fees.extra_bedding_fee + (q.extra_guests - bed) * fees.extra_pax_fee);
  const pet_charge = pets * (fees.pet_fee ?? 150);
  return { ...q, extra_bedding: bed, extras, pets, pet_charge, total: q.base + (q.holiday_charge || 0) + q.extension + extras + pet_charge - (q.discount || 0) };
}

/** Line items for a price (label, amount), used by the review, the confirm sheet and the receipt. */
function priceRows(p, fees) {
  const rows = [[p.stay_type === '12h' ? '12-hour stay' : `${money(p.rate)} × ${p.nights} night${p.nights > 1 ? 's' : ''}`, p.base]];
  if (p.holiday_charge > 0) rows.push(['Holiday rate', p.holiday_charge]);
  if (p.extension > 0) rows.push([`${p.extension_hours}-hour extension`, p.extension]);
  if (p.discount > 0) rows.push([`Long-stay discount (${p.discount_percent}% off room)`, -p.discount]);
  const plain = p.extra_guests - p.extra_bedding;
  if (plain > 0) rows.push([`${plain} extra guest${plain > 1 ? 's' : ''}, no beddings`, plain * fees.extra_pax_fee]);
  if (p.extra_bedding > 0) rows.push([`${p.extra_bedding} extra guest${p.extra_bedding > 1 ? 's' : ''} with bed set`, p.extra_bedding * fees.extra_bedding_fee]);
  if (p.pets > 0) rows.push([`${p.pets} small pet${p.pets > 1 ? 's' : ''}`, p.pet_charge]);
  return rows;
}

const DEFAULT_FEES = {
  extra_pax_fee: 150, extra_bedding_fee: 280, security_deposit: 200, pet_fee: 150, extension_hour_fee: 150,
  long_stay_discount_percent: 10, long_stay_min_nights: 3,
};

const AMENITY_ICONS = [[/wi-?fi/i, Wifi], [/air/i, AirVent], [/tv|netflix/i, Tv], [/bed/i, BedDouble], [/bath|toilet|shower|toiletr/i, Bath], [/balcony|rooftop/i, Sun]];
const amenityIcon = (a) => (AMENITY_ICONS.find(([re]) => re.test(a)) || [null, CheckCircle2])[1];

/** First choice when the page opens: today (or tomorrow if today has no check-in hours left), 2:00 PM if possible. */
function defaultStay(params) {
  const now = nowStr();
  const today = todayStr();
  const type = params.get('stay') === '12h' ? '12h' : '22h';
  let date = params.get('date') && params.get('date') >= today ? params.get('date') : today;
  let hrs = hoursFor(date, type, now);
  if (!hrs.length) { date = addDays(date, 1); hrs = hoursFor(date, type, now); }
  const time = hrs.includes(14) ? '14:00' : `${String(hrs[0]).padStart(2, '0')}:00`;
  const adults = Math.min(Math.max(Number(params.get('guests')) || 2, 1), MAX_GUESTS);
  return { adults, kids: 0, stay_type: type, date, time, out: type === '22h' ? addDays(date, 1) : null, out_time: '12:00' };
}

/**
 * Guest booking on one page:
 *   left  - calendar, check-in time, adults & kids, Check availability
 *   right - every room with its live price; "Details & book" opens bed sets, pets and contact details,
 *           then a confirm sheet, then a receipt.
 */
export default function BookingWizard() {
  const [params] = useSearchParams();
  const s = useGuestSettings();
  const resultsRef = useRef(null);
  const reqId = useRef(0);
  const [stay, setStay] = useState(() => defaultStay(params));
  const [search, setSearch] = useState(null);
  const [searchedKey, setSearchedKey] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(Number(params.get('room')) || null);
  const [bedding, setBedding] = useState(0);
  const [pets, setPets] = useState(0);
  const [details, setDetails] = useState({ guest_name: '', guest_phone: '', guest_email: '', notes: '', website: '' });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bookError, setBookError] = useState(null);
  const [done, setDone] = useState(null);
  const [bookedAt, setBookedAt] = useState(null);
  const [zoom, setZoom] = useState(null);
  const [payInfo, setPayInfo] = useState(null);
  const [dpPopup, setDpPopup] = useState(false);
  const [pay, setPay] = useState(NO_PAY);

  useEffect(() => {
    api('/public/payment-info').then((r) => {
      setPayInfo(r);
      setPay((p) => ({ ...p, method: p.method || r.methods[0]?.code || '' }));
    }).catch(() => setPayInfo({ dp_percent: 50, methods: [] }));
  }, []);
  const payOff = !!payInfo && payInfo.methods.length === 0;

  const guests = stay.adults + stay.kids;
  const custom = stay.stay_type === 'custom';
  const hours = hoursFor(stay.date, stay.stay_type, nowStr());
  const timeOk = !!stay.time && hours.includes(Number(stay.time.slice(0, 2)));
  const ready = !!stay.date && timeOk && (stay.stay_type === '12h' || !!stay.out) && (!custom || !customStayError(stay));
  const query = ready
    ? { stay_type: stay.stay_type, date: stay.date, time: stay.time, guests, ...stayExtras(stay) }
    : null;
  const key = query ? JSON.stringify(query) : '';

  const runSearch = useCallback(async (k) => {
    const id = ++reqId.current;
    setSearching(true);
    setError(null);
    try {
      const r = await api('/public/search', { query: JSON.parse(k) });
      if (id !== reqId.current) return;
      setSearch(r);
      setSearchedKey(k);
      setBedding(0);
      setOpenId((cur) => (r.rooms.some((x) => x.id === cur && x.available && x.fit !== 'too_small') ? cur : null));
    } catch (e) { if (id === reqId.current) setError(e); } finally { if (id === reqId.current) setSearching(false); }
  }, []);

  // Prices and availability follow the panel as the guest changes it
  useEffect(() => {
    if (!key) return undefined;
    const t = setTimeout(() => runSearch(key), 350);
    return () => clearTimeout(t);
  }, [key, runSearch]);

  const checkNow = () => {
    if (key) runSearch(key);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const fees = { ...(search?.fees || DEFAULT_FEES), min_nights: Number(s.min_nights) || 0 };
  const rooms = search?.rooms || [];
  const order = (r) => (!r.available || r.fit === 'too_small' ? 2 : r.fit === 'standard' ? 0 : 1);
  const sorted = [...rooms].sort((a, b) => order(a) - order(b) || (a.quote?.total || 0) - (b.quote?.total || 0));
  const freeCount = rooms.filter((r) => order(r) < 2).length;
  const recommendedId = sorted.find((r) => order(r) < 2)?.id;
  const stale = !!search && key !== searchedKey;
  const room = rooms.find((r) => r.id === openId);
  const guestStay = { ...stay, guests };

  const toggle = (id) => {
    setBookError(null);
    setBedding(0);
    setPets(0);
    setOpenId((cur) => (cur === id ? null : id));
    requestAnimationFrame(() => document.getElementById(`room-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  // Review: first the down-payment notice, then the confirm sheet with payment and receipt
  const review = (e) => { e.preventDefault(); setBookError(null); if (!payOff) setDpPopup(true); };

  const submit = async () => {
    setBusy(true);
    setBookError(null);
    try {
      const notes = [stay.kids > 0 ? `Kids: ${stay.kids}` : '', details.notes.trim()].filter(Boolean).join('. ');
      const body = {
        ...details, notes, room_id: room.id, guests, stay_type: stay.stay_type, date: stay.date, time: stay.time, extra_bedding: bedding, pets,
        ...stayExtras(stay), method_code: pay.method, reference_no: cleanRef(pay.ref),
      };
      const form = new FormData();
      Object.entries(body).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') form.append(k, String(v)); });
      form.append('proof', pay.file);
      const r = await api('/public/bookings', { method: 'POST', form });
      setDone(r);
      setBookedAt(nowStr());
      setConfirming(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setBookError(err);
      // A taken room sends them back to the list; a receipt problem keeps the sheet open to fix it
      if (err.status === 409 && !/reference/i.test(err.message)) { setConfirming(false); if (key) runSearch(key); } // someone else just took it: refresh the list
    } finally { setBusy(false); }
  };

  if (done && room) {
    return (
      <PublicShell title="Booking received">
        <div className="wizard">
          <Receipt done={done} room={room} search={search} stay={guestStay} fees={fees} details={details}
            p={priceFor(room, bedding, fees, pets)} bookedAt={bookedAt} s={s} />
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell title="Book a room">
      <div className="bk">
        <Link to="/" className="back-link bk-back"><ArrowLeft size={16} /> Home</Link>
        <div className="bk-layout">
          <SearchPanel stay={stay} setStay={setStay} hours={hours} ready={ready} searching={searching} onCheck={checkNow} guests={guests} fees={fees} />

          <section className="bk-results" ref={resultsRef} aria-live="polite">
            <div className="bk-results-head">
              <div>
                <h1>Choose your room</h1>
                {search && (
                  <p className="muted">
                    {freeCount} of {rooms.length} rooms free · {fmtDay(search.check_in)}, {fmtClock(search.check_in)} → {fmtDay(search.check_out)}, {fmtClock(search.check_out)} · {guests} {guests === 1 ? 'guest' : 'guests'}
                  </p>
                )}
              </div>
              {(searching || stale) && <span className="bk-updating">Updating prices…</span>}
            </div>

            <ErrorAlert error={error} />
            {!search && !error && <div className="bk-loading"><span className="spinner" /> Checking rooms…</div>}
            {search && freeCount === 0 && (
              <div className="wizard-card stack" style={{ alignItems: 'flex-start' }}>
                <h2>No room is free for {guests} {guests === 1 ? 'guest' : 'guests'} at this time</h2>
                <p className="muted">Try another date or check-in time. For big groups we can also arrange two rooms.</p>
                <Link className="btn btn-secondary" to={`/ask?date=${stay.date}&guests=${guests}`}>Message us</Link>
              </div>
            )}

            <div className={`bk-list ${stale ? 'stale' : ''}`}>
              {sorted.map((r) => (
                <RoomCard key={r.id} room={r} fees={fees} recommended={r.id === recommendedId}
                  open={r.id === openId} onToggle={() => toggle(r.id)} onZoom={setZoom} disabled={stale}>
                  {r.id === openId && (
                    <BookPanel room={r} fees={fees} bedding={bedding} setBedding={setBedding} pets={pets} setPets={setPets}
                      details={details} setDetails={setDetails} error={bookError} onSubmit={review} payInfo={payInfo} payOff={payOff} s={s} />
                  )}
                </RoomCard>
              ))}
            </div>
          </section>
        </div>
      </div>

      {dpPopup && room && (
        <DpNotice total={priceFor(room, bedding, fees, pets).total} pct={payInfo?.dp_percent}
          onCancel={() => setDpPopup(false)} onContinue={() => { setDpPopup(false); setConfirming(true); }} />
      )}

      {confirming && room && (
        <ConfirmSheet room={room} search={search} stay={guestStay} fees={fees} details={details}
          p={priceFor(room, bedding, fees, pets)} busy={busy} onEdit={() => setConfirming(false)} onConfirm={submit}
          payInfo={payInfo} pay={pay} setPay={setPay} error={bookError} />
      )}

      {zoom && (
        <div className="lightbox" onClick={() => setZoom(null)} role="dialog" aria-label="Room photo">
          <button className="lightbox-close" aria-label="Close"><X size={22} /></button>
          <img src={assetUrl(zoom)} alt="" />
        </div>
      )}
    </PublicShell>
  );
}

/** Left panel: stay type, calendar, the check-in → check-out card, guests. */
function SearchPanel({ stay, setStay, hours, ready, searching, onCheck, guests, fees }) {
  const today = todayStr();
  const now = nowStr();
  const set = (patch) => setStay((x) => ({ ...x, ...patch }));
  const type = stay.stay_type;
  const ranged = type !== '12h'; // overnight and longer stay pick a check-out date
  const custom = type === 'custom';
  const win = windowOf(stay);
  const nights = nightsOf(stay);
  const hrs = stayHours(stay);
  const extHours = ranged && hrs ? Math.max(0, Math.ceil(hrs - (nights * 24 - 2))) : 0;
  const pct = Number(fees.long_stay_discount_percent) || 0;
  const minN = Math.max(Number(fees.long_stay_min_nights) || 3, 1);
  const customError = custom ? customStayError(stay) : null;
  const minStay = Number(fees.min_nights) || 0; // hotel-wide minimum set by the owner (0 = none)
  // Right after a check-in tap, the next tap on a later day sets the check-out
  const [picking, setPicking] = useState(false);

  const keepTime = (date, t) => {
    const ok = hoursFor(date, t, now);
    if (stay.time && ok.includes(Number(stay.time.slice(0, 2)))) return stay.time;
    return ok.includes(14) ? '14:00' : ok.length ? `${String(ok[0]).padStart(2, '0')}:00` : '';
  };
  const defaultNights = (t) => (t === 'custom' ? Math.max(minN, minStay) : Math.max(1, minStay));
  // Check-out fills in at once so guests always see when they leave
  const pickDates = ({ start, end, picking: p }) => {
    setPicking(!!p);
    set({ date: start, out: ranged ? (end || addDays(start, defaultNights(type))) : null, time: keepTime(start, type) });
  };
  const pickType = (t) => {
    setPicking(false);
    const minOut = addDays(stay.date, defaultNights(t));
    set({
      stay_type: t,
      out: t === '12h' ? null : (stay.out && stay.out >= minOut ? stay.out : minOut),
      out_time: stay.out_time || '12:00',
      time: keepTime(stay.date, t),
    });
  };
  // When the owner sets a minimum stay, 12-hour stays are off and check-out moves to the minimum
  useEffect(() => {
    if (!minStay || !stay.date) return;
    if (type === '12h') pickType('22h');
    else if (!stay.out || stay.out < addDays(stay.date, minStay)) set({ out: addDays(stay.date, minStay) });
  }, [minStay, type, stay.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeValue = hours.includes(Number(stay.time.slice(0, 2))) ? stay.time : '';

  let hint;
  if (type === '12h') hint = 'Check-out is 12 hours after your check-in time.';
  else if (picking) hint = custom ? 'Now tap your check-out date.' : 'Staying longer? Tap your check-out date (up to 30 nights).';
  else hint = custom ? 'Pick your own check-in and check-out date and time.' : 'Tap a date to change your check-in.';
  if (minStay > 0) hint += ` Minimum stay: ${minStay} night${minStay > 1 ? 's' : ''}.`;

  const discountOn = pct > 0 && ranged && nights >= minN && !customError;
  const showDiscount = pct > 0 && (custom || (type === '22h' && nights >= minN - 1));

  const TABS = [
    { id: '22h', icon: Moon, label: 'Overnight', sub: '22 hours' },
    ...(minStay > 0 ? [] : [{ id: '12h', icon: Sun, label: 'Short stay', sub: '12 hours' }]),
    { id: 'custom', icon: CalendarRange, label: 'Longer stay', sub: pct > 0 ? `${minN}+ nights, ${pct}% off` : 'Your own times' },
  ];

  const timeSelect = (id, value, onChange, options, placeholder) => (
    <div className="stay-ticket-time">
      <Clock size={14} aria-hidden="true" />
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={!stay.date || options.length === 0}>
        {!value && <option value="">{placeholder}</option>}
        {TIME_GROUPS.map(([label, inGroup]) => {
          const hs = options.filter(inGroup);
          if (!hs.length) return null;
          return (
            <optgroup key={label} label={label}>
              {hs.map((h) => <option key={h} value={`${String(h).padStart(2, '0')}:00`}>{hourLabel(h)}</option>)}
            </optgroup>
          );
        })}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </div>
  );

  return (
    <aside className="bk-panel" aria-label="Your stay">
      <div className="bk-seg three" role="radiogroup" aria-label="Type of stay">
        {TABS.map(({ id, icon: I, label, sub }) => (
          <button key={id} type="button" role="radio" aria-checked={type === id} className={type === id ? 'active' : ''} onClick={() => pickType(id)}>
            <I size={18} aria-hidden="true" />
            <span className="bk-seg-label">{label}</span>
            <small className={id === 'custom' && pct > 0 ? 'deal' : ''}>{sub}</small>
          </button>
        ))}
      </div>

      <StayCalendar start={stay.date} end={ranged ? stay.out : null} range={ranged} picking={picking}
        min={today} max={addDays(today, 365)} onChange={pickDates} />
      <p className={`bk-hint ${picking ? 'active' : ''}`}><Info size={14} /> {hint}</p>

      <div className={`stay-ticket ${customError ? 'invalid' : ''}`} aria-live="polite" aria-label="Your check-in and check-out">
        <div className="stay-ticket-col">
          <small><LogIn size={13} /> Check-in</small>
          <b>{stay.date ? fmtDay(stay.date) : 'Pick a date'}</b>
          <label className="sr-only" htmlFor="bk-time">Check-in time</label>
          {timeSelect('bk-time', timeValue, (v) => set({ time: v }), hours, hours.length ? 'Choose time' : 'None left today')}
        </div>

        <div className="stay-ticket-arrow" aria-hidden="true"><ArrowRight size={16} /></div>

        <div className="stay-ticket-col out">
          <small><LogOut size={13} /> Check-out</small>
          <b>{win ? fmtDay(win.check_out) : stay.out ? fmtDay(stay.out) : '—'}</b>
          {custom ? (
            <>
              <label className="sr-only" htmlFor="bk-out-time">Check-out time</label>
              {timeSelect('bk-out-time', stay.out_time || '', (v) => set({ out_time: v }), ALL_HOURS, 'Choose time')}
            </>
          ) : (
            <span className="stay-ticket-clock"><Clock size={14} aria-hidden="true" /> {win ? fmtClock(win.check_out) : 'After you pick a time'}</span>
          )}
        </div>

        <div className="stay-ticket-foot">
          <span>
            {type === '12h' ? <Sun size={14} /> : <Moon size={14} />}
            {type === '12h' ? 'Short stay · 12 hours'
              : `${nights} night${nights > 1 ? 's' : ''}${extHours ? ` + ${extHours} hr${extHours > 1 ? 's' : ''}` : ''} · ${Math.round(hrs || 0)} hours`}
          </span>
          <span>{extHours ? `Extra hours ${money(fees.extension_hour_fee || 150)}/hr` : `Need more time? ${money(fees.extension_hour_fee || 150)}/hour`}</span>
        </div>
      </div>
      {customError && <p className="bk-error" role="alert"><Info size={14} /> {customError}</p>}

      {showDiscount && (
        <div className={`bk-deal ${discountOn ? 'on' : ''}`}>
          <BadgePercent size={20} aria-hidden="true" />
          <div>
            {discountOn ? (
              <><b>{pct}% long-stay discount applied</b><span>Taken off the room rate for {nights} nights.</span></>
            ) : (
              <><b>Stay {minN}+ nights, save {pct}%</b><span>{minN - nights > 0 ? `Add ${minN - nights} more night${minN - nights > 1 ? 's' : ''} to get ${pct}% off the room rate.` : `Get ${pct}% off the room rate.`}</span></>
            )}
          </div>
        </div>
      )}

      <p className="small muted bk-flex-note">
        {custom ? 'Pick any hour for check-in and check-out. Hours past each full night are charged as extension.' : 'Check-in is flexible. The usual time is 2:00 PM, but you can arrive earlier or later.'}
      </p>

      <div className="bk-room-head"><b>Guests</b><span className="small muted">{guests} {guests === 1 ? 'guest' : 'guests'} · 1 room</span></div>
      <div className="bk-count">
        <div><b>Adults</b></div>
        <Stepper value={stay.adults} min={1} max={MAX_GUESTS - stay.kids} label="adults" onChange={(v) => set({ adults: v })} />
      </div>
      <div className="bk-count">
        <div><b>Kids</b><small>Counted as guests</small></div>
        <Stepper value={stay.kids} min={0} max={MAX_GUESTS - stay.adults} label="kids" onChange={(v) => set({ kids: v })} />
      </div>
      {guests >= MAX_GUESTS && (
        <p className="small muted">More than {MAX_GUESTS}? <Link to="/ask">Message us</Link> and we'll arrange more than one room.</p>
      )}

      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!ready || searching} onClick={onCheck}>
        {searching ? 'Checking…' : 'Check availability'}
      </button>
    </aside>
  );
}

/** One room in the list: photos, details, live price, and the booking panel when opened. */
function RoomCard({ room, fees, recommended, open, onToggle, onZoom, disabled, children }) {
  const [idx, setIdx] = useState(0);
  const [more, setMore] = useState(false);
  const q = room.quote;
  const imgs = room.images.length ? room.images : [{ url: null }];
  const img = imgs[Math.min(idx, imgs.length - 1)].url;
  const tooSmall = room.fit === 'too_small';
  const bookable = room.available && !tooSmall;
  const pending = !room.available && room.hold === 'pending';
  const shown = more ? room.amenities : room.amenities.slice(0, 4);

  return (
    <article id={`room-${room.id}`} className={`bk-card ${bookable ? '' : 'off'} ${open ? 'open' : ''}`}>
      <div className="bk-card-main">
        <div className="bk-photo">
          <button type="button" className="bk-photo-btn" onClick={() => img && onZoom(img)} aria-label={`Enlarge ${roomLabel(room)} photo`}>
            {img ? <img src={assetUrl(img)} alt={`${roomLabel(room)} · ${room.name}`} loading="lazy" /> : null}
            <span className="zoom-hint"><ZoomIn size={13} /> Enlarge</span>
          </button>
          {imgs.length > 1 && (
            <>
              <button type="button" className="bk-photo-nav prev" onClick={() => setIdx((idx - 1 + imgs.length) % imgs.length)} aria-label="Previous photo"><ChevronLeft size={18} /></button>
              <button type="button" className="bk-photo-nav next" onClick={() => setIdx((idx + 1) % imgs.length)} aria-label="Next photo"><ChevronRight size={18} /></button>
              <span className="bk-photo-count">{idx + 1} / {imgs.length}</span>
            </>
          )}
          {recommended && bookable && <span className="badge bk-flag">Recommended</span>}
          {!room.available && !tooSmall && (pending
            ? <span className="badge badge-amber bk-flag">Pending</span>
            : <span className="badge badge-red bk-flag">Booked</span>)}
        </div>

        <div className="bk-info">
          <h3>{roomLabel(room)} · {room.name}</h3>
          <div className="bk-meta">
            <span className="bk-guests" title={`Good for ${room.max_occupancy}`}>
              Max guests:
              {Array.from({ length: room.max_occupancy }, (_, i) => <UserRound key={i} size={15} />)}
              {room.capacity > room.max_occupancy && <em>+{room.capacity - room.max_occupancy} with extra charge</em>}
            </span>
          </div>
          <p className={`bk-desc ${more ? 'full' : ''}`}>{room.description}</p>
          <ul className="bk-amen">
            {shown.map((a) => { const I = amenityIcon(a); return <li key={a}><I size={14} /> {a}</li>; })}
          </ul>
          {(room.amenities.length > 4 || (room.description || '').length > 90) && (
            <button type="button" className="link-btn bk-more" onClick={() => setMore(!more)}>{more ? 'See less' : 'See more'}</button>
          )}
        </div>

        <div className="bk-price">
          {bookable && q ? (
            <>
              <small>Total</small>
              {q.discount > 0 && <span className="bk-was"><s>{money(q.total + q.discount)}</s> <em>{q.discount_percent}% off</em></span>}
              <b>{money(q.total)}</b>
              <span>for {q.stay_type === '12h' ? '12 hours' : `${q.nights} night${q.nights > 1 ? 's' : ''}`}{q.extension_hours > 0 ? ` + ${q.extension_hours} hr${q.extension_hours > 1 ? 's' : ''}` : ''}</span>
              {q.extra_guests > 0 && <span className="bk-extra">incl. {money(q.extras)} for {q.extra_guests} extra guest{q.extra_guests > 1 ? 's' : ''}</span>}
              <button type="button" className={`btn ${open ? 'btn-secondary' : 'btn-primary'} bk-book`} onClick={onToggle} disabled={disabled} aria-expanded={open}>
                {open ? 'Close' : 'Details & book'} <ChevronDown size={16} className={open ? 'flip' : ''} />
              </button>
            </>
          ) : (
            <>
              <small>{tooSmall ? 'Not for your group' : 'Not available'}</small>
              <b className="bk-price-off">{money(room.rate_per_night)}</b>
              <span>{tooSmall ? `Takes up to ${room.capacity} guests` : pending ? 'Pending: on hold for another guest waiting for approval. It may open up again.' : 'Booked at this time'}</span>
            </>
          )}
        </div>
      </div>
      {children}
    </article>
  );
}

/** Opens under a room: bed sets, pets, price, contact details. */
function BookPanel({ room, fees, bedding, setBedding, pets, setPets, details, setDetails, error, onSubmit, payInfo, payOff, s }) {
  const p = priceFor(room, bedding, fees, pets);
  const pct = payInfo?.dp_percent ?? 50;
  const set = (k) => (e) => setDetails({ ...details, [k]: e.target.value });
  return (
    <form className="bk-panel-book" onSubmit={onSubmit}>
      <div className="bk-book-grid">
        <div className="stack" style={{ gap: 14 }}>
          {p.extra_guests > 0 && (
            <div className="wiz-block">
              <div className="wiz-q"><BedDouble size={18} /> Bed sets for extra guests</div>
              <p className="small muted" style={{ margin: 0 }}>
                {roomLabel(room)} is good for {room.max_occupancy}, so {p.extra_guests} {p.extra_guests > 1 ? 'guests are' : 'guest is'} extra:
                {' '}{money(fees.extra_pax_fee)} each without beddings, or {money(fees.extra_bedding_fee)} with a full set (bed, pillow, blanket).
              </p>
              <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <Stepper value={bedding} min={0} max={p.extra_guests} label="bed sets" onChange={setBedding} />
                <span className="muted">{bedding} of {p.extra_guests} with a bed set</span>
              </div>
            </div>
          )}
          <div className="wiz-block">
            <div className="wiz-q"><PawPrint size={18} /> Bringing a pet?</div>
            <p className="small muted" style={{ margin: 0 }}>Small pets only. {money(fees.pet_fee ?? 150)} per pet, charged once for the whole stay.</p>
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <Stepper value={pets} min={0} max={3} label="pets" onChange={setPets} />
              <span className="muted">{pets === 0 ? 'No pets' : `${pets} small pet${pets > 1 ? 's' : ''}`}</span>
            </div>
          </div>
          <div className="price-lines">
            {priceRows(p, fees).map(([label, amt]) => <div key={label}><span>{label}</span><b>{money(amt)}</b></div>)}
            <div className="price-total"><span>Total</span><b>{money(p.total)}</b></div>
          </div>
          <ul className="review-notes">
            <li><ShieldCheck size={16} /> {money(fees.security_deposit)} security deposit at check-in, refunded at check-out</li>
            <li><Clock size={16} /> Extensions are {money(fees.extension_hour_fee || 150)} per hour, if the room is free</li>
          </ul>
        </div>

        <div className="stack" style={{ gap: 12 }}>
          <div className="wiz-q"><Users size={18} /> Your contact details</div>
          <Field label="Name/s">
            <input className="input input-lg" value={details.guest_name} onChange={set('guest_name')} required minLength={2} autoComplete="name" />
          </Field>
          <Field label="Mobile number">
            <PhoneInput className="input input-lg" value={details.guest_phone} onChange={(v) => setDetails({ ...details, guest_phone: v })} />
          </Field>
          <Field label="Anything we should know? (optional)">
            <textarea className="input" rows={2} value={details.notes} onChange={set('notes')} placeholder="Type of pet, special requests…" />
          </Field>
          <div className="terms"><b>Terms &amp; Conditions</b><ul>{TERMS.map((t) => <li key={t}>{t}</li>)}</ul></div>
          <input type="text" name="website" value={details.website} onChange={set('website')} tabIndex={-1} autoComplete="off" style={{ display: 'none' }} aria-hidden="true" />
          <ErrorAlert error={error} />
          {payOff ? (
            <div className="alert alert-info stack" style={{ gap: 8 }}>
              <b>Online payment isn't available right now.</b>
              <span>Please message or call us to book this room.</span>
              <ContactList s={s} />
            </div>
          ) : (
            <>
              <button className="btn btn-primary btn-lg btn-block" disabled={!payInfo}>Continue to down payment</button>
              <p className="small muted" style={{ textAlign: 'center' }}>
                A {pct}% down payment ({money(dpOf(p.total, pct))}) holds the room. The rest is paid at check-in.
              </p>
            </>
          )}
        </div>
      </div>
    </form>
  );
}

function Stepper({ value, min, max, onChange, label }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Fewer ${label}`}><Minus size={18} /></button>
      <output>{value}</output>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`More ${label}`}><Plus size={18} /></button>
    </div>
  );
}

/** Hours between two 'YYYY-MM-DD HH:MM' strings. */
const hoursBetweenStr = (a, b) => (Date.parse(`${b.slice(0, 16).replace(' ', 'T')}:00Z`) - Date.parse(`${a.slice(0, 16).replace(' ', 'T')}:00Z`)) / 3600000;

/** Length of the chosen stay in hours (null until it is complete). */
function stayHours(stay) {
  const w = windowOf(stay);
  return w ? hoursBetweenStr(w.check_in, w.check_out) : null;
}

/** Nights in the stay: overnight = dates apart; longer stay = full 22/46/70 h blocks, like the server. */
function nightsOf(stay) {
  if (stay.stay_type === '22h') return stay.date && stay.out ? daysBetween(stay.date, stay.out) : 1;
  if (stay.stay_type === 'custom') { const h = stayHours(stay); return h ? Math.max(1, Math.floor((h + 2) / 24)) : 1; }
  return 1;
}

/** Why a longer stay can't be searched yet (null when it is fine). */
function customStayError(stay) {
  if (!stay.out || !stay.out_time) return 'Choose your check-out date and time.';
  const h = stayHours(stay);
  if (h == null) return null;
  if (h < 22) return 'A longer stay must be at least 22 hours. Choose a later check-out.';
  if (h > 30 * 24) return 'Stays can be up to 30 nights.';
  return null;
}

/** Extra search/booking fields for the stay type. */
const stayExtras = (stay) => (stay.stay_type === '22h' ? { nights: nightsOf(stay) }
  : stay.stay_type === 'custom' ? { out_date: stay.out, out_time: stay.out_time } : {});

const ALL_HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Exact check-in / check-out for the current choice, computed the same way as the server. */
function windowOf(stay) {
  if (!stay.date || !stay.time || (stay.stay_type !== '12h' && !stay.out)) return null;
  if (stay.stay_type === 'custom') return stay.out_time ? { check_in: `${stay.date} ${stay.time}`, check_out: `${stay.out} ${stay.out_time}` } : null;
  const hours = stay.stay_type === '12h' ? 12 : 22 + 24 * (nightsOf(stay) - 1);
  const t = new Date(`${stay.date}T${stay.time}:00Z`);
  t.setUTCHours(t.getUTCHours() + hours);
  const iso = t.toISOString();
  return { check_in: `${stay.date} ${stay.time}`, check_out: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` };
}

/**
 * Check-in hours a guest can choose on `date`: future hours only.
 * Overnight check-in starts at 2 AM so check-out (22 h later) lands on the chosen check-out date.
 */
const hoursFor = (date, type, now) => Array.from({ length: 24 }, (_, h) => h)
  .filter((h) => (type !== '22h' || h >= 2) && (!date || `${date} ${String(h).padStart(2, '0')}:00` > now));

const TIME_GROUPS = [
  ['Early morning', (h) => h < 5],
  ['Morning', (h) => h >= 5 && h < 12],
  ['Afternoon', (h) => h >= 12 && h < 18],
  ['Evening', (h) => h >= 18],
];

const stayLength = (search) => {
  if (search.stay_type === '12h') return '12 hours';
  const hrs = Math.round(hoursBetweenStr(search.check_in, search.check_out));
  const ext = Math.max(0, hrs - (search.nights * 24 - 2));
  return `${search.nights} night${search.nights > 1 ? 's' : ''}${ext ? ` + ${ext} hr${ext > 1 ? 's' : ''}` : ''}`;
};
const when = (dt) => `${fmtDay(dt)}, ${fmtClock(dt)}`;

function Rows({ rows }) {
  return (
    <dl className="rcpt-rows">
      {rows.filter(Boolean).map(([k, v, cls]) => (
        <div key={k} className={cls || ''}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

/** Last check before reserving (like a GCash confirm screen). */
function ConfirmSheet({ room, search, stay, fees, details, p, busy, onEdit, onConfirm, payInfo, pay, setPay, error }) {
  const pct = payInfo?.dp_percent ?? 50;
  const dp = dpOf(p.total, pct);
  const ready = !!pay.method && !!pay.file && refOk(pay.ref) && !pay.reading;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onEdit(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [busy, onEdit]);

  return (
    <div className="backdrop sheet-backdrop" onClick={() => !busy && onEdit()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="sheet-scroll">
          <h2 id="confirm-title" className="sheet-title">Pay the down payment and confirm</h2>
          <p className="muted small" style={{ textAlign: 'center' }}>Pay {money(dp)}, upload your receipt, then confirm. We hold the room once you confirm.</p>

          <div className="sheet-amount">
            <small>Down payment now ({pct}%)</small>
            <b>{money(dp)}</b>
            <small>Balance at check-in: {money(p.total - dp)} · Total {money(p.total)}</small>
          </div>

          <PaymentBox methods={payInfo?.methods || []} dp={dp} pay={pay} setPay={setPay} />

          <div className="rcpt-label">Your stay</div>
          <Rows rows={[
            ['Room', `${roomLabel(room)} · ${room.name}`],
            ['Check-in', when(search.check_in)],
            ['Check-out', when(search.check_out)],
            ['Guests', `${stay.guests} ${stay.guests === 1 ? 'guest' : 'guests'}`],
            ['Length of stay', stayLength(search)],
            p.pets > 0 && ['Pets', `${p.pets} small pet${p.pets > 1 ? 's' : ''}`],
          ]} />

          <div className="rcpt-label">Your details</div>
          <Rows rows={[
            ['Name', details.guest_name],
            ['Mobile', details.guest_phone],
            details.notes && ['Notes', details.notes],
          ]} />

          <div className="rcpt-label">Price</div>
          <Rows rows={[
            ...priceRows(p, fees),
            ['Total', money(p.total), 'rcpt-total'],
          ].map(([k, v, c]) => [k, typeof v === 'number' ? money(v) : v, c])} />

          <p className="sheet-note"><ShieldCheck size={16} /> The down payment is non-refundable. Bring {money(fees.security_deposit)} for the refundable security deposit at check-in.</p>
          <ErrorAlert error={error} />
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary btn-lg" onClick={onEdit} disabled={busy}>Edit</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={onConfirm} disabled={busy || !ready}
            title={ready ? undefined : 'Choose how you paid, upload your receipt and check the reference no.'}>
            {busy ? 'Reserving…' : 'Confirm and reserve'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** What the guest sees after booking: a clean receipt they can save. */
function Receipt({ done, room, search, stay, fees, details, p, bookedAt, s }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(done.reference); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="rcpt-wrap">
      <article className="rcpt" aria-labelledby="rcpt-title">
        <header className="rcpt-head">
          <img src="/logo.webp" alt="" className="rcpt-logo" />
          <div className="rcpt-check"><Check size={26} strokeWidth={3} /></div>
          <h1 id="rcpt-title">Your room is on hold</h1>
          <span className="rcpt-status">Checking your down payment</span>
          <div className="rcpt-amount">{money(done.dp_amount)}</div>
          <small>Down payment sent · balance {money(done.balance)} at check-in</small>
        </header>

        <div className="rcpt-body">
          <p className="rcpt-msg">We'll check your receipt and call or text <b>{details.guest_phone}</b> to confirm your booking.</p>

          <div className="rcpt-ref">
            <div>
              <small>Reference no.</small>
              <b>{done.reference}</b>
            </div>
            <button type="button" className="rcpt-copy" onClick={copy}>
              {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
            </button>
          </div>
          <Rows rows={[
            bookedAt && ['Requested on', when(bookedAt)],
            ['Down payment', `${money(done.dp_amount)} via ${done.payment_method}`],
            ['Payment ref. no.', done.payment_reference],
          ]} />

          <div className="rcpt-cut" aria-hidden="true" />

          <div className="rcpt-label">Your stay</div>
          <Rows rows={[
            ['Room', `${roomLabel(room)} · ${room.name}`],
            ['Check-in', when(search.check_in)],
            ['Check-out', when(search.check_out)],
            ['Guests', `${stay.guests} ${stay.guests === 1 ? 'guest' : 'guests'}`],
            ['Length of stay', stayLength(search)],
            p.pets > 0 && ['Pets', `${p.pets} small pet${p.pets > 1 ? 's' : ''}`],
          ]} />

          <div className="rcpt-label">Guest</div>
          <Rows rows={[
            ['Name', details.guest_name],
            ['Mobile', details.guest_phone],
          ]} />

          <div className="rcpt-cut" aria-hidden="true" />

          <Rows rows={[
            ...priceRows(p, fees).map(([k, v]) => [k, money(v)]),
            ['Total', money(done.total_amount ?? p.total), 'rcpt-total'],
            [`Down payment (${done.dp_percent}%)`, `− ${money(done.dp_amount)}`],
            ['Balance at check-in', money(done.balance), 'rcpt-total'],
          ]} />

          <p className="sheet-note"><ShieldCheck size={16} /> Bring {money(fees.security_deposit)} for the security deposit. It's refunded at check-out.</p>
          <div className="rcpt-label">Terms &amp; Conditions</div>
          <ul className="rcpt-terms">{TERMS.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </article>

      <div className="rcpt-actions">
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => window.print()}><Download size={18} /> Save receipt</button>
        <Link to="/" className="btn btn-primary btn-lg">Back to home</Link>
      </div>

      <div className="wizard-card stack rcpt-contact">
        <div className="divider-text">Questions? Reach us</div>
        <ContactList s={s} />
      </div>
    </div>
  );
}

/** Popup before paying: the 50% down payment rule. */
function DpNotice({ total, pct = 50, onCancel, onContinue }) {
  const dp = dpOf(total, pct);
  return (
    <Modal title="Down payment required" onClose={onCancel}
      footer={<><button type="button" className="btn btn-secondary" onClick={onCancel}>Back</button>
        <button type="button" className="btn btn-primary" onClick={onContinue} autoFocus>I understand, pay now</button></>}>
      <div className="stack dp-notice">
        <div className="dp-notice-icon"><Wallet size={26} /></div>
        <p>To book this room, a <b>{pct}% down payment</b> is required.</p>
        <div className="price-lines">
          <div><span>Total</span><b>{money(total)}</b></div>
          <div className="price-total"><span>Pay now ({pct}%)</span><b>{money(dp)}</b></div>
          <div><span>Balance at check-in</span><b>{money(total - dp)}</b></div>
        </div>
        <ul className="review-notes">
          <li><QrCode size={16} /> Scan our QR code or send to our account, then upload your receipt.</li>
          <li><ShieldCheck size={16} /> The down payment is non-refundable.</li>
        </ul>
      </div>
    </Modal>
  );
}

/** Choose GCash / Maya / bank, see the QR and account, upload the receipt; the ref. no. is read from it. */
function PaymentBox({ methods, dp, pay, setPay }) {
  const m = methods.find((x) => x.code === pay.method) || methods[0];
  const [copied, setCopied] = useState(false);
  const [bigQr, setBigQr] = useState(false);
  const run = useRef(0);

  const copy = async () => {
    try { await navigator.clipboard.writeText(m.account_number); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ }
  };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setPay((p) => ({ ...p, note: 'Please upload a JPG, PNG or WebP image of your receipt.' })); return; }
    const id = ++run.current;
    // The smaller copy is what gets uploaded; the reference number is read from the full-size original
    const upload = await shrinkImage(file);
    if (id !== run.current) return;
    if (upload.size > UPLOAD_LIMIT) { setPay((p) => ({ ...p, note: 'That image is too big. Please use a screenshot under 4 MB.' })); return; }
    setPay((p) => { if (p.preview) URL.revokeObjectURL(p.preview); return { ...p, file: upload, preview: URL.createObjectURL(file), reading: true, progress: 0, ref: '', sure: false, note: '' }; });
    try {
      const found = await readReference(file, (n) => { if (id === run.current) setPay((p) => ({ ...p, progress: n })); });
      if (id !== run.current) return;
      setPay((p) => ({
        ...p, reading: false, ref: found?.ref || p.ref, sure: !!found?.sure,
        note: found ? (found.sure ? 'Read from your receipt. Please check it matches.' : 'We think this is the number. Please check it carefully.') : "We couldn't read the number. Please type it from your receipt.",
      }));
    } catch {
      if (id === run.current) setPay((p) => ({ ...p, reading: false, note: "We couldn't read the receipt. Please type the reference no." }));
    }
  };

  if (!m) return null;
  return (
    <div className="pay-box">
      <div className="rcpt-label">1. Pay {money(dp)}</div>
      {methods.length > 1 && (
        <div className="segmented pay-tabs" role="tablist" aria-label="Payment method">
          {methods.map((x) => (
            <button key={x.code} type="button" role="tab" aria-selected={x.code === m.code} className={x.code === m.code ? 'active' : ''}
              onClick={() => setPay((p) => ({ ...p, method: x.code }))}>{x.label}</button>
          ))}
        </div>
      )}
      <div className="pay-method">
        {m.qr_image ? (
          <button type="button" className="pay-qr" onClick={() => setBigQr(true)} aria-label={`Enlarge ${m.label} QR code`}>
            <img src={assetUrl(m.qr_image)} alt={`${m.label} QR code`} />
          </button>
        ) : <div className="pay-qr none"><QrCode size={28} /><small>No QR yet</small></div>}
        <div className="pay-acct">
          <b>{m.label}</b>
          {m.bank_name && <span>{m.bank_name}</span>}
          <span>{m.account_name}</span>
          <span className="pay-num">{m.account_number}
            <button type="button" className="rcpt-copy" onClick={copy}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button>
          </span>
          <small className="muted">Send exactly {money(dp)}.</small>
        </div>
      </div>

      <div className="rcpt-label">2. Upload your receipt</div>
      <label className={`pay-upload ${pay.preview ? 'has' : ''}`}>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} />
        {pay.preview ? <img src={pay.preview} alt="Your receipt" /> : <ImageUp size={26} />}
        <span>{pay.preview ? 'Change receipt' : 'Tap to upload a screenshot or photo'}</span>
      </label>

      <Field label="Reference no.">
        <input className="input input-lg" value={pay.ref} inputMode="text" autoComplete="off" placeholder={pay.reading ? 'Reading your receipt…' : 'e.g. 1012 345 678901'}
          onChange={(e) => setPay((p) => ({ ...p, ref: e.target.value }))} disabled={pay.reading} />
        <small className={pay.ref && !refOk(pay.ref) ? 'error-text' : 'muted'}>
          {pay.reading ? `Reading the reference no. from your receipt… ${pay.progress}%` : pay.ref && !refOk(pay.ref) ? 'Check the number: at least 6 letters or digits.' : pay.note}
        </small>
      </Field>

      {bigQr && (
        <div className="lightbox" onClick={() => setBigQr(false)} role="dialog" aria-label={`${m.label} QR code`}>
          <button type="button" className="lightbox-close" aria-label="Close"><X size={22} /></button>
          <img src={assetUrl(m.qr_image)} alt="" style={{ background: '#fff' }} />
        </div>
      )}
    </div>
  );
}
