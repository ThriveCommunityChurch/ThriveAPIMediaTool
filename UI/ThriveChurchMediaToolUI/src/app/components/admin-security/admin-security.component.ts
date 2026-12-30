import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';

import { MfaSetup, MfaStatus } from '../../DTO/Mfa';
import { AuthenticationService } from '../../services/authentication.service';
import { MfaService, apiMessage } from '../../services/mfa.service';
import { ToastService } from '../../services/toast-service.service';
import { MfaSetupComponent } from '../mfa-setup/mfa-setup.component';
import { RecoveryCodesComponent } from '../recovery-codes/recovery-codes.component';

/** Changes that need a code first. */
type Action = 'recovery-codes' | 'disable' | 'require' | 'unrequire';

@Component({
  selector: 'app-admin-security',
  templateUrl: './admin-security.component.html',
  styleUrls: ['./admin-security.component.scss'],
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MfaSetupComponent, RecoveryCodesComponent]
})
export class AdminSecurityComponent implements OnInit {
  readonly prompts: Record<Action, { text: string; button: string }> = {
    'recovery-codes': { text: 'Your old recovery codes will stop working.', button: 'Get new codes' },
    disable: { text: 'Signing in will need only your password.', button: 'Turn off' },
    require: {
      text: 'Anyone without two-factor login will have to set it up the next time they sign in, and nobody can turn it off.',
      button: 'Require it'
    },
    unrequire: { text: 'Each person can then turn two-factor login off for their own account.', button: 'Make it optional' }
  };

  status: MfaStatus | null = null;
  setup: MfaSetup | null = null;
  recoveryCodes: string[] | null = null;
  action: Action | null = null;
  busy = false;
  error = '';

  readonly code = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly form = new FormGroup({ code: this.code });

  constructor(
    private mfaService: MfaService,
    private authService: AuthenticationService,
    private toastService: ToastService
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    // Never show old settings after a change, even if this request fails
    this.status = null;
    this.run(this.mfaService.getStatus(), status => (this.status = status));
  }

  startSetup(): void {
    this.run(this.mfaService.createSetup(), setup => (this.setup = setup));
  }

  confirmSetup(code: string): void {
    if (!this.setup) {
      return;
    }
    this.run(this.authService.enableMfa(this.setup.Secret, code), response => {
      this.setup = null;
      this.recoveryCodes = response.RecoveryCodes ?? null;
      this.load();
    });
  }

  cancelSetup(): void {
    this.setup = null;
    this.error = '';
  }

  ask(action: Action | null): void {
    this.action = action;
    this.error = '';
    this.code.reset();
  }

  confirm(): void {
    if (!this.action || this.code.invalid || this.busy) {
      return;
    }
    const code = this.code.value;

    switch (this.action) {
      case 'recovery-codes':
        this.run(this.mfaService.replaceRecoveryCodes(code), response => {
          this.recoveryCodes = response.RecoveryCodes;
          this.finish('Your old recovery codes no longer work.');
        });
        break;
      case 'disable':
        this.run(this.mfaService.disable(code), () => this.finish('Two-factor login is off.'));
        break;
      case 'require':
        this.run(this.mfaService.setRequired(true, code), () => this.finish('Two-factor login is now required for every account.'));
        break;
      case 'unrequire':
        this.run(this.mfaService.setRequired(false, code), () => this.finish('Two-factor login is now optional.'));
        break;
    }
  }

  private finish(message: string): void {
    this.ask(null);
    this.toastService.showSuccess(message);
    this.load();
  }

  private run<T>(request: Observable<T>, done: (result: T) => void): void {
    this.busy = true;
    this.error = '';
    request.subscribe({
      next: result => {
        this.busy = false;
        done(result);
      },
      error: (error: unknown) => {
        this.busy = false;
        this.code.reset();
        this.error = apiMessage(error, 'Something went wrong. Please try again.');
      }
    });
  }
}
