import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from 'src/environments/environment';
import { AuthenticationService } from './authentication.service';

describe('AuthenticationService', () => {
  const api = `${environment.apiURL}/api/authentication`;
  const cookie = 'thrive_browser_open=1; path=/';
  let backend: HttpTestingController;

  /** Token n of a user, good for some minutes. */
  const session = (n: number, minutes = 60, user = '1') => ({
    Token: `a.${btoa(JSON.stringify({ sub: user, username: 'someone', n })).replace(/=/g, '')}.c`,
    RefreshToken: `r${n}`,
    ExpiresAt: new Date(Date.now() + minutes * 60000).toISOString()
  });
  const openTab = () => new AuthenticationService(TestBed.inject(HttpClient));
  /** Browsers only send this to the other tabs. */
  const tellTabs = () => window.dispatchEvent(new StorageEvent('storage', { key: 'thrive_session' }));
  const settle = () => new Promise(resolve => setTimeout(resolve));

  const signIn = (tab: AuthenticationService, as = session(1)) => {
    tab.login({ Username: 'someone', Password: 'a long password' }).subscribe();
    backend.expectOne(`${api}/login`).flush(as);
    tellTabs();
  };

  beforeEach(() => {
    localStorage.clear();
    document.cookie = `${cookie}; max-age=0`;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('shares a login with new tabs and tabs that are already open', () => {
    const [first, open] = [openTab(), openTab()];
    signIn(first);

    expect(open.getToken()).toBe(session(1).Token);
    expect(openTab().getCurrentUser()?.Username).toBe('someone');
  });

  it('signs out every tab', () => {
    const [first, second] = [openTab(), openTab()];
    signIn(first);
    second.logout().subscribe();
    backend.expectOne(`${api}/logout`).flush({});
    tellTabs();

    expect(first.isAuthenticated()).toBe(false);
    expect(openTab().isAuthenticated()).toBe(false);
  });

  it('forgets the login once the browser was closed', () => {
    signIn(openTab());
    document.cookie = `${cookie}; max-age=0`;

    expect(openTab().isAuthenticated()).toBe(false);
    expect(localStorage.getItem('thrive_session')).toBeNull();
  });

  it('ignores a saved login that cannot be read', () => {
    document.cookie = cookie;
    for (const saved of ['{', '{}', JSON.stringify({ Token: 'x', RefreshToken: 'r' })]) {
      localStorage.setItem('thrive_session', saved);
      expect(openTab().isAuthenticated()).toBe(false);
    }
  });

  it('uses the token another tab got instead of spending the refresh token again', async () => {
    const [first, second] = [openTab(), openTab()];
    signIn(first);
    first.refreshToken().subscribe();
    await settle();
    backend.expectOne(`${api}/refresh`).flush(session(2));
    await settle();

    let token: string | null | undefined;
    second.refreshToken(session(1).Token).subscribe(s => (token = s.Token));
    await settle();
    expect(token).toBe(session(2).Token);
    expect(second.getToken()).toBe(session(2).Token);
  });

  it('renews an expired login in a new tab', async () => {
    signIn(openTab(), session(1, -30));
    const tab = openTab();
    expect(tab.isAuthenticated()).toBe(true);
    expect(tab.isTokenExpired()).toBe(true);

    await settle();
    const request = backend.expectOne(`${api}/refresh`);
    expect(request.request.body).toEqual({ RefreshToken: 'r1' });
    request.flush(session(2));
    await settle();
    expect(tab.isTokenExpired()).toBe(false);
  });

  it('signs out when renewing is refused, but not when the connection fails', async () => {
    const tab = openTab();
    signIn(tab);

    let failed = 0;
    tab.refreshToken().subscribe({ error: () => failed++ });
    await settle();
    backend.expectOne(`${api}/refresh`).error(new ProgressEvent('error'));
    await settle();
    expect([failed, tab.isAuthenticated()]).toEqual([1, true]);

    tab.refreshToken().subscribe({ error: () => failed++ });
    await settle();
    backend.expectOne(`${api}/refresh`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect([failed, tab.isAuthenticated()]).toEqual([2, false]);
  });

  it('keeps what another tab did while renewing', async () => {
    const [first, second] = [openTab(), openTab()];
    signIn(first);
    first.refreshToken().subscribe();
    await settle();
    const late = backend.expectOne(`${api}/refresh`);
    signIn(second, session(5));
    late.flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(first.getToken()).toBe(session(5).Token);

    let failed = false;
    first.refreshToken().subscribe({ error: () => (failed = true) });
    await settle();
    const later = backend.expectOne(`${api}/refresh`);
    second.logout().subscribe();
    backend.expectOne(`${api}/logout`).flush({});
    later.flush(session(6));
    await settle();
    expect([failed, first.isAuthenticated(), localStorage.getItem('thrive_session')]).toEqual([true, false, null]);
  });

  it('stores the new session after two-factor setup', () => {
    const tab = openTab();
    signIn(tab);
    tab.enableMfa('ABCDEFGH', '123456').subscribe();
    backend.expectOne(`${api}/mfa/enable`).flush(session(2));
    expect(tab.getToken()).toBe(session(2).Token);
  });

  it('stays signed out after a logout during two-factor setup', () => {
    const [first, second] = [openTab(), openTab()];
    signIn(first);
    let codes: unknown;
    first.enableMfa('ABCDEFGH', '123456').subscribe(r => (codes = r.RecoveryCodes));
    second.logout().subscribe();
    backend.expectOne(`${api}/logout`).flush({});
    backend.expectOne(`${api}/mfa/enable`).flush({ ...session(2), RecoveryCodes: ['AAAA-BBBB-CCCC-DDDD'] });
    tellTabs();

    expect(first.isAuthenticated()).toBe(false);
    expect(codes).toEqual(['AAAA-BBBB-CCCC-DDDD']);
  });
});
