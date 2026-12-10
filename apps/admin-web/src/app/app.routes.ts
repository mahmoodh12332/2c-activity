import { Routes } from '@angular/router';
import { adminGuard, loginGuard } from './core/guards';
import { LoginPage } from './pages/login.page';
import { NotAdminPage } from './pages/not-admin.page';
import { ShellComponent } from './pages/shell.component';
import { TeamPage } from './pages/team.page';
import { PersonPage } from './pages/person.page';
import { ReportsPage } from './pages/reports.page';
import { UsersPage } from './pages/users.page';
import { SettingsPage } from './pages/settings.page';
import { AlertsPage } from './pages/alerts.page';
import { AuditPage } from './pages/audit.page';
import { SessionsPage } from './pages/sessions.page';

export const routes: Routes = [
  { path: 'login', component: LoginPage, canActivate: [loginGuard], title: 'Sign in - Activity Monitor Pro' },
  { path: 'not-admin', component: NotAdminPage, title: 'Admins only - Activity Monitor Pro' },
  {
    path: '',
    component: ShellComponent,
    canActivate: [adminGuard],
    children: [
      { path: '', component: TeamPage, title: 'Team - Activity Monitor Pro' },
      { path: 'people/:uid', component: PersonPage, title: 'Person - Activity Monitor Pro' },
      { path: 'alerts', component: AlertsPage, title: 'Alerts - Activity Monitor Pro' },
      { path: 'sessions', component: SessionsPage, title: 'Sessions - Activity Monitor Pro' },
      { path: 'reports', component: ReportsPage, title: 'Reports - Activity Monitor Pro' },
      { path: 'audit', component: AuditPage, title: 'Audit log - Activity Monitor Pro' },
      { path: 'users', component: UsersPage, title: 'Users - Activity Monitor Pro' },
      { path: 'settings', component: SettingsPage, title: 'Settings - Activity Monitor Pro' },
    ],
  },
  { path: '**', redirectTo: '' },
];
