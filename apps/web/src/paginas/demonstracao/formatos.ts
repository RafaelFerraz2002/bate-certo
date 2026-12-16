// Como a demonstração mostra os valores e as datas (#189): euros à portuguesa (1 234,56 €, pelo
// pacote `dinheiro`) e datas DD/MM/AAAA, sem depender do Intl do browser.
import { cents, formatar } from '@bate-certo/dinheiro';

/** Cêntimos inteiros → «1 234,56 €» (com espaços inseparáveis). */
export function euros(valor: number): string {
  return formatar(cents(valor));
}

/** «2026-11-30» → «30/11/2026». Um texto noutro formato mostra-se como veio. */
export function data(texto: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) return texto;
  const [, ano, mes, dia] = partes;
  return `${dia}/${mes}/${ano}`;
}
