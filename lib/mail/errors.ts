/**
 * An error from a mail provider whose message is safe to show to an admin
 * (provider response text, never credentials or stack traces).
 */
export class MailProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailProviderError";
  }
}
