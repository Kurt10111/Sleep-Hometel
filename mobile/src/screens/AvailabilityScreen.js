import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { addDays, dow, fmtShort, money, todayStr } from '../format';
import { Button, Card, ErrorBox, Loading, Muted, Row, Screen, useAsync } from '../components/ui';

const DAYS = 14;
const CELL = 34;
const STATUS_COLOR = { pending: '#f3b54a', confirmed: colors.purple700, checked_in: colors.green, checked_out: '#a1a6b8' };

/** Which booking (if any) holds the room on the night of `date`. */
const nightOwner = (bookings, date) =>
  bookings.find((b) => b.check_in.slice(0, 10) <= date && b.check_out.slice(0, 10) > date);

export default function AvailabilityScreen({ navigation }) {
  const { can, user } = useAuth();
  const [from, setFrom] = useState(todayStr());
  const { data, loading, error, reload } = useAsync(() => api('/rooms/availability', { query: { from, days: DAYS } }), [from]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(from, i));

  const tap = (room, date, owner) => {
    if (owner) {
      if (can('bookings.view_all') || owner.booked_by_user_id === user.id) navigation.navigate('BookingDetail', { id: owner.id });
      return;
    }
    if (can('bookings.create') && room.status === 'available' && date >= todayStr()) navigation.navigate('BookingForm', { roomId: room.id, date });
  };

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <Row>
        <Button small variant="secondary" icon="chevron-back" title="" onPress={() => setFrom(addDays(from, -7))} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ fontWeight: '700', color: colors.ink900 }}>{fmtShort(from)} – {fmtShort(addDays(from, DAYS - 1))}</Text>
          <Pressable onPress={() => setFrom(todayStr())}><Text style={{ color: colors.purple600, fontSize: 12, fontWeight: '600' }}>Jump to today</Text></Pressable>
        </View>
        <Button small variant="secondary" icon="chevron-forward" title="" onPress={() => setFrom(addDays(from, 7))} />
      </Row>
      <Row style={{ flexWrap: 'wrap', gap: 12 }}>
        {[['Open', colors.white], ['Pending', STATUS_COLOR.pending], ['Confirmed', STATUS_COLOR.confirmed], ['In-house', STATUS_COLOR.checked_in]].map(([l, c]) => (
          <Row key={l} style={{ gap: 4 }}><View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c, borderWidth: 1, borderColor: colors.borderStrong }} /><Muted style={{ fontSize: 12 }}>{l}</Muted></Row>
        ))}
      </Row>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data?.rooms.map((room) => {
        const bookings = data.bookings.filter((b) => b.room_id === room.id && b.status !== 'checked_out');
        const freeNights = dates.filter((d) => !nightOwner(bookings, d)).length;
        return (
          <Card key={room.id} style={{ gap: 10, padding: 14 }}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{room.code} · {room.name}</Text>
                <Muted>{money(room.rate_per_night)}/night · {room.status !== 'available' ? room.status : `${freeNights} of ${DAYS} nights open`}</Muted>
              </View>
            </Row>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 3 }}>
                {dates.map((d) => {
                  const owner = nightOwner(bookings, d);
                  const blocked = room.status !== 'available';
                  return (
                    <Pressable key={d} onPress={() => tap(room, d, owner)} style={{ alignItems: 'center', width: CELL }}>
                      <Text style={{ fontSize: 10, color: d === todayStr() ? colors.purple700 : colors.muted, fontWeight: d === todayStr() ? '700' : '400' }}>{dow(d).slice(0, 2)}</Text>
                      <View style={{ width: CELL, height: CELL, borderRadius: 7, marginTop: 2, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: owner ? STATUS_COLOR[owner.status] : blocked ? colors.grayBg : colors.white,
                        borderWidth: 1, borderColor: owner ? 'transparent' : colors.border }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: owner && owner.status !== 'pending' ? '#fff' : colors.text2 }}>{Number(d.slice(8))}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </Card>
        );
      })}
      {can('bookings.create') && <Muted style={{ textAlign: 'center' }}>Tap an open day to start a booking for that room.</Muted>}
    </Screen>
  );
}
