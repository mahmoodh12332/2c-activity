import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

/** Only signed-in admins get into the panel. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  if (!auth.user()) return router.parseUrl('/login');
  if (!auth.isAdmin()) return router.parseUrl('/not-admin');
  return true;
};

/** The login page redirects signed-in admins straight to the panel. */
export const loginGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  if (auth.user() && auth.isAdmin()) return router.parseUrl('/');
  return true;
};
