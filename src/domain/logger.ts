/**
 * Porta minima de log da biblioteca. So `warn`: basta para avisar que um id extraido foi descartado.
 * O consumidor silencia ou redireciona passando a propria implementacao.
 */
export interface Logger {
	warn(message: string, meta?: Record<string, unknown>): void;
}
