export type EditErrorCode = 'stale_revision' | 'invalid_edit' | 'nothing_to_undo';

export class EditError extends Error {
  override readonly name = 'EditError';

  constructor(
    readonly code: EditErrorCode,
    message: string,
  ) {
    super(message);
  }
}
