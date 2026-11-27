import { AirVent, Bath, Clock, MapPin, PawPrint, Phone, ShieldCheck, Sun, Tv, UserPlus, BedDouble, Wifi, Droplets } from 'lucide-react';
import { api } from '../api';
import { money } from '../format';
import { useAsync } from './ui';
import SocialLinks from './SocialLinks';

/** "R3" → "Room 3" */
export const roomLabel = (r) => `Room ${r.code.replace(/^R/i, '')}`;

/** Public business settings (contact, fees). Shared by the guest pages. */
const DEFAULT_PIN = '13.629411214580783,123.19050026930908';

/** The hometel's exact map pin as "lat,lng" (falls back to the built-in pin). */
export function mapPin(s) {
  const m = String(s.map_location || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  return m ? `${m[1]},${m[2]}` : DEFAULT_PIN;
}

/** Google Maps link that drops a pin on the hometel. */
export function mapsUrl(s) {
  return `https://www.google.com/maps/search/?api=1&query=${mapPin(s)}`;
}

/** Google Maps directions from the guest's current location to the hometel. */
export function directionsUrl(s) {
  return `https://www.google.com/maps/dir/?api=1&destination=${mapPin(s)}`;
}

/** Small embedded map centred on the pin (no API key needed). */
export function mapEmbedUrl(s) {
  return `https://maps.google.com/maps?q=${mapPin(s)}&z=17&output=embed`;
}

export function useGuestSettings() {
  const { data } = useAsync(() => api('/public/settings'), []);
  return data || {};
}

const INCLUSIONS = [
  { icon: Wifi, label: 'Free Wi-Fi' },
  { icon: Tv, label: 'Smart TV with Netflix' },
  { icon: AirVent, label: 'Air conditioning' },
  { icon: Droplets, label: 'Complete toiletries' },
  { icon: Bath, label: 'Fresh towels & linens' },
  { icon: Sun, label: 'Free rooftop access' },
];

/** Icons strip: what every stay includes. */
export function Inclusions() {
  return (
    <div className="incl-grid">
      {INCLUSIONS.map(({ icon: Icon, label }) => (
        <div key={label} className="incl">
          <span className="incl-icon"><Icon size={20} /></span>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Extra charges + refundable security deposit. */
export function ExtraCharges({ s, compact = false }) {
  const rows = [
    { icon: UserPlus, label: 'Extra person (no beddings)', price: s.extra_pax_fee || 150, unit: 'per person, whole stay' },
    { icon: BedDouble, label: 'Extra full set: bed, pillow & blanket', price: s.extra_bedding_fee || 280, unit: 'per set, whole stay' },
    { icon: Clock, label: 'Extension', price: s.extension_hour_fee || 150, unit: 'per hour' },
    { icon: PawPrint, label: 'Small pet', price: s.pet_fee || 150, unit: 'per pet, whole stay' },
  ];
  return (
    <div className={`charges ${compact ? 'compact' : ''}`}>
      <ul className="charges-list">
        {rows.map(({ icon: Icon, label, price, unit }) => (
          <li key={label}>
            <Icon size={16} />
            <span className="charges-label">{label}</span>
            <span className="charges-price">{money(price)} <small>{unit}</small></span>
          </li>
        ))}
      </ul>
      <div className="deposit-note">
        <ShieldCheck size={18} />
        <div>
          <b>{money(s.security_deposit || 200)} security deposit</b>
          <div className="small">Refundable upon check-out.</div>
        </div>
      </div>
    </div>
  );
}

/** Phone, TikTok and address, each as a tappable link. */
export function ContactList({ s }) {
  const phone = s.contact_phone || '0994 415 9007 (DITO)';
  const digits = phone.replace(/[^\d+]/g, '');
  const address = s.address || '42 Peñafrancia Ave., Naga City 4400';
  return (
    <ul className="contact-list">
      <li><Phone size={16} /><a href={`tel:${digits}`}>{phone}</a></li>
      <li><MapPin size={16} /><a href={mapsUrl(s)} target="_blank" rel="noreferrer">{address}</a></li>
      <li><PawPrint size={16} /><span>Small pets welcome</span></li>
      <li className="contact-follow"><span className="muted small">Follow us</span><SocialLinks s={s} /></li>
    </ul>
  );
}
