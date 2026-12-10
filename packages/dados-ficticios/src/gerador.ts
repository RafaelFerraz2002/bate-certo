// O gerador de dados fictícios (ADR-005, secção 7; #63): um só ponto de entrada, com a semente.
//
// Cada método tira os números de um fluxo próprio, derivado da semente, do nome do método e de quantas
// vezes já foi chamado. Assim, a mesma semente dá sempre os mesmos dados pela mesma ordem de chamadas,
// e mudar um gerador (por exemplo, acrescentar um campo aos extratos) não muda os dados dos outros.

import { criarAleatorio, type Aleatorio, type Semente } from './aleatorio.ts';
import {
  gerarExtrato,
  gerarExtratosSeguidos,
  type ExtratoFicticio,
  type OpcoesExtrato,
  type OpcoesExtratosSeguidos,
} from './extratos.ts';
import {
  gerarGabinetes,
  type ContaBancariaFicticia,
  type GabineteFicticio,
  type OpcoesGabinetes,
} from './gabinetes.ts';
import {
  espelharExtrato,
  gerarLancamentos,
  type EspelhoFicticio,
  type LancamentoFicticio,
  type OpcoesEspelho,
  type OpcoesLancamentos,
} from './lancamentos.ts';
import { paginasDoExtrato, type OpcoesPaginas, type PaginaFicticia } from './paginas.ts';
import { comRuidoOcr, type OpcoesRuido, type PaginasComRuido } from './ruido.ts';

/** A semente dos testes: uma constante, para que uma falha se possa repetir. */
export const SEMENTE_DOS_TESTES = 63;

export interface Gerador {
  readonly semente: Semente;
  /** Os dois gabinetes, com as suas empresas e contas. As mesmas opções dão sempre os mesmos. */
  gabinetes(opcoes?: OpcoesGabinetes): readonly GabineteFicticio[];
  extrato(conta: ContaBancariaFicticia, opcoes?: OpcoesExtrato): ExtratoFicticio;
  extratosSeguidos(
    conta: ContaBancariaFicticia,
    opcoes: OpcoesExtratosSeguidos,
  ): readonly ExtratoFicticio[];
  lancamentos(opcoes?: OpcoesLancamentos): readonly LancamentoFicticio[];
  /** Os lançamentos da conta 12 que correspondem aos movimentos do extrato, com os desvios pedidos. */
  espelhoDoExtrato(extrato: ExtratoFicticio, opcoes?: OpcoesEspelho): EspelhoFicticio;
  paginas(extrato: ExtratoFicticio, opcoes: OpcoesPaginas): readonly PaginaFicticia[];
  comRuido(paginas: readonly PaginaFicticia[], opcoes?: OpcoesRuido): PaginasComRuido;
}

export function criarGerador(semente: Semente): Gerador {
  const raiz = criarAleatorio(semente);
  const chamadas = new Map<string, number>();
  const fluxo = (metodo: string): Aleatorio => {
    const n = chamadas.get(metodo) ?? 0;
    chamadas.set(metodo, n + 1);
    return raiz.derivar(`${metodo}#${n}`);
  };

  return Object.freeze({
    semente,
    gabinetes: (opcoes: OpcoesGabinetes = {}) =>
      gerarGabinetes(raiz.derivar(`gabinetes:${opcoes.empresasPorGabinete ?? ''}`), opcoes),
    extrato: (conta: ContaBancariaFicticia, opcoes?: OpcoesExtrato) =>
      gerarExtrato(fluxo('extrato'), conta, opcoes),
    extratosSeguidos: (conta: ContaBancariaFicticia, opcoes: OpcoesExtratosSeguidos) =>
      gerarExtratosSeguidos(fluxo('extratosSeguidos'), conta, opcoes),
    lancamentos: (opcoes?: OpcoesLancamentos) => gerarLancamentos(fluxo('lancamentos'), opcoes),
    espelhoDoExtrato: (extrato: ExtratoFicticio, opcoes?: OpcoesEspelho) =>
      espelharExtrato(fluxo('espelho'), extrato, opcoes),
    paginas: (extrato: ExtratoFicticio, opcoes: OpcoesPaginas) =>
      paginasDoExtrato(fluxo('paginas'), extrato, opcoes),
    comRuido: (paginas: readonly PaginaFicticia[], opcoes?: OpcoesRuido) =>
      comRuidoOcr(fluxo('ruido'), paginas, opcoes),
  });
}
