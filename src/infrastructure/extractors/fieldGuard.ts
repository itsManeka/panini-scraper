import { Logger } from '../../domain/logger';

/** Quantos chars do valor aparecem no log (nunca o valor inteiro). */
const LOG_PREFIX_LENGTH = 8;

/**
 * Registra 1 warn de campo fora do limite: mensagem estatica e `meta` com `field`, `length` e prefixo
 * curto sanitizado (`[^A-Za-z0-9_-]` vira `?`). O valor inteiro nunca vai ao log.
 */
export function warnDiscarded(logger: Logger, field: string, value: string, length: number = value.length): void {
	logger.warn('Campo fora do limite de tamanho', {
		field,
		length,
		prefix: value.slice(0, LOG_PREFIX_LENGTH).replace(/[^A-Za-z0-9_-]/g, '?')
	});
}
