import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { fmtDate, fmtTime, METHODS, money } from '../format';
import { Button, Card, Chips, Divider, ErrorBox, H1, H2, Input, Loading, Muted, Notice, PaymentBadge, Row, Screen, StatusBadge, useAsync } from '../components/ui';

const NEXT = { pending: ['confirmed', 'cancelled'], confirmed: ['checked_in', 'no_show', 'cancelled'], checked_in: ['checked_out'] };
const LABEL = { confirmed: 'Confirm', cancelled: 'Cancel', checked_in: 'Check in', checked_out: 'Check out', no_show: 'No-show' };
const ICON = { confirmed: 'checkmark-circle-outline', cancelled: 'close-circle-outline', checked_in: 'log-in-outline', checked_out: 'log-out-outline', no_show: 'alert-circle-outline' };

export default function BookingDetailScreen({ route }) {
  const { id, created } = route.params;
  const { can } = useAuth();
  const { data: b, loading, error, reload } = useAsync(() => api(`/bookings/${id}`), [id]);
  const [actionError, setActionError] = useState(null);
  const [pay, setPay] = useState({ amount: '', method: 'cash' });
  const [busy, setBusy] = useState(null);

  if (loading && !b) return <Loading />;
  if (!b) return <Screen><ErrorBox error={error} /></Screen>;

  const doStatus = (status) => {
    const run = async () => {
      setBusy(status);
      setActionError(null);
      try { await api(`/bookings/${id}/status`, { method: 'POST', body: { status } }); reload(); } catch (e) { setActionError(e); } finally { setBusy(null); }
    };
    if (status === 'cancelled' || status === 'no_show') {
      Alert.alert(`${LABEL[status]} this booking?`, 'The room will be released for these dates.', [{ text: 'Keep' }, { text: LABEL[status], style: 'destructive', onPress: run }]);
    } else run();
  };

  const addPayment = async () => {
    setBusy('pay');
    setActionError(null);
    try {
      await api(`/bookings/${id}/payments`, { method: 'POST', body: { amount: Number(pay.amount), method: pay.method } });
      setPay({ amount: '', method: 'cash' });
      reload();
    } catch (e) { setActionError(e); } finally { setBusy(null); }
  };

  const actions = (NEXT[b.status] || []).filter((s) => can('bookings.approve') ||
    (s === 'cancelled' && (can('bookings.cancel') || (can('bookings.cancel_own') && b.status === 'pending'))));
  const balance = b.total_amount - b.amount_paid;

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      {created && <Notice tone="green">Booking {b.reference} saved. The room is now blocked for these dates.</Notice>}
      <View style={{ gap: 6 }}>
        <Muted>{b.reference}</Muted>
        <H1>{b.guest_name}</H1>
        <Row><StatusBadge status={b.status} /><PaymentBadge status={b.payment_status} /></Row>
      </View>

      <Card style={{ gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Room</Muted><Text style={{ fontWeight: '600' }}>{b.room_code} · {b.room_name}</Text></Row>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}><Muted>Check-in</Muted><Text>{fmtDate(b.check_in)} · {fmtTime(b.check_in)}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Check-out</Muted><Text>{fmtDate(b.check_out)} · {fmtTime(b.check_out)}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Stay</Muted><Text>{b.nights} night(s) · {b.guests_count} guest(s)</Text></Row>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}><Muted>Contact</Muted><Text>{b.guest_phone || b.guest_email || '—'}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Booked by</Muted><Text>{b.booked_by_name || '—'}</Text></Row>
        {b.agent_name && <Row style={{ justifyContent: 'space-between' }}><Muted>Agent</Muted><Text>{b.agent_name}</Text></Row>}
        {b.notes ? <Muted style={{ marginTop: 4 }}>“{b.notes}”</Muted> : null}
      </Card>

      <Card style={{ gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}><H2>Payments</H2><Text style={{ fontWeight: '700', fontSize: 16 }}>{money(b.total_amount)}</Text></Row>
        {b.payments.map((p) => (
          <Row key={p.id} style={{ justifyContent: 'space-between' }}>
            <Muted>{fmtDate(p.paid_at)} · {METHODS[p.method] || p.method} · {p.kind.replace('_', ' ')}</Muted>
            <Text style={{ fontWeight: '600' }}>{money(p.amount)}</Text>
          </Row>
        ))}
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted>Balance</Muted>
          <Text style={{ fontWeight: '700', color: balance > 0 ? colors.red : colors.green }}>{money(balance)}</Text>
        </Row>
        {can('payments.record') && !['cancelled', 'no_show'].includes(b.status) && balance !== 0 && (
          <View style={{ gap: 10, marginTop: 4 }}>
            <Row>
              <Input value={pay.amount} onChangeText={(v) => setPay({ ...pay, amount: v })} placeholder={balance.toFixed(2)} keyboardType="decimal-pad" style={{ flex: 1 }} />
              <Button title="Add" onPress={addPayment} loading={busy === 'pay'} disabled={!Number(pay.amount)} />
            </Row>
            <Chips options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))} value={pay.method} onChange={(m) => setPay({ ...pay, method: m })} />
          </View>
        )}
      </Card>

      <ErrorBox error={actionError} />
      {actions.length > 0 && (
        <View style={{ gap: 10 }}>
          {actions.map((s) => (
            <Button key={s} title={LABEL[s]} icon={ICON[s]} loading={busy === s}
              variant={s === 'cancelled' || s === 'no_show' ? 'danger' : 'primary'} onPress={() => doStatus(s)} />
          ))}
        </View>
      )}
    </Screen>
  );
}
