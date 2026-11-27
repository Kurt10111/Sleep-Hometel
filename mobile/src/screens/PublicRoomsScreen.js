import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, assetUrl } from '../api';
import { colors } from '../theme';
import { addDays, money, todayStr } from '../format';
import { Badge, Button, Card, Chips, DateStepper, Empty, ErrorBox, H1, Loading, Muted, Row, Screen, useAsync } from '../components/ui';

/** Public room showcase: no login needed. */
export default function PublicRoomsScreen({ navigation }) {
  const [checkIn, setCheckIn] = useState(todayStr());
  const [checkOut, setCheckOut] = useState(addDays(todayStr(), 1));
  const [guests, setGuests] = useState('');
  const [query, setQuery] = useState({});
  const { data, loading, error, reload } = useAsync(() => api('/public/rooms', { query }), [query]);
  const searched = !!query.check_in;

  const search = () => setQuery({ check_in: checkIn, check_out: checkOut, guests });
  const rooms = data ? [...data].sort((a, b) => Number(b.available !== false) - Number(a.available !== false)) : [];

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <View>
        <H1>Find your room</H1>
        <Muted>Pick dates to see what’s free, then send a request.</Muted>
      </View>
      <Card style={{ gap: 12 }}>
        <Row style={{ alignItems: 'flex-start' }}>
          <DateStepper label="Check-in" value={checkIn} min={todayStr()} onChange={(d) => { setCheckIn(d); if (checkOut <= d) setCheckOut(addDays(d, 1)); }} />
          <DateStepper label="Check-out" value={checkOut} min={addDays(checkIn, 1)} onChange={setCheckOut} />
        </Row>
        <Chips options={[{ value: '', label: 'Any guests' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} guest${n > 1 ? 's' : ''}` }))]} value={guests} onChange={setGuests} />
        <Button title="Check availability" icon="search" onPress={search} />
      </Card>
      <ErrorBox error={error} />
      {loading && !data && <Loading />}
      {data && rooms.length === 0 && <Empty title="No rooms match">Try fewer guests or other dates.</Empty>}
      {searched && data && <Muted>{rooms.filter((r) => r.available).length} of {rooms.length} rooms free for your dates</Muted>}
      {rooms.map((r) => (
        <Card key={r.id} style={{ padding: 0, overflow: 'hidden', opacity: r.available === false ? 0.6 : 1 }}
          onPress={() => navigation.navigate('RoomDetail', { id: r.id, checkIn: searched ? query.check_in : null, checkOut: searched ? query.check_out : null })}>
          <View>
            {r.images[0] ? <Image source={{ uri: assetUrl(r.images[0].url) }} style={{ width: '100%', aspectRatio: 16 / 10 }} /> : <View style={{ aspectRatio: 16 / 10, backgroundColor: colors.purple100 }} />}
            <View style={{ position: 'absolute', top: 10, left: 10 }}>
              {r.available === true && <Badge tone="green">Available</Badge>}
              {r.available === false && <Badge tone="red">Booked for your dates</Badge>}
            </View>
          </View>
          <View style={{ padding: 14, gap: 6 }}>
            <Row><Muted style={{ flex: 1 }}>{r.room_type}</Muted><Ionicons name="people-outline" size={14} color={colors.muted} /><Muted>up to {r.max_occupancy}</Muted></Row>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink900 }}>{r.name}</Text>
            <Muted numberOfLines={2}>{r.description}</Muted>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.purple700, marginTop: 4 }}>{money(r.rate_per_night)} <Text style={{ fontSize: 12, color: colors.muted, fontWeight: '500' }}>/ night</Text></Text>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
