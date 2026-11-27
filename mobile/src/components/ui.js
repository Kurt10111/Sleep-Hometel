import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadow, TONES } from '../theme';
import { addDays, dow, fmtShort, isDate, PAYMENT, STATUS } from '../format';
import { errorText } from '../api';

export function Screen({ children, refreshing, onRefresh, padded = true }) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.white }}
      contentContainerStyle={padded ? { padding: 16, gap: 14, paddingBottom: 40 } : undefined}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.purple600} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

export const Card = ({ children, style, onPress }) => {
  const body = <View style={[s.card, style]}>{children}</View>;
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.85 }}>{body}</Pressable> : body;
};

export const H1 = ({ children, style }) => <Text style={[s.h1, style]}>{children}</Text>;
export const H2 = ({ children, style }) => <Text style={[s.h2, style]}>{children}</Text>;
export const Muted = ({ children, style }) => <Text style={[s.muted, style]}>{children}</Text>;

export function Badge({ tone = 'purple', children }) {
  const t = TONES[tone] || TONES.purple;
  return (
    <View style={[s.badge, { backgroundColor: t.bg }]}>
      <Text style={[s.badgeText, { color: t.fg }]}>{children}</Text>
    </View>
  );
}
export const StatusBadge = ({ status }) => <Badge tone={STATUS[status]?.tone}>{STATUS[status]?.label || status}</Badge>;
export const PaymentBadge = ({ status }) => <Badge tone={PAYMENT[status]?.tone}>{PAYMENT[status]?.label || status}</Badge>;

export function Stat({ label, value, sub, icon, accent = colors.purple600, style }) {
  return (
    <View style={[s.card, s.stat, style]}>
      <View style={[s.statBar, { backgroundColor: accent }]} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {icon && <Ionicons name={icon} size={13} color={colors.muted} />}
        <Text style={s.statLabel}>{label}</Text>
      </View>
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={s.muted}>{sub}</Text> : null}
    </View>
  );
}

export function Button({ title, onPress, variant = 'primary', icon, disabled, loading, style, small }) {
  const v = VARIANTS[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn, small && s.btnSm, { backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && { opacity: 0.5 }, pressed && { opacity: 0.85 }, style,
      ]}
    >
      {loading ? <ActivityIndicator color={v.fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={small ? 15 : 17} color={v.fg} />}
          <Text style={[s.btnText, small && { fontSize: 13 }, { color: v.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}
const VARIANTS = {
  primary: { bg: colors.purple700, fg: '#fff', border: colors.purple700 },
  secondary: { bg: colors.white, fg: colors.ink800, border: colors.borderStrong },
  danger: { bg: colors.white, fg: colors.red, border: '#f3c7c3' },
  ghost: { bg: 'transparent', fg: colors.purple700, border: 'transparent' },
};

export function Input({ label, style, ...props }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6, flex: style?.flex }}>
      {label && <Text style={s.label}>{label}</Text>}
      <TextInput
        placeholderTextColor={colors.muted}
        {...props}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={[s.input, focus && s.inputFocus, props.multiline && { height: 90, textAlignVertical: 'top', paddingTop: 10 }, style]}
      />
    </View>
  );
}

/** Date picker without native deps: step by day, or type YYYY-MM-DD. */
export function DateStepper({ label, value, onChange, min }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const step = (n) => {
    const next = addDays(value, n);
    if (!min || next >= min) onChange(next);
  };
  return (
    <View style={{ gap: 6, flex: 1 }}>
      {label && <Text style={s.label}>{label}</Text>}
      <View style={s.stepper}>
        <Pressable onPress={() => step(-1)} hitSlop={8} style={s.stepBtn}><Ionicons name="chevron-back" size={18} color={colors.purple700} /></Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <TextInput
            value={text}
            onChangeText={(t) => { setText(t); if (isDate(t) && (!min || t >= min)) onChange(t); }}
            style={s.stepText}
            maxLength={10}
            keyboardType="numbers-and-punctuation"
          />
          {isDate(value) && <Text style={[s.muted, { fontSize: 11 }]}>{dow(value)}, {fmtShort(value)}</Text>}
        </View>
        <Pressable onPress={() => step(1)} hitSlop={8} style={s.stepBtn}><Ionicons name="chevron-forward" size={18} color={colors.purple700} /></Pressable>
      </View>
    </View>
  );
}

export function Segmented({ options, value, onChange }) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.segItem, value === o.value && s.segActive]}>
          <Text style={[s.segText, value === o.value && { color: colors.purple700 }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Chips({ options, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.chip, value === o.value && s.chipActive]}>
          <Text style={[s.chipText, value === o.value && { color: '#fff' }]}>{o.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <View style={[s.alert, { backgroundColor: colors.redBg, borderColor: '#f3c7c3' }]}>
      <Text style={{ color: '#8c2219', fontWeight: '600' }}>{errorText(error)}</Text>
    </View>
  );
}
export function Notice({ tone = 'purple', children }) {
  const map = { purple: [colors.purple50, colors.purple200, colors.ink800], green: [colors.greenBg, '#b5e3cf', '#0b5c41'], red: [colors.redBg, '#f3c7c3', '#8c2219'] };
  const [bg, border, fg] = map[tone];
  return <View style={[s.alert, { backgroundColor: bg, borderColor: border }]}><Text style={{ color: fg }}>{children}</Text></View>;
}

export const Loading = () => <View style={{ padding: 40 }}><ActivityIndicator color={colors.purple600} /></View>;
export const Empty = ({ title, children }) => (
  <View style={{ padding: 32, alignItems: 'center', gap: 4 }}>
    <Text style={[s.h2, { color: colors.text2 }]}>{title}</Text>
    {children ? <Muted style={{ textAlign: 'center' }}>{children}</Muted> : null}
  </View>
);
export const Row = ({ children, style }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>;
export const Divider = () => <View style={{ height: 1, backgroundColor: colors.border }} />;

export function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useCallback(() => {
    setState((x) => ({ ...x, loading: true, error: null }));
    return fn()
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => setState({ data: null, error, loading: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}

export const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 16, ...shadow },
  h1: { fontSize: 22, fontWeight: '700', color: colors.ink900 },
  h2: { fontSize: 16, fontWeight: '600', color: colors.ink900 },
  muted: { fontSize: 13, color: colors.muted },
  label: { fontSize: 12, fontWeight: '600', color: colors.text2 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  stat: { overflow: 'hidden', gap: 4, paddingLeft: 18 },
  statBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  statLabel: { fontSize: 11, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.4 },
  statValue: { fontSize: 22, fontWeight: '700', color: colors.ink900 },
  btn: { height: 46, borderRadius: radius.sm, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  btnSm: { height: 36, paddingHorizontal: 12 },
  btnText: { fontSize: 15, fontWeight: '700' },
  input: { height: 46, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm, paddingHorizontal: 12, fontSize: 15, color: colors.text, backgroundColor: colors.white },
  inputFocus: { borderColor: colors.purple500, shadowColor: colors.purple500, shadowOpacity: 0.2, shadowRadius: 4 },
  stepper: { height: 54, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white },
  stepBtn: { width: 38, height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 15, fontWeight: '600', color: colors.text, padding: 0, textAlign: 'center' },
  seg: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 3 },
  segItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 7 },
  segActive: { backgroundColor: colors.white, ...shadow },
  segText: { fontWeight: '600', color: colors.text2, fontSize: 13 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipActive: { backgroundColor: colors.purple700, borderColor: colors.purple700 },
  chipText: { fontWeight: '600', color: colors.text2, fontSize: 13 },
  alert: { borderWidth: 1, borderRadius: radius.sm, padding: 12 },
});
