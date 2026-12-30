import { HTTP_INTERCEPTORS, HttpClient, HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { environment } from 'src/environments/environment';
import { AuthenticationService } from '../services/authentication.service';
import { AuthInterceptor } from './auth.interceptor';

describe('AuthInterceptor', () => {
  const api = `${environment.apiURL}/api`;
  let refreshToken: jest.Mock;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    refreshToken = jest.fn(() => of({ Token: 'new' }));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthenticationService, useValue: { refreshToken, getToken: () => 'token', logout: () => of(null) } }
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  for (const name of ['login', 'refresh', 'logout']) {
    it(`passes a 401 from ${name} through`, () => {
      let error: HttpErrorResponse | undefined;
      http.post(`${api}/authentication/${name}`, {}).subscribe({ error: e => (error = e) });
      backend.expectOne(`${api}/authentication/${name}`).flush({ message: 'Wrong code' }, { status: 401, statusText: 'Unauthorized' });

      expect(error?.error.message).toBe('Wrong code');
      expect(refreshToken).not.toHaveBeenCalled();
    });
  }

  it('refreshes and tries again after any other 401', () => {
    let result: unknown;
    http.get(`${api}/authentication/mfa`).subscribe(r => (result = r));
    const first = backend.expectOne(`${api}/authentication/mfa`);
    expect(first.request.headers.get('Authorization')).toBe('Bearer token');
    first.flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne(`${api}/authentication/mfa`).flush({ Enabled: true });

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ Enabled: true });
  });
});
