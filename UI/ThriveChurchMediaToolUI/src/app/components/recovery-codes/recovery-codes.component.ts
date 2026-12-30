import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

import { ToastService } from '../../services/toast-service.service';

/** Shows new recovery codes. They can't be read again after this. */
@Component({
  selector: 'app-recovery-codes',
  templateUrl: './recovery-codes.component.html',
  styleUrls: ['./recovery-codes.component.scss'],
  standalone: true,
  imports: [CommonModule]
})
export class RecoveryCodesComponent {
  @Input({ required: true }) codes: string[];
  @Output() saved = new EventEmitter<void>();

  constructor(private toastService: ToastService) {}

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.codes.join('\n'));
      this.toastService.showSuccess('Recovery codes copied.');
    } catch {
      this.toastService.showError('Copying failed. Select the codes and copy them by hand.');
    }
  }

  download(): void {
    const url = URL.createObjectURL(new Blob([this.codes.join('\n') + '\n'], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'media-tool-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }
}
