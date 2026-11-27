import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { addDays, daysBetween, METHODS, money, todayStr } from '../format';
import { Button, Card, Chips, DateStepper, ErrorBox, H2, Input, Loading, Muted, Notice, Row, Screen, Segmented } from '../components/ui';

/**
 * Fast booking flow for agents and staff:
 *   1. pick dates -> 2. see which rooms are free -> 3. guest details -> submit.
 * The server re-validates with a row lock, so a race with another device still cannot double-book.
 */
export default function BookingFormScreen({ navigation, route }) {
  const { user, can } = useAuth();
  const start = route.params?.date || todayStr();
  const [checkIn, setCheckIn] = useState(start);
  const [checkOut, setCheckOut] = useState(addDays(start, 1));
  const [roomId, setRoomId] = useState(route.params?.roomId || null);
  const [rooms, setRooms] = useState(null);
  const [freeIds, setFreeIds] = useState(null);
  const [f, setF] = useState({ guest_name: '', guest_phone: '', guest_email: '', guests_count: '1', notes: '', amount_paid: '', payment_method: 'cash', status: 'confirmed' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const isAgent = user.role === 'agent';

  useEffect(() => { api('/rooms').then((r) => setRooms(r.filter((x) => x.status === 'available'))).catch(setError); }, []);
  useEffect(() => { if (checkOut <= checkIn) setCheckOut(addDays(checkIn, 1)); }, [checkIn, checkOut]);

  // Availability for every room for the chosen dates (one request per room, in parallel)
  useEffect(() => {
    if (!rooms) return;
    let alive = true;
    setFreeIds(null);
    Promise.all(rooms.map((r) => api('/bookings/check-availability', { query: { room_id: r.id, check_in: checkIn, check_out: checkOut } })
      .then((a) => (a.available ? r.id : null)).catch(() => null)))
      .then((ids) => alive && setFreeIds(new Set(ids.filter(Boolean))));
    return () => { alive = false; };
  }, [rooms, checkIn, checkOut]);

  const room = rooms?.find((r) => r.id === roomId);
  const nights = Math.max(1, daysBetween(checkIn, checkOut));
  const roomFree = roomId && freeIds?.has(roomId);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = {
        room_id: roomId, check_in: checkIn, check_out: checkOut,
        guest_name: f.guest_name, guest_phone: f.guest_phone || null, guest_email: f.guest_email || null,
        guests_count: Number(f.guests_count) || 1, notes: f.notes || null,
      };
      if (can('bookings.approve')) body.status = f.status;
      if (Number(f.amount_paid) > 0) { body.amount_paid = Number(f.amount_paid); body.payment_method = f.payment_method; }
      const b = await api('/bookings', { method: 'POST', body });
      navigation.replace('BookingDetail', { id: b.id, created: true });
    } catch (e) {
      setError(e);
      if (e.status === 409) setFreeIds((s) => { const n = new Set(s); n.delete(roomId); return n; });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      {isAgent && <Notice>Bookings are recorded under your name and confirmed by an admin. The room is held while pending.</Notice>}
      <H2>1 · Dates</H2>
      <Row style={{ alignItems: 'flex-start' }}>
        <DateStepper label="Check-in (2 PM)" value={checkIn} onChange={setCheckIn} min={todayStr()} />
        <DateStepper label="Check-out (12 NN)" value={checkOut} onChange={setCheckOut} min={addDays(checkIn, 1)} />
      </Row>
      <Muted>{nights} night{nights > 1 ? 's' : ''}</Muted>

      <H2>2 · Room</H2>
      {!rooms || !freeIds ? <Loading /> : (
        <View style={{ gap: 8 }}>
          {rooms.map((r) => {
            const free = freeIds.has(r.id);
            const selected = r.id === roomId;
            return (
              <Pressable key={r.id} disabled={!free} onPress={() => setRoomId(r.id)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1.5,
                  borderColor: selected ? colors.purple600 : colors.border, backgroundColor: selected ? colors.purple50 : free ? colors.white : colors.surface, opacity: free ? 1 : 0.55 }}>
                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={free ? colors.purple700 : colors.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{r.code} · {r.name}</Text>
                  <Muted>{money(r.rate_per_night)}/night · up to {r.max_occupancy} guests</Muted>
                </View>
                <Text style={{ fontWeight: '700', color: free ? colors.green : colors.red, fontSize: 12 }}>{free ? 'FREE' : 'BOOKED'}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {room && (
        <>
          <H2>3 · Guest</H2>
          <Input label="Guest name" value={f.guest_name} onChangeText={set('guest_name')} />
          <Row>
            <Input label="Phone" value={f.guest_phone} onChangeText={set('guest_phone')} keyboardType="phone-pad" style={{ flex: 1 }} />
            <Input label="Guests" value={f.guests_count} onChangeText={set('guests_count')} keyboardType="number-pad" style={{ width: 80 }} />
          </Row>
          <Input label="Email (optional)" value={f.guest_email} onChangeText={set('guest_email')} keyboardType="email-address" autoCapitalize="none" />
          <Input label="Down payment received (optional)" value={f.amount_paid} onChangeText={set('amount_paid')} keyboardType="decimal-pad" placeholder="0" />
          {Number(f.amount_paid) > 0 && (
            <Chips options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))} value={f.payment_method} onChange={set('payment_method')} />
          )}
          {can('bookings.approve') && (
            <Segmented options={[{ value: 'confirmed', label: 'Confirmed' }, { value: 'pending', label: 'Pending' }]} value={f.status} onChange={set('status')} />
          )}
          <Input label="Notes" value={f.notes} onChangeText={set('notes')} multiline />

          <Card style={{ backgroundColor: colors.purple50, borderColor: colors.purple200 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Muted>{room.code} · {nights} × {money(room.rate_per_night)}</Muted>
              <Text style={{ fontWeight: '700', fontSize: 18, color: colors.purple700 }}>{money(nights * room.rate_per_night)}</Text>
            </Row>
          </Card>
          <ErrorBox error={error} />
          <Button title={isAgent ? 'Submit booking' : 'Create booking'} icon="checkmark" onPress={submit} loading={busy}
            disabled={!roomFree || f.guest_name.trim().length < 2} />
        </>
      )}
      {!room && <ErrorBox error={error} />}
    </Screen>
  );
}
