import { PrismaTransactionHost } from './prisma-transaction.host';
import type { PrismaService } from './prisma.service';

function host() {
  const tx = { tx: true };
  const prisma = {
    $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) =>
      work(tx),
    ),
  };
  return {
    host: new PrismaTransactionHost(prisma as unknown as PrismaService),
    prisma,
    tx,
  };
}

describe('PrismaTransactionHost.afterCommit', () => {
  it('runs the callbacks after the commit, in order, never before', async () => {
    const { host: h } = host();
    const calls: string[] = [];
    await h.runInTransaction(async () => {
      h.afterCommit(() => calls.push('first'));
      await h.runInTransaction(() => {
        h.afterCommit(() => calls.push('nested'));
        return Promise.resolve();
      });
      calls.push('work done');
    });
    expect(calls).toEqual(['work done', 'first', 'nested']);
  });

  it('drops the callbacks of a rolled-back transaction', async () => {
    const { host: h } = host();
    const callback = jest.fn();
    await expect(
      h.runInTransaction(() => {
        h.afterCommit(callback);
        return Promise.reject(new Error('constraint violated'));
      }),
    ).rejects.toThrow('constraint violated');
    expect(callback).not.toHaveBeenCalled();
  });

  it('drops them too when the commit itself fails', async () => {
    const { host: h, prisma } = host();
    prisma.$transaction.mockImplementationOnce(async (work) => {
      await work({});
      throw new Error('serialization failure');
    });
    const callback = jest.fn();
    await expect(
      h.runInTransaction(() => Promise.resolve(h.afterCommit(callback))),
    ).rejects.toThrow('serialization failure');
    expect(callback).not.toHaveBeenCalled();
  });

  it('runs at once outside a transaction', () => {
    const { host: h } = host();
    const callback = jest.fn();
    h.afterCommit(callback);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('keeps the committed result when a callback throws', async () => {
    const { host: h } = host();
    const next = jest.fn();
    await expect(
      h.runInTransaction(() => {
        h.afterCommit(() => {
          throw new Error('side effect failed');
        });
        h.afterCommit(next);
        return Promise.resolve('committed');
      }),
    ).resolves.toBe('committed');
    expect(next).toHaveBeenCalled();
  });
});
