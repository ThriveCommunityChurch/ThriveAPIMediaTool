import { MfaSetup } from './Mfa';

/** There are no tokens while a two-factor step is left. */
export interface LoginResponse {
  Token: string | null;
  ExpiresAt: Date;
  RefreshToken: string | null;
  MfaRequired?: boolean;
  MfaSetup?: MfaSetup | null;
  /** Only when this request turned on two-factor login. */
  RecoveryCodes?: string[] | null;
}
