import { Logger } from '../domain/logger';

/** Logger padrao: unico ponto da biblioteca que escreve no console. */
export const consoleLogger: Logger = {
	warn(message: string, meta?: Record<string, unknown>): void {
		if (meta) {
			// eslint-disable-next-line no-console -- unico ponto de saida do logger default
			console.warn(message, meta);
			return;
		}
		// eslint-disable-next-line no-console -- unico ponto de saida do logger default
		console.warn(message);
	}
};
