import { useState } from 'react';
import { Dimensions, Image, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, assetUrl } from '../api';
import { colors } from '../theme';
import { addDays, daysBetween, fmtShort, money, todayStr } from '../format';
import { Button, Card, Chips, DateStepper, ErrorBox, H1, H2, Input, Loading, Muted, Notice, Row, Screen, useAsync } from '../components/ui';

const W = Dimensions.get('window').width;

export default function RoomDetailScreen({ route }) {
  const { id } = route.params;
  const { data: room, loading, error } = useAsync(() => api(`/public/rooms/${id}`), [id]);
  const [checkIn, setCheckIn] = useState(route.params.checkIn || todayStr());
  const [checkOut, setCheckOut] = useState(route.params.checkOut || addDays(todayStr(), 1));
  const [f, setF] = useState({ guest_name: '', guest_email: '', guest_phone: '', guests_count: '2', notes: '' });
  const [sent, setSent] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));

  if (loading) return <Loading />;
  if (!room) return <Screen><ErrorBox error={error} /></Screen>;

  // Same overlap rule as the server; the server re-checks on submit.
  const clash = room.booked.some((b) => b.check_in < `${checkOut} 12:00:00` && b.check_out > `${checkIn} 14:00:00`);
  const nights = Math.max(1, daysBetween(checkIn, checkOut));

  const submit = async () => {
    setBusy(true);
    setSubmitError(null);
    try {
      // Overnight stay: standard 2:00 PM check-in (22 h). Holds the room as a pending booking.
      const r = await api('/public/bookings', {
        method: 'POST',
        body: {
          room_id: room.id, stay_type: '22h', date: checkIn, nights,
          guests: Number(f.guests_count) || 1, guest_name: f.guest_name, guest_phone: f.guest_phone,
          guest_email: f.guest_email, notes: f.notes,
        },
      });
      setSent(`${r.message} Reference: ${r.reference}`);
    } catch (e) { setSubmitError(e); } finally { setBusy(false); }
  };

  return (
    <Screen padded={false}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
        {room.images.map((img) => <Image key={img.id} source={{ uri: assetUrl(img.url) }} style={{ width: W, height: W * 0.65 }} />)}
      </ScrollView>
      <View style={{ padding: 16, gap: 14 }}>
        <View style={{ gap: 4 }}>
          <Muted>{room.room_type} · good for {room.max_occupancy}{room.capacity > room.max_occupancy ? `, up to ${room.capacity} with extra charge` : ''}</Muted>
          <H1>{room.name}</H1>
          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.purple700 }}>{money(room.rate_per_night)} <Text style={{ fontSize: 13, color: colors.muted }}>/ 22 hrs</Text></Text>
        </View>
        <Text style={{ color: colors.text2, lineHeight: 20 }}>{room.description}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {room.amenities.map((a) => (
            <Row key={a} style={{ gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
              <Ionicons name="checkmark" size={12} color={colors.purple700} /><Text style={{ fontSize: 12, color: colors.text2 }}>{a}</Text>
            </Row>
          ))}
        </View>
        {room.booked.length > 0 && (
          <View style={{ gap: 6 }}>
            <H2>Already booked</H2>
            <Muted>{room.booked.slice(0, 10).map((b) => `${fmtShort(b.check_in)}–${fmtShort(b.check_out)}`).join('  ·  ')}</Muted>
          </View>
        )}

        {sent ? (
          <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
            <Ionicons name="checkmark-circle" size={48} color={colors.green} />
            <H2>Request sent</H2>
            <Muted style={{ textAlign: 'center' }}>{sent}</Muted>
          </Card>
        ) : (
          <Card style={{ gap: 12 }}>
            <H2>Request a reservation</H2>
            <Row style={{ alignItems: 'flex-start' }}>
              <DateStepper label="Check-in" value={checkIn} min={todayStr()} onChange={(d) => { setCheckIn(d); if (checkOut <= d) setCheckOut(addDays(d, 1)); }} />
              <DateStepper label="Check-out" value={checkOut} min={addDays(checkIn, 1)} onChange={setCheckOut} />
            </Row>
            {clash ? <Notice tone="red">Those dates overlap an existing booking. Please choose other dates.</Notice>
              : <Notice tone="green">{nights} night{nights > 1 ? 's' : ''} · estimated {money(nights * room.rate_per_night)}</Notice>}
            <Input label="Full name" value={f.guest_name} onChangeText={set('guest_name')} />
            <Input label="Email" value={f.guest_email} onChangeText={set('guest_email')} keyboardType="email-address" autoCapitalize="none" />
            <Input label="Phone" value={f.guest_phone} onChangeText={set('guest_phone')} keyboardType="phone-pad" />
            <Chips options={Array.from({ length: room.max_occupancy }, (_, i) => ({ value: String(i + 1), label: `${i + 1} guest${i ? 's' : ''}` }))} value={f.guests_count} onChange={set('guests_count')} />
            <Input label="Notes (optional)" value={f.notes} onChangeText={set('notes')} multiline />
            <ErrorBox error={submitError} />
            <Button title="Send request" icon="send" onPress={submit} loading={busy} disabled={clash || f.guest_name.trim().length < 2 || !f.guest_email.includes('@')} />
            <Muted style={{ textAlign: 'center', fontSize: 12 }}>No payment now. We confirm your room after review.</Muted>
          </Card>
        )}
      </View>
    </Screen>
  );
}
