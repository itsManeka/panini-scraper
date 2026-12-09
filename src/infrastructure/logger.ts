import { Logger } from '../domain/logger';

/** Logger padrao: unico ponto da biblioteca que escreve no console. */
export const consoleLogger: Logger = {
	warn(message: string, meta?: Record<string, unknown>): void {
		if (meta) {
			console.warn(message, meta);
			return;
		}
		console.warn(message);
	}
};
