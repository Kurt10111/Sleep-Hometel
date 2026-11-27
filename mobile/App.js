import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider, useAuth } from './src/auth';
import { colors } from './src/theme';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import BookingsScreen from './src/screens/BookingsScreen';
import BookingFormScreen from './src/screens/BookingFormScreen';
import BookingDetailScreen from './src/screens/BookingDetailScreen';
import AvailabilityScreen from './src/screens/AvailabilityScreen';
import ExpensesScreen from './src/screens/ExpensesScreen';
import ExpenseFormScreen from './src/screens/ExpenseFormScreen';
import SalesScreen from './src/screens/SalesScreen';
import InquiriesScreen from './src/screens/InquiriesScreen';
import PublicRoomsScreen from './src/screens/PublicRoomsScreen';
import RoomDetailScreen from './src/screens/RoomDetailScreen';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.purple700, background: colors.white, card: colors.white, text: colors.ink900, border: colors.border } };
const headerStyle = { headerStyle: { backgroundColor: colors.white }, headerTintColor: colors.ink900, headerTitleStyle: { fontWeight: '700' }, headerShadowVisible: false };

/** Tabs are filtered by the signed-in user's permissions (same rules as the API). */
const TAB_DEFS = [
  { name: 'Home', component: HomeScreen, icon: 'home', perms: ['dashboard.view'] },
  { name: 'Bookings', component: BookingsScreen, icon: 'calendar', perms: ['bookings.view_all', 'bookings.view_own'] },
  { name: 'Availability', component: AvailabilityScreen, icon: 'grid', perms: ['rooms.view'] },
  { name: 'Expenses', component: ExpensesScreen, icon: 'receipt', perms: ['expenses.view'] },
  { name: 'Sales', component: SalesScreen, icon: 'trending-up', perms: ['reports.view'] },
];

function StaffTabs() {
  const { can } = useAuth();
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        ...headerStyle,
        tabBarActiveTintColor: colors.purple700,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { borderTopColor: colors.border, height: 62, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarIcon: ({ color, focused }) => {
          const def = TAB_DEFS.find((t) => t.name === route.name);
          return <Ionicons name={focused ? def.icon : `${def.icon}-outline`} size={22} color={color} />;
        },
      })}
    >
      {TAB_DEFS.filter((t) => can(...t.perms)).map((t) => <Tabs.Screen key={t.name} name={t.name} component={t.component} />)}
    </Tabs.Navigator>
  );
}

function Root() {
  const { user, ready } = useAuth();
  if (!ready) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.purple600} /></View>;
  }
  return (
    <Stack.Navigator screenOptions={headerStyle}>
      {user ? (
        <>
          <Stack.Screen name="Staff" component={StaffTabs} options={{ headerShown: false }} />
          <Stack.Screen name="BookingForm" component={BookingFormScreen} options={{ title: 'New booking', presentation: 'modal' }} />
          <Stack.Screen name="BookingDetail" component={BookingDetailScreen} options={{ title: 'Booking' }} />
          <Stack.Screen name="ExpenseForm" component={ExpenseFormScreen} options={{ title: 'Log expense', presentation: 'modal' }} />
          <Stack.Screen name="Inquiries" component={InquiriesScreen} options={{ title: 'Guest inquiries' }} />
        </>
      ) : (
        <>
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        </>
      )}
      {/* Public screens work signed in or out */}
      <Stack.Screen name="PublicRooms" component={PublicRoomsScreen} options={{ title: 'Our rooms' }} />
      <Stack.Screen name="RoomDetail" component={RoomDetailScreen} options={{ title: '' }} />
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer theme={theme}>
          <StatusBar style="dark" />
          <Root />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
