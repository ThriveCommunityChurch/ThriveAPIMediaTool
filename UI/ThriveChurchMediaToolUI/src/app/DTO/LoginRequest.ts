export interface LoginRequest {
  Username: string;
  Password: string;
  /** App code or recovery code, once the password step asked for it. */
  Code?: string;
  /** The secret being set up, when two-factor login is required but not on yet. */
  MfaSetupSecret?: string;
}
