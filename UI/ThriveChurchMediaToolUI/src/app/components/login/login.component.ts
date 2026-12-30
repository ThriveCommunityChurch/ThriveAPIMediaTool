import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { filter, take } from 'rxjs/operators';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthenticationService } from '../../services/authentication.service';
import { ToastService } from '../../services/toast-service.service';
import { ThemeService } from '../../services/theme.service';
import { apiMessage } from '../../services/mfa.service';
import { LoginRequest } from '../../DTO/LoginRequest';
import { LoginResponse } from '../../DTO/LoginResponse';
import { MfaSetup } from '../../DTO/Mfa';
import { MfaSetupComponent } from '../mfa-setup/mfa-setup.component';
import { RecoveryCodesComponent } from '../recovery-codes/recovery-codes.component';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, MfaSetupComponent, RecoveryCodesComponent]
})
export class LoginComponent implements OnInit {
  loginRequest: LoginRequest = {
    Username: '',
    Password: ''
  };

  isLoading = false;
  showPassword = false;
  /** What is left after a correct password. */
  step: 'password' | 'app-code' | 'recovery-code' | 'setup' | 'save-codes' = 'password';
  setup: MfaSetup | null = null;
  recoveryCodes: string[] = [];
  codeError = '';
  readonly code = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly codeForm = new FormGroup({ code: this.code });

  resolvedTheme$: Observable<string>;
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private authService: AuthenticationService,
    private router: Router,
    private toastService: ToastService,
    private themeService: ThemeService
  ) {
    this.resolvedTheme$ = this.themeService.resolvedTheme$;
  }

  ngOnInit(): void {
    // Already signed in, or signed in just now in another tab
    this.authService.authState$.pipe(
      filter(authState => authState.isAuthenticated && !this.isLoading && this.step !== 'save-codes'),
      take(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.finish());
  }

  onSubmit(): void {
    // Angular form validation now handles the validation
    this.isLoading = true;

    this.authService.login(this.loginRequest).subscribe({
      next: response => {
        this.isLoading = false;
        this.handleResponse(response);
      },
      error: (error) => {
        this.isLoading = false;

        let errorMessage = 'Login failed. Please try again.';

        // Check if error is a string (from service validation)
        if (typeof error === 'string') {
          errorMessage = error;
        } else if (error.status !== undefined) {
          // HTTP error response
          switch (error.status) {
            case 0:
              errorMessage = 'Unable to connect to server. Please check your internet connection and try again.';
              break;
            case 400:
              errorMessage = 'Invalid request. Please check your input and try again.';
              break;
            case 401:
              errorMessage = 'Invalid username or password.';
              break;
            case 403:
              errorMessage = 'Access forbidden. You do not have permission to access this resource.';
              break;
            case 404:
              errorMessage = 'Server error. Please try again later or contact your administrator.';
              break;
            case 500:
              errorMessage = 'Server error. Please try again later or contact your administrator.';
              break;
            case 502:
            case 503:
            case 504:
              errorMessage = 'Server is temporarily unavailable. Please try again later.';
              break;
            default:
              if (error.error && error.error.message) {
                errorMessage = error.error.message;
              } else {
                errorMessage = 'Login failed. Please try again or contact your administrator.';
              }
          }
        } else if (error.message) {
          // Error object with message property
          errorMessage = error.message;
        }

        this.toastService.showError(errorMessage);
      }
    });
  }

  submitCode(): void {
    if (this.code.valid) {
      this.sendCode({ ...this.loginRequest, Code: this.code.value });
    }
  }

  confirmSetup(code: string): void {
    this.sendCode({ ...this.loginRequest, Code: code, MfaSetupSecret: this.setup?.Secret });
  }

  goTo(step: 'password' | 'app-code' | 'recovery-code'): void {
    this.step = step;
    this.codeError = '';
    this.code.reset();
  }

  finish(): void {
    // Redirect to the intended page or home
    this.router.navigate([this.getReturnUrl()]);
  }

  codesSaved(): void {
    if (this.authService.isAuthenticated()) {
      this.finish();
      return;
    }
    // Two-factor login was turned on, but the API couldn't start a session
    this.recoveryCodes = [];
    this.goTo('password');
    this.toastService.showError('Two-factor login is on. Please sign in again.');
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  private sendCode(request: LoginRequest): void {
    if (this.isLoading) {
      return;
    }
    this.isLoading = true;
    this.codeError = '';

    this.authService.login(request).subscribe({
      next: response => {
        this.isLoading = false;
        this.handleResponse(response);
      },
      error: (error: unknown) => {
        this.isLoading = false;
        this.code.reset();
        this.codeError = apiMessage(error, 'Login failed. Please try again.');
      }
    });
  }

  private handleResponse(response: LoginResponse): void {
    if (response.RecoveryCodes?.length) {
      this.recoveryCodes = response.RecoveryCodes;
      this.step = 'save-codes';
    } else if (response.MfaSetup) {
      this.setup = response.MfaSetup;
      this.step = 'setup';
    } else if (response.MfaRequired) {
      this.goTo('app-code');
    } else {
      this.finish();
    }
  }

  private getReturnUrl(): string {
    // Get the return URL from query parameters or default to home
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get('returnUrl') || '/';
  }
}
