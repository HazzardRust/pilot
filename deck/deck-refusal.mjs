/** The refusal every deck module throws, in a file of its own so the store's lowest modules can throw one too. */

/**
 * Refusal of something the caller asked for: bad input, or a credential. `status` says
 * which refusal, where a caller tells them apart (Start and End: 403, 400, 404, 409).
 */
export class DeckRefusal extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'DeckRefusal';
    this.status = status;
  }
}
