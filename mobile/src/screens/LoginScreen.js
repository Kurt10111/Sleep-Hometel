import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, View, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { Button, ErrorBox, Input, Muted } from '../components/ui';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(identifier.trim(), password, remember); // navigator swaps to the role's tabs
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ backgroundColor: colors.ink900, padding: 28, paddingTop: 40, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
            <Image source={require('../../assets/logo.webp')} style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.gold500 }} />
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: '700', marginTop: 18 }}>Sleep Hometel Staff</Text>
            <Text style={{ color: colors.gold500, fontWeight: '600', marginTop: 2, letterSpacing: 1 }}>NAGA CITY</Text>
            <Text style={{ color: '#d3daf2', marginTop: 6, fontSize: 15 }}>Book guests, check rooms and log expenses on the go.</Text>
          </View>

          <View style={{ padding: 24, gap: 16 }}>
            <ErrorBox error={error} />
            <Input label="Email or username" value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} textContentType="username" />
            <View>
              <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry={!show} textContentType="password" onSubmitEditing={submit} />
              <Pressable onPress={() => setShow((v) => !v)} style={{ position: 'absolute', right: 12, bottom: 12 }} hitSlop={10}>
                <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text2 }}>Remember me</Text>
              <Switch value={remember} onValueChange={setRemember} trackColor={{ true: colors.purple600, false: colors.borderStrong }} thumbColor="#fff" />
            </View>
            <Button title="Sign in" onPress={submit} loading={busy} disabled={!identifier || !password} />
            <View style={{ alignItems: 'center', gap: 8, marginTop: 8 }}>
              <Muted>Not staff?</Muted>
              <Button title="Browse rooms as a guest" variant="secondary" icon="bed-outline" onPress={() => navigation.navigate('PublicRooms')} style={{ alignSelf: 'stretch' }} />
            </View>
            {__DEV__ && <Muted style={{ textAlign: 'center', fontSize: 12 }}>Demo: superadmin / owner / admin / agent · Password123!</Muted>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
