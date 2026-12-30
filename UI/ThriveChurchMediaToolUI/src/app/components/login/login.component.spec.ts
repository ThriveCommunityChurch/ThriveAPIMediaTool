import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { AuthenticationService } from '../../services/authentication.service';
import { ThemeService } from '../../services/theme.service';
import { ToastService } from '../../services/toast-service.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  const session = { Token: 'a.b.c', RefreshToken: 'r', ExpiresAt: new Date() };
  const refused = (status: number, message: string) => throwError(() => new HttpErrorResponse({ status, error: { message } }));

  let login: jest.Mock;
  let isAuthenticated: jest.Mock;
  let router: { navigate: jest.Mock };
  let fixture: ComponentFixture<LoginComponent>;
  let authState$: BehaviorSubject<{ isAuthenticated: boolean }>;
  let component: LoginComponent;

  const text = () => (fixture.nativeElement as HTMLElement).textContent;

  /** Types a code and submits the form, as a person would. */
  const enter = (selector: string, code: string) => {
    const input = (fixture.nativeElement as HTMLElement).querySelector(selector) as HTMLInputElement;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (input.form?.querySelector('button[type=submit]') as HTMLButtonElement).click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    login = jest.fn();
    authState$ = new BehaviorSubject<{ isAuthenticated: boolean }>({ isAuthenticated: false });
    isAuthenticated = jest.fn().mockReturnValue(true);
    router = { navigate: jest.fn() };
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        { provide: AuthenticationService, useValue: { login, isAuthenticated, authState$ } },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: { showError: jest.fn() } },
        { provide: ThemeService, useValue: { resolvedTheme$: of('light') } }
      ]
    });
    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    component.loginRequest = { Username: 'someone', Password: 'a long password' };
    fixture.detectChanges();
  });

  it('leaves when another tab signs in, but not while recovery codes are shown', () => {
    login.mockReturnValueOnce(of({ ...session, RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] }));
    component.onSubmit();
    authState$.next({ isAuthenticated: true });
    expect(router.navigate).not.toHaveBeenCalled();

    component.goTo('password');
    authState$.next({ isAuthenticated: true });
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('signs in with only a password when two-factor login is off', () => {
    login.mockReturnValue(of(session));
    component.onSubmit();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('asks for a code, shows a wrong one, then signs in', () => {
    login.mockReturnValueOnce(of({ Token: null, RefreshToken: null, MfaRequired: true }));
    component.onSubmit();
    fixture.detectChanges();
    expect(text()).toContain('Code from your authenticator app');
    expect(router.navigate).not.toHaveBeenCalled();

    login.mockReturnValueOnce(refused(401, 'Wrong code'));
    enter('#code', '111111');
    expect(text()).toContain('Wrong code');
    expect(component.code.value).toBe('');

    login.mockReturnValueOnce(of(session));
    enter('#code', '222222');
    expect(login).toHaveBeenCalledWith({ Username: 'someone', Password: 'a long password', Code: '222222' });
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('sets it up when required, and shows the recovery codes before leaving', () => {
    login.mockReturnValueOnce(of({ Token: null, RefreshToken: null, MfaSetup: { Secret: 'ABCDEFGH', QrCode: 'data:image/png;base64,AA==' } }));
    component.onSubmit();
    fixture.detectChanges();
    expect(text()).toContain('ABCD EFGH');

    login.mockReturnValueOnce(of({ ...session, RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] }));
    enter('#mfa-setup-code', '123456');
    expect(login).toHaveBeenCalledWith({ Username: 'someone', Password: 'a long password', Code: '123456', MfaSetupSecret: 'ABCDEFGH' });
    expect(text()).toContain('AAAA-BBBB-CCCC-DDDD');
    expect(router.navigate).not.toHaveBeenCalled();

    component.codesSaved();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('goes back to the password when setup worked but no session was started', () => {
    login.mockReturnValueOnce(of({ Token: null, RefreshToken: null, RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] }));
    isAuthenticated.mockReturnValue(false);
    component.onSubmit();
    fixture.detectChanges();
    expect(text()).toContain('AAAA-BBBB-CCCC-DDDD');

    component.codesSaved();
    expect(component.step).toBe('password');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('keeps the step while a code is being checked', () => {
    login.mockReturnValueOnce(of({ Token: null, RefreshToken: null, MfaRequired: true }));
    component.onSubmit();
    fixture.detectChanges();

    login.mockReturnValueOnce(new Subject());
    enter('#code', '123456');
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.btn-link'));
    expect(links.map(link => link.disabled)).toEqual([true, true]);
  });
});
