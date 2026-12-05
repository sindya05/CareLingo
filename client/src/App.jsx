import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppShell from './components/AppShell';
import ErrorBoundary from './components/ErrorBoundary';

import Splash from './pages/Splash';
import LanguageSelect from './pages/LanguageSelect';
import Login from './pages/Login';

import PatientHome from './pages/patient/PatientHome';
import ReceptionistPage from './pages/patient/ReceptionistPage';
import BookingPage from './pages/patient/BookingPage';
import QueuePage from './pages/patient/QueuePage';
import ScannerPage from './pages/patient/ScannerPage';
import ScannedAppointmentHistory from './pages/patient/ScannedAppointmentHistory';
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

import AdminLogin from './pages/admin/AdminLogin';
import AdminLayout from './pages/admin/AdminLayout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminPatients from './pages/admin/AdminPatients';
import AdminDoctors from './pages/admin/AdminDoctors';
import AdminAppointments from './pages/admin/AdminAppointments';
import AdminQueue from './pages/admin/AdminQueue';
import AdminHumanAssistance from './pages/admin/AdminHumanAssistance';
import AdminSchedules from './pages/admin/AdminSchedules';
import AdminMaps from './pages/admin/AdminMaps';
import AdminReports from './pages/admin/AdminReports';
import AdminSettings from './pages/admin/AdminSettings';

/** Wraps patient/family portal pages in the shared shell + route guard. */
function Portal({ portal, role, children }) {
  return (
    <ProtectedRoute role={role}>
      <AppShell portal={portal}>{children}</AppShell>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <ErrorBoundary>
          <HashRouter>
            <Routes>
            {/* Public */}
            <Route path="/" element={<Splash />} />
            <Route path="/language" element={<LanguageSelect />} />
            <Route path="/login" element={<Login />} />
            <Route path="/admin/login" element={<AdminLogin />} />

            {/* Patient portal (role: patient) */}
            <Route path="/app" element={<Portal portal="patient" role="patient"><PatientHome /></Portal>} />
            <Route path="/app/receptionist" element={<Portal portal="patient" role="patient"><ReceptionistPage /></Portal>} />
            <Route path="/app/book" element={<Portal portal="patient" role="patient"><BookingPage /></Portal>} />
            <Route path="/app/queue" element={<Portal portal="patient" role="patient"><QueuePage /></Portal>} />
            <Route path="/app/scan" element={<Portal portal="patient" role="patient"><ScannerPage /></Portal>} />
            <Route path="/app/scan/history" element={<Portal portal="patient" role="patient"><ScannedAppointmentHistory /></Portal>} />
            <Route path="/app/navigator" element={<Portal portal="patient" role="patient"><NavigatorPage /></Portal>} />
            <Route path="/app/appointments" element={<Portal portal="patient" role="patient"><AppointmentsPage /></Portal>} />
            <Route path="/app/notifications" element={<Portal portal="patient" role="patient"><NotificationsPage /></Portal>} />
            <Route path="/app/profile" element={<Portal portal="patient" role="patient"><ProfilePage /></Portal>} />
            <Route path="/app/family" element={<Portal portal="patient" role="patient"><FamilyBridgePage /></Portal>} />
            <Route path="/app/help" element={<Portal portal="patient" role="patient"><HelpPage /></Portal>} />

            {/* Family portal (role: caregiver) */}
            <Route path="/family" element={<Portal portal="family" role="caregiver"><FamilyDashboard /></Portal>} />
            <Route path="/family/patients" element={<Portal portal="family" role="caregiver"><FamilyPatients /></Portal>} />
            <Route path="/family/appointments" element={<Portal portal="family" role="caregiver"><FamilyAppointments /></Portal>} />
            <Route path="/family/notifications" element={<Portal portal="family" role="caregiver"><FamilyNotifications /></Portal>} />
            <Route path="/family/permissions" element={<Portal portal="family" role="caregiver"><FamilyPermissions /></Portal>} />

            {/* Clinic administration portal (role: admin, verified via backend) */}
            <Route path="/admin" element={<ProtectedRoute role="admin"><AdminLayout /></ProtectedRoute>}>
              <Route index element={<AdminDashboard />} />
              <Route path="patients" element={<AdminPatients />} />
              <Route path="doctors" element={<AdminDoctors />} />
              <Route path="appointments" element={<AdminAppointments />} />
              <Route path="queue" element={<AdminQueue />} />
              <Route path="human-assistance" element={<AdminHumanAssistance />} />
              <Route path="schedules" element={<AdminSchedules />} />
              <Route path="maps" element={<AdminMaps />} />
              <Route path="reports" element={<AdminReports />} />
              <Route path="settings" element={<AdminSettings />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </HashRouter>
        </ErrorBoundary>
      </AppProvider>
    </AuthProvider>
  );
}
