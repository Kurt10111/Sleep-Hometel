import { useLayoutEffect, useState } from 'react';
import { api } from '../api';
import { EXPENSE_CATS, todayStr } from '../format';
import { Button, Chips, DateStepper, ErrorBox, Input, Screen } from '../components/ui';

const SUBS = {
  general: ['Laundry', 'Metro', 'Door accessories', 'Cleaning supplies'],
  food: ['Snack', 'Lunch', 'Water'],
  utilities: ['Electricity', 'Water', 'Internet', 'LPG'],
  salary: ['Wages', 'Allowance'],
  agent_commission: ['Commission release'],
};
const METHODS = { cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank', card: 'Card', check: 'Check' };

export default function ExpenseFormScreen({ navigation, route }) {
  const existing = route.params?.expense;
  useLayoutEffect(() => { navigation.setOptions({ title: existing ? 'Edit expense' : 'Log expense' }); }, [navigation, existing]);
  const [f, setF] = useState({
    category: existing?.category_code || 'general',
    subcategory: existing?.subcategory || '',
    expense_date: existing?.expense_date || todayStr(),
    amount: existing ? String(existing.amount) : '',
    payment_method: existing?.payment_method || 'cash',
    payee: existing?.payee || '',
    receipt_ref: existing?.receipt_ref || '',
    notes: existing?.notes || '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { ...f, amount: Number(f.amount) };
      if (existing) await api(`/expenses/${existing.id}`, { method: 'PATCH', body });
      else await api('/expenses', { method: 'POST', body });
      navigation.goBack();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Chips options={Object.entries(EXPENSE_CATS).map(([value, c]) => ({ value, label: c.label }))} value={f.category} onChange={(v) => setF((s) => ({ ...s, category: v, subcategory: '' }))} />
      {SUBS[f.category].length > 0 && (
        <Chips options={SUBS[f.category].map((x) => ({ value: x, label: x }))} value={f.subcategory} onChange={set('subcategory')} />
      )}
      <Input label="Amount (₱)" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" style={{ fontSize: 22, fontWeight: '700', height: 56 }} />
      <DateStepper label="Date" value={f.expense_date} onChange={set('expense_date')} />
      <Chips options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))} value={f.payment_method} onChange={set('payment_method')} />
      <Input label="Payee" value={f.payee} onChangeText={set('payee')} />
      <Input label="Receipt / OR number" value={f.receipt_ref} onChangeText={set('receipt_ref')} />
      <Input label="Notes" value={f.notes} onChangeText={set('notes')} multiline />
      <ErrorBox error={error} />
      <Button title="Save expense" icon="checkmark" onPress={save} loading={busy} disabled={!(Number(f.amount) > 0)} />
    </Screen>
  );
}
