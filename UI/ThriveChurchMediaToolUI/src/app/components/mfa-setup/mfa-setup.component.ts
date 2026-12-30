import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { MfaSetup } from '../../DTO/Mfa';

/** Shows the QR code and asks for the first code from the app. */
@Component({
  selector: 'app-mfa-setup',
  templateUrl: './mfa-setup.component.html',
  styleUrls: ['./mfa-setup.component.scss'],
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule]
})
export class MfaSetupComponent {
  @Input({ required: true }) setup: MfaSetup;
  @Input() busy = false;
  @Input() error = '';
  @Output() confirmed = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();

  readonly code = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^\s*(\d\s*){6}$/)] });
  readonly form = new FormGroup({ code: this.code });

  /** In groups of four, for typing by hand. */
  get readableSecret(): string {
    return this.setup.Secret.replace(/(.{4})(?=.)/g, '$1 ');
  }

  submit(): void {
    if (this.code.valid && !this.busy) {
      this.confirmed.emit(this.code.value);
    }
  }
}
