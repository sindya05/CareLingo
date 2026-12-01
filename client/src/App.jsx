import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import Splash from './pages/Splash';
import LanguageSelect from './pages/LanguageSelect';
import Login from './pages/Login';
import AppShell from './components/AppShell';

import PatientHome from './pages/patient/PatientHome';
import ReceptionistPage from './pages/patient/ReceptionistPage';
import BookingPage from './pages/patient/BookingPage';
import QueuePage from './pages/patient/QueuePage';
import ScannerPage from './pages/patient/ScannerPage';
import NavigatorPage from './pages/patient/NavigatorPage';
import AppointmentsPage from './pages/patient/AppointmentsPage';
import NotificationsPage from './pages/patient/NotificationsPage';
import ProfilePage from './pages/patient/ProfilePage';
import FamilyBridgePage from './pages/patient/FamilyBridgePage';
import HelpPage from './pages/patient/HelpPage';

import FamilyDashboard from './pages/family/FamilyDashboard';
import FamilyPatients from './pages/family/FamilyPatients';
import FamilyAppointments from './pages/family/FamilyAppointments';
import FamilyNotifications from './pages/family/FamilyNotifications';
import FamilyPermissions from './pages/family/FamilyPermissions';

import AdminLayout from './pages/admin/AdminLayout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminPatients from './pages/admin/AdminPatients';
import AdminDoctors from './pages/admin/AdminDoctors';
import AdminAppointments from './pages/admin/AdminAppointments';
import AdminQueue from './pages/admin/AdminQueue';
import AdminSchedules from './pages/admin/AdminSchedules';
import AdminMaps from './pages/admin/AdminMaps';
import AdminReports from './pages/admin/AdminReports';
import AdminSettings from './pages/admin/AdminSettings';

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <Routes>
          {/* Onboarding */}
          <Route path="/" element={<Splash />} />
          <Route path="/language" element={<LanguageSelect />} />
          <Route path="/login" element={<Login />} />

          {/* Patient portal */}
          <Route path="/app/*" element={<AppShell portal="patient"><PatientHome /></AppShell>} />
          <Route path="/app/receptionist" element={<AppShell portal="patient"><ReceptionistPage /></AppShell>} />
          <Route path="/app/book" element={<AppShell portal="patient"><BookingPage /></AppShell>} />
          <Route path="/app/queue" element={<AppShell portal="patient"><QueuePage /></AppShell>} />
          <Route path="/app/scan" element={<AppShell portal="patient"><ScannerPage /></AppShell>} />
          <Route path="/app/navigator" element={<AppShell portal="patient"><NavigatorPage /></AppShell>} />
          <Route path="/app/appointments" element={<AppShell portal="patient"><AppointmentsPage /></AppShell>} />
          <Route path="/app/notifications" element={<AppShell portal="patient"><NotificationsPage /></AppShell>} />
          <Route path="/app/profile" element={<AppShell portal="patient"><ProfilePage /></AppShell>} />
          <Route path="/app/family" element={<AppShell portal="patient"><FamilyBridgePage /></AppShell>} />
          <Route path="/app/help" element={<AppShell portal="patient"><HelpPage /></AppShell>} />

          {/* Family portal */}
          <Route path="/family" element={<AppShell portal="family"><FamilyDashboard /></AppShell>} />
          <Route path="/family/patients" element={<AppShell portal="family"><FamilyPatients /></AppShell>} />
          <Route path="/family/appointments" element={<AppShell portal="family"><FamilyAppointments /></AppShell>} />
          <Route path="/family/notifications" element={<AppShell portal="family"><FamilyNotifications /></AppShell>} />
          <Route path="/family/permissions" element={<AppShell portal="family"><FamilyPermissions /></AppShell>} />

          {/* Clinic administration portal */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="patients" element={<AdminPatients />} />
            <Route path="doctors" element={<AdminDoctors />} />
            <Route path="appointments" element={<AdminAppointments />} />
            <Route path="queue" element={<AdminQueue />} />
            <Route path="schedules" element={<AdminSchedules />} />
            <Route path="maps" element={<AdminMaps />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </AppProvider>
  );
}
