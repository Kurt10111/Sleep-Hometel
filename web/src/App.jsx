import { Navigate, Route, Routes } from 'react-router-dom';
import {
  BedDouble, CalendarCheck, CalendarHeart, CalendarRange, HandCoins, Inbox, LayoutDashboard, Receipt,
  Settings as SettingsIcon, ShieldCheck, TrendingUp, Users as UsersIcon,
} from 'lucide-react';
import { RequireAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Showcase from './pages/Showcase';
import RoomPage from './pages/RoomPage';
import BookingWizard from './pages/BookingWizard';
import AskPage from './pages/AskPage';
import Dashboard from './pages/Dashboard';
import Bookings from './pages/Bookings';
import Availability from './pages/Availability';
import Rooms from './pages/Rooms';
import Expenses from './pages/Expenses';
import Commissions from './pages/Commissions';
import Rates from './pages/Rates';
import Reports from './pages/Reports';
import Inquiries from './pages/Inquiries';
import Users from './pages/Users';
import Settings from './pages/Settings';
import AuditLog from './pages/AuditLog';

/** Single source of truth for staff navigation and route guards. */
export const NAV = [
  { path: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, element: <Dashboard />, perms: ['dashboard.view'] },
  { path: 'bookings', label: 'Bookings', icon: CalendarCheck, element: <Bookings />, perms: ['bookings.view_all', 'bookings.view_own'] },
  { path: 'availability', label: 'Availability', icon: CalendarRange, element: <Availability />, perms: ['rooms.view'] },
  { path: 'inquiries', label: 'Inquiries', icon: Inbox, element: <Inquiries />, perms: ['inquiries.manage'] },
  { section: 'Finance' },
  { path: 'reports', label: 'Sales Report', icon: TrendingUp, element: <Reports />, perms: ['reports.view'] },
  { path: 'expenses', label: 'Expenses', icon: Receipt, element: <Expenses />, perms: ['expenses.view'] },
  { path: 'commissions', label: 'Commissions', icon: HandCoins, element: <Commissions />, perms: ['commissions.manage', 'reports.view'] },
  { path: 'rates', label: 'Holiday rates', icon: CalendarHeart, element: <Rates />, perms: ['rates.request', 'rates.approve'], badge: 'rates' },
  { section: 'System' },
  { path: 'rooms', label: 'Rooms & Rates', icon: BedDouble, element: <Rooms />, perms: ['rooms.manage'] },
  { path: 'users', label: 'Users & Roles', icon: UsersIcon, element: <Users />, perms: ['users.manage', 'users.view'] },
  { path: 'settings', label: 'Settings', icon: SettingsIcon, element: <Settings />, perms: ['settings.manage'] },
  { path: 'audit', label: 'Audit Log', icon: ShieldCheck, element: <AuditLog />, perms: ['audit.view'] },
];

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Showcase />} />
      <Route path="/rooms" element={<Showcase />} />
      <Route path="/rooms/:id" element={<RoomPage />} />
      <Route path="/book" element={<BookingWizard />} />
      <Route path="/ask" element={<AskPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/app" element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        {NAV.filter((n) => n.path).map((n) => (
          <Route key={n.path} path={n.path} element={<RequireAuth perms={n.perms}>{n.element}</RequireAuth>} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
