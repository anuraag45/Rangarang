/** Raised for a wrong password or an unknown email. The two cases are deliberately indistinguishable. */
export class InvalidCredentialsError extends Error {
  constructor() {
    super('Email or password is incorrect');
    this.name = 'InvalidCredentialsError';
  }
}
