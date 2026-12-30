import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { BehaviorSubject, Observable, defer, firstValueFrom, throwError } from 'rxjs';

import { AuthenticationService } from '../services/authentication.service';
import { ToastService } from '../services/toast-service.service';
import { AuthGuard } from './auth.guard';

describe('AuthGuard with an expired token', () => {
  const run = async (renewed: boolean) => {
    const authState$ = new BehaviorSubject({ isAuthenticated: true });
    const refreshToken = jest.fn(() => defer(() => {
      authState$.next({ isAuthenticated: renewed });
      return renewed ? Promise.resolve({}) : throwError(() => new Error('refused'));
    }));
    const navigate = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthenticationService, useValue: { authState$, refreshToken, isTokenExpired: () => true, isTokenExpiringSoon: () => false } },
        { provide: Router, useValue: { navigate } },
        { provide: ToastService, useValue: { showError: jest.fn(), showWarning: jest.fn() } }
      ]
    });
    const allowed = TestBed.inject(AuthGuard).canActivate({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot);
    return { allowed: await firstValueFrom(allowed as Observable<boolean>), navigate };
  };

  it('opens the page once it is renewed', async () => {
    expect((await run(true)).allowed).toBe(true);
  });

  it('goes home when that is refused', async () => {
    const { allowed, navigate } = await run(false);
    expect(allowed).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/']);
  });
});
