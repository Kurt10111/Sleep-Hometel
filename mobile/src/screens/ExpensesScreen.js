import { useCallback, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { EXPENSE_CATS, fmtShort, money, todayStr } from '../format';
import { Button, Card, Chips, Empty, ErrorBox, Loading, Muted, Row, Stat, useAsync } from '../components/ui';

const monthStart = () => `${todayStr().slice(0, 7)}-01`;
const CATS = [{ value: '', label: 'All' }, ...Object.entries(EXPENSE_CATS).map(([value, c]) => ({ value, label: c.label }))];

export default function ExpensesScreen({ navigation }) {
  const { can } = useAuth();
  const [category, setCategory] = useState('');
  const query = { from: monthStart(), to: todayStr(), category, limit: 100 };
  const list = useAsync(() => api('/expenses', { query }), [category]);
  const summary = useAsync(() => api('/expenses/summary', { query: { from: query.from, to: query.to } }), []);
  const reload = useCallback(() => { list.reload(); summary.reload(); }, [list.reload, summary.reload]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const remove = (x) => Alert.alert('Delete expense?', `${money(x.amount)} · ${x.category_name}\nThis cannot be undone.`, [
    { text: 'Cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await api(`/expenses/${x.id}`, { method: 'DELETE' }); reload(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);

  const total = summary.data?.total || 0;
  return (
    <FlatList
      style={{ backgroundColor: colors.white }}
      data={list.data?.data || []}
      keyExtractor={(x) => String(x.id)}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      refreshing={list.loading && !!list.data}
      onRefresh={reload}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          <Stat label="This month" value={money(total)} sub={`${fmtShort(query.from)} – ${fmtShort(query.to)}`} />
          <View style={{ gap: 6 }}>
            {(summary.data?.byCategory || []).filter((c) => Number(c.total) > 0).map((c) => (
              <View key={c.code} style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}><Muted>{EXPENSE_CATS[c.code]?.label}</Muted><Text style={{ fontWeight: '600' }}>{money(c.total)}</Text></Row>
                <View style={{ height: 6, backgroundColor: colors.purple100, borderRadius: 3 }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${total ? (c.total / total) * 100 : 0}%`, backgroundColor: EXPENSE_CATS[c.code]?.color }} />
                </View>
              </View>
            ))}
          </View>
          {can('expenses.manage') && <Button title="Log expense" icon="add" onPress={() => navigation.navigate('ExpenseForm')} />}
          <Chips options={CATS} value={category} onChange={setCategory} />
          <ErrorBox error={list.error} />
          {list.loading && !list.data && <Loading />}
        </View>
      }
      ListEmptyComponent={!list.loading && <Empty title="No expenses this month" />}
      renderItem={({ item: x }) => (
        <Card onPress={can('expenses.manage') ? () => navigation.navigate('ExpenseForm', { expense: x }) : undefined}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
          <View style={{ width: 6, alignSelf: 'stretch', borderRadius: 3, backgroundColor: EXPENSE_CATS[x.category_code]?.color }} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: '600', color: colors.text }}>{x.subcategory || x.category_name}</Text>
            <Muted>{fmtShort(x.expense_date)} · {x.payee || x.category_name}{x.receipt_ref ? ` · ${x.receipt_ref}` : ''}</Muted>
          </View>
          <Text style={{ fontWeight: '700', color: colors.ink900 }}>{money(x.amount)}</Text>
          {can('expenses.manage') && <Button small variant="ghost" icon="trash-outline" title="" onPress={() => remove(x)} />}
        </Card>
      )}
    />
  );
}
