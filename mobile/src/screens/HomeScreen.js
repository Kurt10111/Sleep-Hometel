import { useCallback, useLayoutEffect } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { fmtShort, money } from '../format';
import { Button, Card, Empty, ErrorBox, H1, H2, Loading, Muted, Row, Screen, Stat, StatusBadge, useAsync } from '../components/ui';

export default function HomeScreen({ navigation }) {
  const { user, can, logout } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api('/reports/overview'), []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable hitSlop={10} style={{ marginRight: 16 }} onPress={() => Alert.alert('Sign out?', '', [{ text: 'Cancel' }, { text: 'Sign out', style: 'destructive', onPress: logout }])}>
          <Ionicons name="log-out-outline" size={22} color={colors.ink800} />
        </Pressable>
      ),
    });
  }, [navigation, logout]);

  const ops = data?.operations;
  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <View>
        <H1>Hi, {user.full_name.split(' ')[0]}</H1>
        <Muted>{user.role_label} · {data?.today ? fmtShort(data.today) : ''}</Muted>
      </View>

      {can('bookings.create') && (
        <Row>
          <Button title="New booking" icon="add" onPress={() => navigation.navigate('BookingForm')} style={{ flex: 1 }} />
          <Button title="Availability" variant="secondary" icon="grid-outline" onPress={() => navigation.navigate('Availability')} style={{ flex: 1 }} />
        </Row>
      )}
      <ErrorBox error={error} />
      {loading && !data && <Loading />}

      {ops && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Stat style={{ width: '47%' }} icon="log-in-outline" label="Arrivals" value={ops.arrivals_today} sub="today" />
          <Stat style={{ width: '47%' }} icon="log-out-outline" label="Departures" value={ops.departures_today} sub="today" />
          <Stat style={{ width: '47%' }} icon="bed-outline" label="Free tonight" value={`${ops.rooms_free_tonight}/${ops.rooms_total}`} accent={colors.green} />
          <Stat style={{ width: '47%' }} icon="hourglass-outline" label="Pending" value={ops.pending} sub="to confirm" accent="#d9901a" />
        </View>
      )}

      {ops?.new_inquiries !== undefined && (
        <Card onPress={() => navigation.navigate('Inquiries')}>
          <Row>
            <Ionicons name="mail-unread-outline" size={22} color={colors.purple700} />
            <View style={{ flex: 1 }}>
              <H2>{ops.new_inquiries} new guest inquir{ops.new_inquiries === 1 ? 'y' : 'ies'}</H2>
              <Muted>Review and convert into bookings</Muted>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Row>
        </Card>
      )}

      {data?.finance && (
        <Card onPress={() => navigation.navigate('Sales')} style={{ gap: 10 }}>
          <Row><H2 style={{ flex: 1 }}>This month · {data.finance.month}</H2><Ionicons name="chevron-forward" size={18} color={colors.muted} /></Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <View><Muted>Gross</Muted><Text style={{ fontWeight: '700', fontSize: 17, color: colors.ink900 }}>{money(data.finance.gross)}</Text></View>
            <View><Muted>Expenses</Muted><Text style={{ fontWeight: '700', fontSize: 17, color: colors.red }}>{money(data.finance.expenses)}</Text></View>
            <View><Muted>Net</Muted><Text style={{ fontWeight: '700', fontSize: 17, color: colors.green }}>{money(data.finance.net)}</Text></View>
          </Row>
        </Card>
      )}

      {data?.mine && (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Stat style={{ flex: 1 }} label="My bookings" value={data.mine.bookings} sub={data.mine.month} />
          <Stat style={{ flex: 1 }} label="Est. commission" value={money(data.mine.est_commission)} sub={`${Number(data.mine.commission_rate)}% of ${money(data.mine.value)}`} accent={colors.green} />
        </View>
      )}

      <H2 style={{ marginTop: 4 }}>{data?.mine ? 'My upcoming bookings' : 'Upcoming arrivals'}</H2>
      {data?.upcoming?.length === 0 && <Empty title="Nothing upcoming" />}
      {data?.upcoming?.map((b) => (
        <Card key={b.id} onPress={() => navigation.navigate('BookingDetail', { id: b.id })}>
          <Row>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{b.guest_name}</Text>
              <Muted>{b.room_code} · {fmtShort(b.check_in)} → {fmtShort(b.check_out)}</Muted>
            </View>
            <StatusBadge status={b.status} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
