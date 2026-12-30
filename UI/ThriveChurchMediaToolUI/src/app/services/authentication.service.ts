import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { BehaviorSubject, Observable, firstValueFrom, from, throwError } from 'rxjs';
import { map, catchError, tap } from 'rxjs/operators';

import { environment } from 'src/environments/environment';
import { LoginRequest } from '../DTO/LoginRequest';
import { LoginResponse } from '../DTO/LoginResponse';
import { RefreshTokenRequest } from '../DTO/RefreshTokenRequest';
import { User } from '../Domain/User';
import { AuthenticationState } from '../Domain/AuthenticationState';

/** The saved login. One item, so other tabs never read half of it. */
type Session = Pick<LoginResponse, 'Token' | 'RefreshToken' | 'ExpiresAt'>;

@Injectable({
  providedIn: 'root'
})
export class AuthenticationService {
  private readonly apiUrl: string = environment.apiURL;
  private readonly SESSION_KEY = 'thrive_session';
  /** A cookie that ends with the browser, so closing it still signs out. */
  private readonly OPEN_COOKIE = 'thrive_browser_open=1';

  // Shared by all tabs, unlike sessionStorage
  private readonly storage = localStorage;

  private authStateSubject = new BehaviorSubject<AuthenticationState>(this.readAuthState());
  public authState$ = this.authStateSubject.asObservable();

  constructor(private http: HttpClient) {
    // Another tab signed in, signed out or renewed the session
    window.addEventListener('storage', event => {
      if (event.key === this.SESSION_KEY || event.key === null) {
        this.updateAuthState();
      }
    });

    this.renewIfExpiring();
  }

  private readSession(): Session | null {
    if (!document.cookie.includes(this.OPEN_COOKIE)) {
      this.storage.removeItem(this.SESSION_KEY);
      return null;
    }

    try {
      const session = JSON.parse(this.storage.getItem(this.SESSION_KEY) ?? 'null') as Session | null;
      if (!session?.Token || !session.RefreshToken) {
        return null;
      }
      this.decodeJwtToken(session.Token);
      return session;
    } catch {
      return null;
    }
  }

  /** Signed in even when the token has expired, because it can still be renewed. */
  private readAuthState(): AuthenticationState {
    const session = this.readSession();
    return {
      isAuthenticated: !!session,
      user: session ? this.decodeJwtToken(session.Token as string) : null,
      token: session?.Token ?? null,
      refreshToken: session?.RefreshToken ?? null,
      tokenExpiresAt: session ? new Date(session.ExpiresAt) : null
    };
  }

  login(request: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${this.apiUrl}/api/authentication/login`,
      request,
      { observe: 'response' }
    ).pipe(
      map((response: HttpResponse<LoginResponse>) => {
        if (response.body) {
          // Without a token there's a two-factor step left
          if (response.body.Token) {
            this.setAuthData(response.body);
          }
          return response.body;
        }
        throw new Error('Invalid username or password. Please try again.');
      }),
      catchError(error => {
        return throwError(error);
      })
    );
  }

  /** Turns on two-factor login. The API ends all earlier sessions, so this one gets new tokens. */
  enableMfa(secret: string, code: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${this.apiUrl}/api/authentication/mfa/enable`,
      { Secret: secret, Code: code }
    ).pipe(
      tap(response => {
        // A logout in the meantime wins, in any tab
        const session = this.readSession();
        if (response.Token && session && this.userId(session) === this.userId(response)) {
          this.setAuthData(response);
        }
      })
    );
  }

  logout(): Observable<any> {
    return this.http.post(`${this.apiUrl}/api/authentication/logout`, {}).pipe(
      tap(() => {
        this.clearAuthData();
        this.updateAuthState();
      }),
      catchError(error => {
        // Even if logout fails on server, clear local data
        this.clearAuthData();
        this.updateAuthState();
        return throwError(error);
      })
    );
  }

  /**
   * Gets a new token. A refresh token works once, so tabs take turns, and a tab uses the token
   * another one just got instead of asking again.
   * @param rejected The token that no longer works
   */
  refreshToken(rejected: string | null = this.authStateSubject.value.token): Observable<Session> {
    return from(this.oneTabAtATime(() => this.renew(rejected)));
  }

  private async renew(rejected: string | null): Promise<Session> {
    const session = this.readSession();
    if (!session || session.Token !== rejected) {
      return this.useSaved();
    }

    const request: RefreshTokenRequest = { RefreshToken: session.RefreshToken as string };
    try {
      const response = await firstValueFrom(this.http.post<LoginResponse>(`${this.apiUrl}/api/authentication/refresh`, request));

      // A login, a logout or two-factor setup in the meantime wins
      if (this.readSession()?.RefreshToken === session.RefreshToken) {
        this.setAuthData(response);
      }
    } catch (error) {
      if (this.readSession()?.RefreshToken === session.RefreshToken) {
        // Only a refusal ends the session, not a lost connection
        if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 400)) {
          this.clearAuthData();
          this.updateAuthState();
        }
        throw error;
      }
    }
    return this.useSaved();
  }

  /** Takes over what is saved now, maybe by another tab. */
  private useSaved(): Session {
    this.updateAuthState();
    const session = this.readSession();
    if (!session) {
      throw new Error('You are signed out. Please sign in again.');
    }
    return session;
  }

  private oneTabAtATime<T>(work: () => Promise<T>): Promise<T> {
    // Only missing on plain http, except for localhost
    return navigator.locks ? navigator.locks.request('thrive_refresh', work) as Promise<T> : Promise.resolve().then(work);
  }

  private setAuthData(loginResponse: LoginResponse): void {
    // Validate JWT token format
    if (!loginResponse.Token || !this.isValidTokenFormat(loginResponse.Token)) {
      throw new Error('Invalid username or password. Please try again.');
    }

    // Validate refresh token is not empty (it's a base64 string, not a JWT)
    if (!loginResponse.RefreshToken || typeof loginResponse.RefreshToken !== 'string' || loginResponse.RefreshToken.trim().length === 0) {
      throw new Error('Invalid username or password. Please try again.');
    }

    // Throws if the token can't be read
    this.decodeJwtToken(loginResponse.Token);

    const session: Session = {
      Token: loginResponse.Token,
      RefreshToken: loginResponse.RefreshToken,
      ExpiresAt: loginResponse.ExpiresAt
    };
    document.cookie = `${this.OPEN_COOKIE}; path=/; SameSite=Strict${window.location.protocol === 'https:' ? '; Secure' : ''}`;
    this.storage.setItem(this.SESSION_KEY, JSON.stringify(session));

    this.updateAuthState();
  }

  private clearAuthData(): void {
    this.storage.removeItem(this.SESSION_KEY);
  }

  private updateAuthState(): void {
    this.authStateSubject.next(this.readAuthState());
  }

  private userId(session: Pick<LoginResponse, 'Token'>): string {
    return this.decodeJwtToken(session.Token as string).Id;
  }

  private decodeJwtToken(token: string): User {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      return {
        Id: payload.userId || payload.sub,
        Username: payload.username,
        Email: payload.email,
        Roles: payload.roles || []
      };
    } catch {
      throw new Error('Invalid username or password. Please try again.');
    }
  }

  private isValidTokenFormat(token: string): boolean {
    if (!token || typeof token !== 'string') {
      return false;
    }

    // Basic JWT format validation (3 parts separated by dots)
    const parts = token.split('.');
    if (parts.length !== 3) {
      return false;
    }

    // Check that each part is base64-like (contains valid characters)
    const base64Regex = /^[A-Za-z0-9_-]+$/;
    return parts.every(part => part.length > 0 && base64Regex.test(part));
  }

  private renewIfExpiring(): void {
    const expiresAt = this.authStateSubject.value.tokenExpiresAt;
    if (expiresAt && expiresAt.getTime() - Date.now() < 5 * 60 * 1000) {
      // If it fails, the next request tries again
      this.refreshToken().subscribe({ error: () => {} });
    }
  }

  // Utility methods
  isAuthenticated(): boolean {
    return this.authStateSubject.value.isAuthenticated;
  }

  getCurrentUser(): User | null {
    return this.authStateSubject.value.user;
  }

  getToken(): string | null {
    const token = this.authStateSubject.value.token;

    // Additional security check: validate token format before returning
    if (token && !this.isValidTokenFormat(token)) {
      // Token format is invalid, clear auth data
      this.clearAuthData();
      this.updateAuthState();
      return null;
    }

    return token;
  }

  isTokenExpired(): boolean {
    const expiresAt = this.authStateSubject.value.tokenExpiresAt;
    return !!expiresAt && expiresAt.getTime() <= Date.now();
  }

  isTokenExpiringSoon(): boolean {
    const expiresAt = this.authStateSubject.value.tokenExpiresAt;
    if (!expiresAt) return false;
    
    const now = new Date();
    const timeUntilExpiry = expiresAt.getTime() - now.getTime();
    return timeUntilExpiry < 10 * 60 * 1000; // Less than 10 minutes
  }
}
