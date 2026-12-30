import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';

import { environment } from 'src/environments/environment';
import { MfaRecoveryCodes, MfaSetup, MfaStatus } from '../DTO/Mfa';

@Injectable({
  providedIn: 'root'
})
export class MfaService {
  private readonly url = `${environment.apiURL}/api/authentication/mfa`;

  constructor(private http: HttpClient) {}

  getStatus(): Observable<MfaStatus> {
    return this.http.get<MfaStatus>(this.url);
  }

  createSetup(): Observable<MfaSetup> {
    return this.http.post<MfaSetup>(`${this.url}/setup`, {});
  }

  disable(code: string): Observable<unknown> {
    return this.http.post(`${this.url}/disable`, { Code: code });
  }

  replaceRecoveryCodes(code: string): Observable<MfaRecoveryCodes> {
    return this.http.post<MfaRecoveryCodes>(`${this.url}/recovery-codes`, { Code: code });
  }

  setRequired(required: boolean, code: string): Observable<unknown> {
    return this.http.put(`${this.url}/requirement`, { Required: required, Code: code });
  }
}

/** The API's own message, or a general one when it sent none. */
export function apiMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'Unable to connect to server. Please check your internet connection and try again.';
    }
    if (typeof error.error?.message === 'string') {
      return error.error.message;
    }
  }
  return fallback;
}
