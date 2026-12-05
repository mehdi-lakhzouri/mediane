import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from './prisma.service';

export type PrismaDb = Prisma.TransactionClient;

interface TransactionScope {
  tx: PrismaDb;
  /** Run in order after the outermost transaction commits. */
  afterCommit: Array<() => void>;
}

/**
 * Repositories always go through `client`: inside a UnitOfWork it is the
 * transaction client (propagated with AsyncLocalStorage), otherwise the root client.
 * This keeps transaction plumbing out of the application layer.
 */
@Injectable()
export class PrismaTransactionHost {
  private readonly logger = new Logger(PrismaTransactionHost.name);
  private readonly storage = new AsyncLocalStorage<TransactionScope>();

  constructor(private readonly prisma: PrismaService) {}

  get client(): PrismaDb {
    return this.storage.getStore()?.tx ?? this.prisma;
  }

  async runInTransaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.storage.getStore()) return work();
    const afterCommit: Array<() => void> = [];
    const result = await this.prisma.$transaction((tx) =>
      this.storage.run({ tx, afterCommit }, work),
    );
    // Reached only once committed; a rollback threw above and drops them.
    for (const callback of afterCommit) this.runSafely(callback);
    return result;
  }

  /** See UnitOfWork.afterCommit. */
  afterCommit(callback: () => void): void {
    const scope = this.storage.getStore();
    if (scope) scope.afterCommit.push(callback);
    else this.runSafely(callback);
  }

  private runSafely(callback: () => void): void {
    try {
      callback();
    } catch (error) {
      // The business change is committed: a side effect must not undo the response.
      this.logger.error({ err: error }, 'After-commit callback failed');
    }
  }
}
