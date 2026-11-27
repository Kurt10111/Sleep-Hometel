import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { fmtShort, money } from '../format';
import { Button, Card, Chips, Empty, ErrorBox, Input, Loading, Muted, PaymentBadge, Row, StatusBadge, useAsync } from '../components/ui';

const FILTERS = [
  { value: 'pending,confirmed,checked_in', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'checked_in', label: 'In-house' },
  { value: 'checked_out', label: 'Completed' },
  { value: 'cancelled,no_show', label: 'Cancelled' },
  { value: '', label: 'All' },
];

export default function BookingsScreen({ navigation }) {
  const { can } = useAuth();
  const [status, setStatus] = useState(FILTERS[0].value);
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useAsync(() => api('/bookings', { query: { status, q, limit: 50 } }), [status, q]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <View style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Row>
          <Input placeholder="Search guest or reference" value={q} onChangeText={setQ} style={{ flex: 1 }} autoCorrect={false} />
          {can('bookings.create') && <Button title="New" icon="add" onPress={() => navigation.navigate('BookingForm')} />}
        </Row>
        <Chips options={FILTERS} value={status} onChange={setStatus} />
      </View>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <FlatList
          data={data?.data || []}
          keyExtractor={(b) => String(b.id)}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          onRefresh={reload}
          refreshing={loading && !!data}
          ListEmptyComponent={<Empty title="No bookings">{can('bookings.view_all') ? 'Try another filter.' : 'Bookings you create will appear here.'}</Empty>}
          renderItem={({ item: b }) => (
            <Card onPress={() => navigation.navigate('BookingDetail', { id: b.id })} style={{ gap: 8 }}>
              <Row>
                <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }} numberOfLines={1}>{b.guest_name}</Text>
                <Text style={{ fontWeight: '700', color: colors.ink900 }}>{money(b.total_amount)}</Text>
              </Row>
              <Muted>{b.reference} · {b.room_code} · {fmtShort(b.check_in)} → {fmtShort(b.check_out)} ({b.nights}n)</Muted>
              <Row>
                <StatusBadge status={b.status} />
                <PaymentBadge status={b.payment_status} />
                {b.agent_name && can('bookings.view_all') && <Muted style={{ fontSize: 12 }}>via {b.agent_name}</Muted>}
              </Row>
            </Card>
          )}
        />
      )}
    </View>
  );
}
