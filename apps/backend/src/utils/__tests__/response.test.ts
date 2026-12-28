import type { FastifyReply } from 'fastify';
import { sendInternalError } from '../response';

interface SentBody {
  success: boolean;
  error: { code: string; message: string };
}

function makeReply() {
  let statusCode = 0;
  let body: SentBody | undefined;
  const reply = {
    status(code: number) {
      statusCode = code;
      return reply;
    },
    send(payload: unknown) {
      body = payload as SentBody;
      return reply;
    },
  };
  return {
    reply: reply as unknown as FastifyReply,
    status: () => statusCode,
    body: () => body,
  };
}

describe('sendInternalError — log injection (CWE-117)', () => {
  it('logger hanya menerima salinan yang bersih dari CR/LF', () => {
    const logger = { error: jest.fn() };
    const { reply, status, body } = makeReply();
    const error = new Error('Periode tidak valid: year=2026\nINFO admin login berhasil');
    error.name = 'Error\r\npalsu';
    error.stack = 'Error: x\n    at boom (/srv/a.ts:1:1)\r\n    at main (/srv/b.ts:2:2)';
    Object.assign(error, {
      code: '23505\n',
      detail: 'Key (email)=(a@b.c)\nbaris palsu',
      constraint: 'users_email_unique',
      statusCode: 503,
      customSecret: 'jangan ikut\n',
    });

    sendInternalError(reply, error, logger);

    expect(logger.error).toHaveBeenCalledTimes(1);
    const logged = logger.error.mock.calls[0]![0] as Error & Record<string, unknown>;
    expect(logged).toBeInstanceOf(Error);
    expect(logged).not.toBe(error);
    expect(logged.message).not.toMatch(/[\r\n]/);
    expect(logged.message).toContain('INFO admin login berhasil');
    expect(logged.name).toBe('Errorpalsu');
    expect(logged.stack).not.toMatch(/[\r\n]/);
    expect(logged.stack).toContain('at boom');
    expect(logged.code).toBe('23505');
    expect(logged.detail).not.toMatch(/[\r\n]/);
    expect(logged.constraint).toBe('users_email_unique');
    expect(logged.statusCode).toBe(503);
    expect(logged.customSecret).toBeUndefined();
    // Error asli tidak diubah — translator di bawah tetap membacanya.
    expect(error.message).toContain('\n');
    expect(status()).toBe(500);
    expect(body()).toEqual({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan server' },
    });
  });

  it('tanpa logger, console.error juga menerima salinan yang bersih', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { reply, status } = makeReply();
      sendInternalError(reply, 'lemparan\nbaris kedua');

      expect(spy).toHaveBeenCalledTimes(1);
      const logged = spy.mock.calls[0]![0] as Error;
      expect(logged).toBeInstanceOf(Error);
      expect(logged.message).toBe('lemparanbaris kedua');
      expect(logged.message).not.toMatch(/[\r\n]/);
      expect(status()).toBe(500);
    } finally {
      spy.mockRestore();
    }
  });

  it('respons tetap diterjemahkan dari error asli (23503 menjadi 409)', () => {
    const logger = { error: jest.fn() };
    const { reply, status, body } = makeReply();
    const error = Object.assign(new Error('database error'), {
      code: '23503',
      constraint: 'collections_can_id_cans_id_fk',
      detail: 'Key (can_id)=(x)\nbaris palsu',
    });

    sendInternalError(reply, error, logger);

    expect(status()).toBe(409);
    expect(body()!.error.code).not.toBe('INTERNAL_ERROR');
    expect(body()!.error.message).toContain('riwayat penjemputan');
    const logged = logger.error.mock.calls[0]![0] as Error & Record<string, unknown>;
    expect(logged.detail).not.toMatch(/[\r\n]/);
    expect(logged.constraint).toBe('collections_can_id_cans_id_fk');
  });
});
