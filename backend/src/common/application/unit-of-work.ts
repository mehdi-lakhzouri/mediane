/**
 * Application port for atomic multi-repository work. Repositories called inside
 * `run` transparently join the same database transaction; nested calls reuse it.
 * Keep slow work (Argon2 hashing, emails) outside of `run`.
 */
export abstract class UnitOfWork {
  abstract run<T>(work: () => Promise<T>): Promise<T>;

  /**
   * Runs `callback` once the surrounding transaction has committed, or at
   * once outside a transaction. Dropped if the transaction rolls back, so a
   * side effect never announces a change that did not happen. A failing
   * callback is the caller's concern: it must not throw.
   */
  abstract afterCommit(callback: () => void): void;
}
