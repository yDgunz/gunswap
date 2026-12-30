/** A problem with the pattern itself, worded for the person who typed it. */
export class PatternError extends Error {
  override name = 'PatternError';

  /** `at` is the character offset in the siteswap, when there is a single place to point at. */
  constructor(message: string, readonly at?: number) {
    super(message);
  }
}
