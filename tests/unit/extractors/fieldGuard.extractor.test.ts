import { warnDiscarded } from '../../../src/infrastructure/extractors/fieldGuard';

describe('warnDiscarded', () => {
	it('C2502 warn com mensagem estatica, field/length/prefix sanitizado e nunca o valor de 5000 chars', () => {
		const logger = { warn: jest.fn() };
		const value = `a<b>c d${'z'.repeat(4993)}`;

		warnDiscarded(logger, 'title', value);

		expect(logger.warn).toHaveBeenCalledTimes(1);
		const [message, meta] = logger.warn.mock.calls[0] as [string, Record<string, unknown>];
		expect(message).toBe('Campo fora do limite de tamanho');
		expect(meta).toEqual({ field: 'title', length: 5000, prefix: 'a?b?c?dz' });
		expect(JSON.stringify(logger.warn.mock.calls[0])).not.toContain(value);
		expect(JSON.stringify(logger.warn.mock.calls[0])).not.toContain('zzzzzzzzz');
	});

	it('length explicito substitui o tamanho do valor', () => {
		const logger = { warn: jest.fn() };

		warnDiscarded(logger, 'contributors.count', 'abc', 31);

		expect(logger.warn.mock.calls[0][1]).toEqual({ field: 'contributors.count', length: 31, prefix: 'abc' });
	});
});
