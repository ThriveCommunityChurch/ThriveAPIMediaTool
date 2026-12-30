import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { MfaStatus } from '../../DTO/Mfa';
import { AuthenticationService } from '../../services/authentication.service';
import { MfaService } from '../../services/mfa.service';
import { ToastService } from '../../services/toast-service.service';
import { AdminSecurityComponent } from './admin-security.component';

describe('AdminSecurityComponent', () => {
  let mfa: { getStatus: jest.Mock; createSetup: jest.Mock; disable: jest.Mock; replaceRecoveryCodes: jest.Mock; setRequired: jest.Mock };
  let enableMfa: jest.Mock;
  let fixture: ComponentFixture<AdminSecurityComponent>;

  const page = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(page().querySelectorAll('button')).find(b => b.textContent?.trim() === label);

  const show = (status: Partial<MfaStatus>) => {
    mfa.getStatus.mockReturnValue(of({
      Enabled: true, EnabledAt: '2026-01-02T00:00:00Z', RecoveryCodesLeft: 10, Required: false, CanSetRequired: true, ...status
    }));
    fixture = TestBed.createComponent(AdminSecurityComponent);
    fixture.detectChanges();
  };
  const click = (label: string) => {
    button(label)?.click();
    fixture.detectChanges();
  };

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
    mfa = { getStatus: jest.fn(), createSetup: jest.fn(), disable: jest.fn(), replaceRecoveryCodes: jest.fn(), setRequired: jest.fn() };
    enableMfa = jest.fn();
    TestBed.configureTestingModule({
      imports: [AdminSecurityComponent],
      providers: [
        { provide: MfaService, useValue: mfa },
        { provide: AuthenticationService, useValue: { enableMfa } },
        { provide: ToastService, useValue: { showSuccess: jest.fn(), showError: jest.fn() } }
      ]
    });
  });

  it('sets it up and shows the recovery codes until they are saved', () => {
    show({ Enabled: false });
    expect(button('Require it for every account')?.disabled).toBe(true);

    mfa.createSetup.mockReturnValue(of({ Secret: 'ABCDEFGH', QrCode: 'data:image/png;base64,AA==' }));
    click('Set up');
    expect(page().textContent).toContain('ABCD EFGH');

    enableMfa.mockReturnValue(of({ Token: 'a.b.c', RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] }));
    enter('#mfa-setup-code', '123456');
    expect(enableMfa).toHaveBeenCalledWith('ABCDEFGH', '123456');
    expect(page().textContent).toContain('AAAA-BBBB-CCCC-DDDD');

    click("I've saved them");
    expect(page().textContent).not.toContain('AAAA-BBBB-CCCC-DDDD');
  });

  it('never shows old settings when the reload after a change fails', () => {
    show({ Enabled: false });
    mfa.createSetup.mockReturnValue(of({ Secret: 'ABCDEFGH', QrCode: 'data:image/png;base64,AA==' }));
    click('Set up');

    enableMfa.mockReturnValue(of({ Token: 'a.b.c', RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] }));
    mfa.getStatus.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })));
    enter('#mfa-setup-code', '123456');
    expect(page().textContent).toContain('AAAA-BBBB-CCCC-DDDD');

    click("I've saved them");
    expect(button('Set up')).toBeUndefined();

    mfa.getStatus.mockReturnValue(of({ Enabled: true, EnabledAt: '2026-01-02T00:00:00Z', RecoveryCodesLeft: 10, Required: false, CanSetRequired: true }));
    click('Try again');
    expect(button('Turn off')).toBeDefined();
  });

  it('hides turning it off while it is required', () => {
    show({ Required: true });
    expect(button('Turn off')).toBeUndefined();
    expect(button('Make it optional')).toBeDefined();
  });

  it('hides the setting for every account from people who may not change it', () => {
    show({ CanSetRequired: false });
    expect(button('Require it for every account')).toBeUndefined();
  });

  it('asks for a code before requiring it, and shows why it was refused', () => {
    show({});
    click('Require it for every account');
    expect(mfa.setRequired).not.toHaveBeenCalled();

    mfa.setRequired.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Wrong code' } })));
    enter('#security-code', '111111');
    expect(page().textContent).toContain('Wrong code');

    mfa.setRequired.mockReturnValueOnce(of({}));
    enter('#security-code', '222222');
    expect(mfa.setRequired).toHaveBeenCalledWith(true, '222222');
    expect(fixture.componentInstance.action).toBeNull();
  });
});
