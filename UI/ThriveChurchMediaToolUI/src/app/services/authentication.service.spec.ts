import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from 'src/environments/environment';
import { AuthenticationService } from './authentication.service';

describe('AuthenticationService.enableMfa', () => {
  const api = `${environment.apiURL}/api/authentication`;
  const session = {
    Token: `a.${btoa(JSON.stringify({ sub: '1', username: 'someone' })).replace(/=/g, '')}.c`,
    RefreshToken: 'r',
    ExpiresAt: new Date(Date.now() + 3600000).toISOString(),
    RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD']
  };
  let service: AuthenticationService;
  let backend: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AuthenticationService);
    backend = TestBed.inject(HttpTestingController);
  });

  it('stores the new session', () => {
    service.enableMfa('ABCDEFGH', '123456').subscribe();
    backend.expectOne(`${api}/mfa/enable`).flush(session);
    expect(service.isAuthenticated()).toBe(true);
  });

  it('stays signed out after a logout in the meantime', () => {
    let codes: unknown;
    service.enableMfa('ABCDEFGH', '123456').subscribe(r => (codes = r.RecoveryCodes));
    service.logout().subscribe();
    backend.expectOne(`${api}/logout`).flush({});
    backend.expectOne(`${api}/mfa/enable`).flush(session);

    expect(service.isAuthenticated()).toBe(false);
    expect(codes).toEqual(session.RecoveryCodes);
  });
});
