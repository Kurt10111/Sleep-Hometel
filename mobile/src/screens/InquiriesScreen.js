import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api, errorText } from '../api';
import { colors } from '../theme';
import { fmtShort } from '../format';
import { Badge, Button, Card, Chips, Empty, ErrorBox, Loading, Muted, Row, Screen, useAsync } from '../components/ui';

const TONE = { new: 'purple', contacted: 'amber', converted: 'green', declined: 'gray' };

export default function InquiriesScreen({ navigation }) {
  const [status, setStatus] = useState('new');
  const { data, loading, error, reload } = useAsync(() => api('/inquiries', { query: { status } }), [status]);
  const [busy, setBusy] = useState(null);

  const act = async (i, fn) => {
    setBusy(i.id);
    try { await fn(); reload(); } catch (e) { Alert.alert('Could not complete', errorText(e)); } finally { setBusy(null); }
  };
  const convert = (i) => Alert.alert('Create booking?', `${i.guest_name} · ${i.room_code || 'no room'}\n${fmtShort(i.check_in)} → ${fmtShort(i.check_out)}`, [
    { text: 'Cancel' },
    { text: 'Confirm booking', onPress: () => act(i, async () => {
      const b = await api(`/inquiries/${i.id}/convert`, { method: 'POST', body: { status: 'confirmed' } });
      navigation.navigate('BookingDetail', { id: b.id, created: true });
    }) },
  ]);

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <Chips options={['new', 'contacted', 'converted', 'declined', ''].map((v) => ({ value: v, label: v ? v[0].toUpperCase() + v.slice(1) : 'All' }))} value={status} onChange={setStatus} />
      <ErrorBox error={error} />
      {loading && !data && <Loading />}
      {data?.length === 0 && <Empty title="No inquiries" />}
      {data?.map((i) => (
        <Card key={i.id} style={{ gap: 8 }}>
          <Row>
            <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>{i.guest_name}</Text>
            <Badge tone={TONE[i.status]}>{i.status}</Badge>
          </Row>
          <Muted>{i.room_code ? `${i.room_code} · ${i.room_name}` : 'Any room'} · {fmtShort(i.check_in)} → {fmtShort(i.check_out)} · {i.guests_count} guest(s)</Muted>
          <Muted>{i.guest_email}{i.guest_phone ? ` · ${i.guest_phone}` : ''}</Muted>
          {i.notes ? <Text style={{ color: colors.text2 }}>“{i.notes}”</Text> : null}
          {i.room_available === false && <Badge tone="red">Requested room is now taken</Badge>}
          {['new', 'contacted'].includes(i.status) && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Button small variant="secondary" title="Decline" disabled={busy === i.id}
                onPress={() => act(i, () => api(`/inquiries/${i.id}`, { method: 'PATCH', body: { status: 'declined' } }))} />
              {i.status === 'new' && <Button small variant="secondary" title="Contacted" disabled={busy === i.id}
                onPress={() => act(i, () => api(`/inquiries/${i.id}`, { method: 'PATCH', body: { status: 'contacted' } }))} />}
              <Button small title="Book" icon="checkmark" style={{ flex: 1 }} loading={busy === i.id}
                disabled={!i.room_id || i.room_available === false} onPress={() => convert(i)} />
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}
