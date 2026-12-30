import { Injectable } from '@angular/core';
import { HttpInterceptor, HttpRequest, HttpHandler, HttpEvent, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError, BehaviorSubject } from 'rxjs';
import { catchError, filter, take, switchMap } from 'rxjs/operators';

import { AuthenticationService } from '../services/authentication.service';
import { environment } from 'src/environments/environment';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private isRefreshing = false;
  private refreshTokenSubject: BehaviorSubject<any> = new BehaviorSubject<any>(null);

  constructor(private authService: AuthenticationService) {}

  intercept(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    // Only add auth header for requests to our API
    if (this.isApiRequest(request)) {
      request = this.addAuthHeader(request);
    }

    return next.handle(request).pipe(
      catchError(error => {
        if (error instanceof HttpErrorResponse && error.status === 401 && !this.isSessionRequest(request)) {
          return this.handle401Error(request, next);
        }
        return throwError(error);
      })
    );
  }

  /** A 401 from these is an answer, such as a wrong password or code. A new token can't fix it. */
  private isSessionRequest(request: HttpRequest<any>): boolean {
    return ['login', 'refresh', 'logout'].some(name => request.url === `${environment.apiURL}/api/authentication/${name}`);
  }

  private isApiRequest(request: HttpRequest<any>): boolean {
    return request.url.startsWith(environment.apiURL);
  }

  private addAuthHeader(request: HttpRequest<any>): HttpRequest<any> {
    const token = this.authService.getToken();
    
    if (token && this.shouldAddAuthHeader(request)) {
      return request.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`
        }
      });
    }
    
    return request;
  }

  private shouldAddAuthHeader(request: HttpRequest<any>): boolean {
    // Don't add auth header to login, refresh, or public endpoints
    const publicEndpoints = [
      '/api/authentication/login',
      '/api/authentication/refresh',
      '/api/sermons/paged',
      '/api/sermons/series/',
      '/api/sermons/live',
      '/api/sermons/stats',
      '/api/sermons/search',
      '/api/passages'
    ];

    // Check if this is a GET request to a public endpoint
    if (request.method === 'GET') {
      // Special handling for /api/config endpoints
      // Only /api/config?setting= and /api/config/list are public
      // /api/config/all requires authentication
      if (request.url.includes('/api/config')) {
        return !this.isPublicConfigEndpoint(request.url);
      }

      // Feed endpoints require authentication
      if (request.url.includes('/api/sermons/feed/')) {
        return true;
      }

      // Check exact match for /api/sermons (the summary endpoint)
      if (this.isExactSermonsEndpoint(request.url)) {
        return false; // Public endpoint, no auth needed
      }

      return !publicEndpoints.some(endpoint =>
        request.url.includes(endpoint) &&
        (endpoint === '/api/sermons/paged' ||
         endpoint === '/api/sermons/live' ||
         endpoint === '/api/sermons/stats' ||
         endpoint === '/api/passages' ||
         (endpoint === '/api/sermons/series/' && this.isGetSeriesRequest(request.url)))
      );
    }

    // For non-GET requests, add auth header unless it's a login/refresh/search request
    return !publicEndpoints.some(endpoint =>
      request.url.includes(endpoint) &&
      (endpoint === '/api/authentication/login' ||
       endpoint === '/api/authentication/refresh' ||
       endpoint === '/api/sermons/search')
    );
  }

  private isExactSermonsEndpoint(url: string): boolean {
    // Match /api/sermons or /api/sermons?... but NOT /api/sermons/feed/...
    try {
      const parsedUrl = new URL(url, 'http://localhost');
      return parsedUrl.pathname === '/api/sermons';
    } catch {
      return false;
    }
  }

  private isPublicConfigEndpoint(url: string): boolean {
    // Only these config endpoints are public for GET requests:
    // - /api/config?setting={key} - Get single config
    // - /api/config/list?Keys={keys} - Get multiple configs
    // All others (like /api/config/all, /api/config with Keys but no /list) require authentication
    try {
      const parsedUrl = new URL(url, 'http://localhost');
      if (parsedUrl.pathname === '/api/config') {
        // Only allow ?setting=... (no Keys allowed on base /api/config)
        return parsedUrl.searchParams.has('setting') && !parsedUrl.searchParams.has('Keys');
      }
      if (parsedUrl.pathname === '/api/config/list') {
        // Only allow ?Keys=... on /api/config/list
        return parsedUrl.searchParams.has('Keys');
      }
      return false;
    } catch {
      return false;
    }
  }

  private isGetSeriesRequest(url: string): boolean {
    // Check if this is a GET request for a specific series (e.g., /api/sermons/series/{id})
    try {
      const parsedUrl = new URL(url, 'http://localhost');
      return /^\/api\/sermons\/series\/[^/]+$/.test(parsedUrl.pathname);
    } catch {
      return false;
    }
  }

  private handle401Error(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if (!this.isRefreshing) {
      this.isRefreshing = true;
      this.refreshTokenSubject.next(null);

      return this.authService.refreshToken().pipe(
        switchMap((tokenResponse: any) => {
          this.isRefreshing = false;
          this.refreshTokenSubject.next(tokenResponse.Token);
          
          // Retry the original request with new token
          return next.handle(this.addAuthHeader(request));
        }),
        catchError((error) => {
          this.isRefreshing = false;
                    
          // Clear auth data and redirect
          this.authService.logout().subscribe();
          
          return throwError(error);
        })
      );
    } else {
      // If we're already refreshing, wait for the new token
      return this.refreshTokenSubject.pipe(
        filter(token => token != null),
        take(1),
        switchMap(() => next.handle(this.addAuthHeader(request)))
      );
    }
  }
}
