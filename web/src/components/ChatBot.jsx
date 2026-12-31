import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Minus, SendHorizontal, X } from 'lucide-react';
import { api } from '../api';
import { money } from '../format';
import { phoneError } from '../phone';
import { useAsync } from './ui';
import SocialLinks from './SocialLinks';
import { directionsUrl, mapEmbedUrl, mapsUrl, roomLabel, useGuestSettings } from './GuestInfo';

/* ---------------------------------------------------------------------------
 * Messenger-style FAQ helper. Answers come from the live rooms and settings,
 * so prices stay correct when staff change them. Anything it can't answer is
 * sent to staff as a question (Inquiries) after asking for a name and mobile.
 * ------------------------------------------------------------------------- */

const TOPICS = [
  { id: 'book', label: 'How to book' },
  { id: 'rates', label: 'Room rates' },
  { id: 'times', label: 'Check-in & check-out' },
  { id: 'charges', label: 'Extra charges' },
  { id: 'capacity', label: 'How many guests per room' },
  { id: 'pets', label: 'Pets' },
  { id: 'inclusions', label: "What's included" },
  { id: 'payment', label: 'Payment & deposit' },
  { id: 'location', label: 'Location' },
  { id: 'contact', label: 'Contact us' },
  { id: 'staff', label: 'Ask our staff' },
];

/** Keyword rules (English + Filipino), checked in order; the first match wins. */
const RULES = [
  ['pets', /\b(pets?|dogs?|cats?|aso|pusa|puppy|kitten|hayop)\b/],
  ['location', /\b(where|location|located|address|saan|map|directions?|landmark)\b/],
  ['contact', /\b(contact|number|call|text|phone|tawag|txt|tiktok|messenger)\b/],
  ['payment', /\b(pay|payment|bayad|gcash|downpayment|down payment|deposit|cash|refund)\b/],
  ['times', /(check.?in|check.?out|what time|anong oras|oras|early|late|extend|extension)/],
  ['capacity', /\b(pax|guests?|persons?|people|ilan|capacity|kasya|group|family)\b/],
  ['inclusions', /\b(wifi|wi-fi|aircon|air ?con|tv|netflix|towels?|toiletr|shower|rooftop|inclusions?|amenit|kasama|included)\b/],
  ['charges', /\b(extra|additional|dagdag|charges?|fees?|bed ?sets?|beddings?)\b/],
  ['rates', /\b(rates?|price|prices|pricing|how much|magkano|presyo|cost|cheap|promo)\b/],
  ['availability', /\b(available|availability|vacan|bakante|free rooms?|fully booked)\b/],
  ['book', /\b(book|booking|reserve|reservation|pa-?book|pa-?reserve)\b/],
  ['greeting', /^(hi|hello|hey|good (morning|afternoon|evening)|kumusta|musta|yo)\b/],
  ['thanks', /\b(thanks?|thank you|salamat|ty)\b/],
];

const matchTopic = (text) => {
  const t = text.toLowerCase();
  const hit = RULES.find(([, re]) => re.test(t));
  return hit ? hit[0] : null;
};

const STORE_KEY = 'sht-chat-v1';
const load = () => {
  try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || null; } catch { return null; }
};
const save = (v) => {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* private mode: chat just isn't remembered */ }
};

/** Groups rooms that share a name and rates: "Queen Room · Rooms 3, 4, 7, 8". */
function groupRooms(rooms, byCapacity = false) {
  const groups = new Map();
  for (const r of rooms) {
    const key = `${r.name}|${r.rate_12h}|${r.rate_per_night}|${r.max_occupancy}${byCapacity ? `|${r.capacity}` : ''}`;
    if (!groups.has(key)) groups.set(key, { ...r, codes: [] });
    groups.get(key).codes.push(r.code.replace(/^R/i, ''));
  }
  return [...groups.values()].sort((a, b) => Number(a.rate_per_night) - Number(b.rate_per_night));
}
const roomsWord = (codes) => (codes.length > 1 ? `Rooms ${codes.join(', ')}` : `Room ${codes[0]}`);

/** The bot's answer for a topic, as React content. */
function Answer({ topic, s, rooms, room }) {
  const fee = (k, d) => money(Number(s[k]) || d);
  const groups = groupRooms(rooms || [], topic === 'capacity');
  switch (topic) {
    case 'greeting':
      return <p>Hello! 👋 What would you like to know? Tap a topic below or type your question.</p>;
    case 'thanks':
      return <p>You're welcome! 😊 Anything else I can help with?</p>;
    case 'book':
      return (
        <>
          <p>Booking takes about a minute:</p>
          <ol>
            <li>Choose your dates, check-in time and number of guests</li>
            <li>Pick a room from the ones free for your dates</li>
            <li>Review the price (add bed sets or pets if needed)</li>
            <li>Enter your name and mobile number</li>
          </ol>
          <p>We hold the room right away, then call or text you to confirm. You pay when you check in.</p>
          <Link to={room ? `/book?room=${room.id}` : '/book'} className="chat-cta">Book a room</Link>
        </>
      );
    case 'availability':
      return (
        <>
          <p>Availability changes by the hour, so the quickest way is to pick your dates. You'll see only rooms that are free for that time.</p>
          <Link to={room ? `/book?room=${room.id}` : '/book'} className="chat-cta">Check available rooms</Link>
        </>
      );
    case 'rates':
      return (
        <>
          <p>Our rates (12 hours / overnight 22 hours):</p>
          {!rooms ? <p className="chat-muted">Loading rates…</p> : (
            <ul className="chat-rates">
              {groups.map((g) => (
                <li key={g.codes.join()}>
                  <b>{g.name}</b> <span className="chat-muted">· {roomsWord(g.codes)}</span><br />
                  {g.rate_12h ? `${money(g.rate_12h)} / 12h · ` : ''}{money(g.rate_per_night)} / 22h · good for {g.max_occupancy}
                </li>
              ))}
            </ul>
          )}
          <p className="chat-muted">Extra guests, bed sets and pets have small add-on fees. Ask me about "extra charges".</p>
        </>
      );
    case 'times':
      return (
        <>
          <p>Check-in is <b>flexible</b>. You choose your check-in time when you book (the usual time is 2:00 PM).</p>
          <ul>
            <li><b>Overnight:</b> 22 hours per night (2:00 PM → 12:00 NN the next day)</li>
            <li><b>Short stay:</b> 12 hours from your check-in time</li>
            <li><b>Need more time?</b> {fee('extension_hour_fee', 150)} per hour, if the room is free</li>
          </ul>
        </>
      );
    case 'charges':
      return (
        <>
          <p>Add-on charges (charged once for the whole stay):</p>
          <ul>
            <li>Extra person, no beddings: <b>{fee('extra_pax_fee', 150)}</b></li>
            <li>Extra person with full set (bed, pillow, blanket): <b>{fee('extra_bedding_fee', 280)}</b></li>
            <li>Small pet: <b>{fee('pet_fee', 150)}</b> per pet</li>
            <li>Extension: <b>{fee('extension_hour_fee', 150)}</b> per hour</li>
          </ul>
          <p>Plus a <b>{fee('security_deposit', 200)}</b> security deposit at check-in, refunded at check-out.</p>
        </>
      );
    case 'capacity':
      return (
        <>
          <p>How many guests each room takes:</p>
          {!rooms ? <p className="chat-muted">Loading rooms…</p> : (
            <ul>
              {groups.map((g) => (
                <li key={g.codes.join()}>
                  {roomsWord(g.codes)}: good for <b>{g.max_occupancy}</b>{g.capacity > g.max_occupancy ? `, up to ${g.capacity} with extra charge` : ''}
                </li>
              ))}
            </ul>
          )}
          <p className="chat-muted">When you book, we suggest rooms that fit your group.</p>
        </>
      );
    case 'pets':
      return (
        <p>Yes, <b>small pets</b> are welcome! 🐾 It's <b>{fee('pet_fee', 150)} per pet</b>, charged once for the whole stay. Add your pet in the Review step when you book.</p>
      );
    case 'inclusions':
      return (
        <>
          <p>Every room includes:</p>
          <ul>
            <li>Free Wi-Fi</li>
            <li>Smart TV with Netflix</li>
            <li>Air conditioning</li>
            <li>Complete toiletries</li>
            <li>Fresh towels & linens</li>
            <li>Free rooftop access</li>
          </ul>
        </>
      );
    case 'payment':
      return (
        <p>
          You pay when you check in. There's a <b>{fee('security_deposit', 200)}</b> security deposit at check-in that is refunded at check-out.
          For other payment questions, tap "Ask our staff".
        </p>
      );
    case 'location': {
      const address = s.address || '42 Peñafrancia Ave., Naga City 4400';
      return (
        <>
          <p>We're at <b>{address}</b>.</p>
          <iframe className="chat-map" title="Hometel location map" src={mapEmbedUrl(s)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
          <div className="chat-cta-row">
            <a className="chat-cta" href={directionsUrl(s)} target="_blank" rel="noreferrer">Get directions</a>
            <a className="chat-cta" href={mapsUrl(s)} target="_blank" rel="noreferrer">Open in Google Maps</a>
          </div>
        </>
      );
    }
    case 'contact': {
      const phone = s.contact_phone || '0994 415 9007 (DITO)';
      return (
        <>
          <p>Call or text us at <b>{phone}</b>, or message us on Facebook or TikTok. Tap a logo to open our page.</p>
          <a className="chat-cta" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>Call now</a>
          <div style={{ marginTop: 8 }}><SocialLinks s={s} small /></div>
        </>
      );
    }
    default:
      return null;
  }
}

/**
 * @param {boolean} embedded  render inline (the /ask page) instead of a floating bubble
 * @param {object}  room      optional room the guest came from (Inquire button)
 */
export default function ChatBot({ embedded = false, roomId = null }) {
  const s = useGuestSettings();
  const { data: rooms } = useAsync(() => api('/public/rooms'), []);
  const room = useMemo(() => rooms?.find((r) => String(r.id) === String(roomId)) || null, [rooms, roomId]);
  const saved = useMemo(load, []);
  const [open, setOpen] = useState(embedded || !!saved?.open);
  const [msgs, setMsgs] = useState(saved?.msgs || [{ from: 'bot', topic: 'welcome' }]);
  const [flow, setFlow] = useState(saved?.flow || null); // null | {step:'question'|'name'|'phone', notes, name}
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottom = useRef(null);
  const input = useRef(null);

  useEffect(() => { save({ msgs: msgs.slice(-60), flow, open: embedded ? false : open }); }, [msgs, flow, open, embedded]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [msgs, typing, open]);

  const bot = (m, delay = 450) => {
    setTyping(true);
    setTimeout(() => { setTyping(false); setMsgs((x) => [...x, { from: 'bot', ...m }]); }, delay);
  };

  const startStaff = (notes) => {
    if (notes) {
      setFlow({ step: 'name', notes });
      bot({ text: "I'll pass that to our staff. What's your name?" });
    } else {
      setFlow({ step: 'question' });
      bot({ text: 'Sure! Type your question and our staff will get back to you by call or text.' });
    }
    setTimeout(() => input.current?.focus(), 500);
  };

  const pick = (id, label) => {
    setMsgs((x) => [...x, { from: 'me', text: label }]);
    if (id === 'staff') return startStaff(null);
    if (id === 'topics') return bot({ text: 'Here are the things I can help with:', chips: true });
    if (id.startsWith('send:')) return startStaff(id.slice(5));
    setFlow(null);
    return bot({ topic: id, chips: true });
  };

  const submitLead = async (f) => {
    setSending(true);
    setTyping(true);
    try {
      await api('/public/inquiries', {
        method: 'POST',
        body: {
          guest_name: f.name, guest_phone: f.phone, notes: f.notes, room_id: room?.id || null, website: '',
        },
      });
      setTyping(false);
      setFlow(null);
      setMsgs((x) => [...x, { from: 'bot', text: `Thanks, ${f.name.split(' ')[0]}! ✅ Our staff got your question and will call or text ${f.phone} soon.`, chips: true }]);
    } catch (err) {
      setTyping(false);
      setFlow({ ...f, step: 'phone' });
      setMsgs((x) => [...x, { from: 'bot', text: `Sorry, that didn't go through: ${err.message} Please check your mobile number and try again.` }]);
    } finally { setSending(false); }
  };

  const send = (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setText('');
    setMsgs((x) => [...x, { from: 'me', text: t }]);

    if (flow?.step === 'question') {
      if (t.length < 3) return bot({ text: 'Could you type a bit more about your question?' });
      setFlow({ step: 'name', notes: t });
      return bot({ text: "Got it. What's your name?" });
    }
    if (flow?.step === 'name') {
      if (t.length < 2) return bot({ text: 'Please type your full name.' });
      setFlow({ ...flow, step: 'phone', name: t });
      return bot({ text: `Thanks, ${t.split(' ')[0]}! What's your mobile number so we can reply?` });
    }
    if (flow?.step === 'phone') {
      const num = t.replace(/[\s-]/g, '');
      const err = phoneError(num);
      if (err) return bot({ text: `${err} Numbers only, e.g. 09171234567 or 639171234567.` });
      return submitLead({ ...flow, phone: num });
    }

    const topic = matchTopic(t);
    if (topic) return bot({ topic, chips: true });
    return bot({ text: "I'm not sure about that one. Want me to send your question to our staff?", unknown: t });
  };

  const placeholder = flow?.step === 'name' ? 'Your name' : flow?.step === 'phone' ? 'Your mobile number' : flow?.step === 'question' ? 'Type your question…' : 'Type a message…';
  const lastBot = [...msgs].reverse().find((m) => m.from === 'bot');

  const chips = (m) => {
    if (m.unknown) {
      return [{ id: `send:${m.unknown}`, label: 'Yes, send to staff' }, { id: 'topics', label: 'Show topics' }];
    }
    if (m.topic === 'welcome' && room) {
      return [{ id: 'availability', label: `Is ${roomLabel(room)} available?` }, { id: 'rates', label: 'Room rates' }, ...TOPICS.filter((t) => !['rates'].includes(t.id))];
    }
    if (m.topic === 'welcome' || m.chips) {
      return TOPICS.filter((t) => t.id !== m.topic);
    }
    return [];
  };

  const panel = (
    <div className={`chat ${embedded ? 'chat-embedded' : 'chat-floating'}`} role="dialog" aria-label="Chat with Sleep Hometel">
      <div className="chat-head">
        <div className="chat-avatar"><img src="/logo.webp" alt="" /></div>
        <div className="chat-head-text">
          <b>{s.business_name || 'Sleep Hometel - Naga City'}</b>
          <span><i className="chat-online" /> Usually replies instantly</span>
        </div>
        {!embedded && (
          <>
            <button type="button" className="chat-icon-btn" onClick={() => setOpen(false)} aria-label="Minimize chat"><Minus size={18} /></button>
            <button type="button" className="chat-icon-btn" onClick={() => { setOpen(false); setMsgs([{ from: 'bot', topic: 'welcome' }]); setFlow(null); }} aria-label="Close and clear chat"><X size={18} /></button>
          </>
        )}
      </div>

      <div className="chat-body">
        {msgs.map((m, i) => (
          <div key={i} className={`chat-row ${m.from}`}>
            {m.from === 'bot' && <div className="chat-avatar sm"><img src="/logo.webp" alt="" /></div>}
            <div className="chat-bubble">
              {m.topic === 'welcome' ? (
                <p>
                  Hi! 👋 I'm the Sleep Hometel helper.
                  {room ? <> Asking about <b>{roomLabel(room)}</b>?</> : null} Tap a topic below or type your question.
                </p>
              ) : m.topic ? <Answer topic={m.topic} s={s} rooms={rooms} room={room} /> : <p>{m.text}</p>}
            </div>
          </div>
        ))}
        {typing && (
          <div className="chat-row bot">
            <div className="chat-avatar sm"><img src="/logo.webp" alt="" /></div>
            <div className="chat-bubble chat-typing" aria-label="Typing"><i /><i /><i /></div>
          </div>
        )}
        {!typing && lastBot && !flow && chips(lastBot).length > 0 && (
          <div className="chat-chips">
            {chips(lastBot).map((c) => <button key={c.id} type="button" className="chat-chip" onClick={() => pick(c.id, c.label)}>{c.label}</button>)}
          </div>
        )}
        {flow && !typing && (
          <div className="chat-chips">
            <button type="button" className="chat-chip" onClick={() => { setFlow(null); pick('topics', 'Cancel'); }}>Cancel</button>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <form className="chat-input" onSubmit={send}>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder}
          inputMode={flow?.step === 'phone' ? 'tel' : 'text'} autoComplete={flow?.step === 'name' ? 'name' : flow?.step === 'phone' ? 'tel' : 'off'}
          aria-label="Message" maxLength={500} />
        <button type="submit" disabled={!text.trim() || sending} aria-label="Send"><SendHorizontal size={20} /></button>
      </form>
    </div>
  );

  if (embedded) return panel;
  return (
    <>
      {open && panel}
      {!open && (
        <button type="button" className="chat-fab" onClick={() => setOpen(true)} aria-label="Chat with us">
          <MessageCircle size={26} />
          <span className="chat-fab-label">Chat with us</span>
        </button>
      )}
    </>
  );
}
