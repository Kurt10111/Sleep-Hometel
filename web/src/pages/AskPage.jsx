import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import PublicShell from '../components/PublicShell';
import ChatBot from '../components/ChatBot';
import { ContactList, useGuestSettings } from '../components/GuestInfo';

/** "Chat with us": the FAQ chat, full size, with direct contacts below. */
export default function AskPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const s = useGuestSettings();
  const roomId = params.get('room');

  // Go back to the page the guest came from; if they opened /ask directly, go to the room or home page.
  const goBack = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(roomId ? `/rooms/${roomId}` : '/');
  };

  return (
    <PublicShell title="Chat with us">
      <div className="wizard">
        <button type="button" className="back-link back-btn" onClick={goBack}>
          <ArrowLeft size={16} /> Back
        </button>
        <ChatBot embedded roomId={roomId} />
        <div className="wizard-card stack" style={{ marginTop: 16 }}>
          <div className="divider-text">or reach us directly</div>
          <ContactList s={s} />
        </div>
      </div>
    </PublicShell>
  );
}
