export interface MfaStatus {
  Enabled: boolean;
  EnabledAt: string | null;
  RecoveryCodesLeft: number;
  /** Whether every account must use two-factor login. */
  Required: boolean;
  CanSetRequired: boolean;
}

export interface MfaSetup {
  Secret: string;
  /** PNG data URL. */
  QrCode: string;
}

export interface MfaRecoveryCodes {
  RecoveryCodes: string[];
}
