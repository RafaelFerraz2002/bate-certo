// Demonstração ao gabinete (#189): do pedido (os ficheiros carregados ou os do exemplo) à resposta
// do contrato. Lê os ficheiros, um de cada vez, e reconcilia; nada se guarda.

import { Inject, Injectable } from '@nestjs/common';
import type { FicheirosDoExemplo, RespostaReconciliacaoDemonstracao } from '@bate-certo/contratos';

import type { ConfiguracaoDaDemonstracao } from '../../config/index.ts';
import { ErroDemonstracao } from './erros.ts';
import { lerFicheiroDoExemplo, lerManifesto, listaDoExemplo } from './exemplo.ts';
import {
  lerExtrato,
  lerSaft,
  OcrQuandoPreciso,
  type ExtratoCarregado,
  type FicheiroCarregado,
} from './ler-ficheiros.ts';
import { reconciliar, type PedidoDeReconciliacao } from './reconciliar.ts';

/** O token da configuração da demonstração, para a injeção do NestJS. */
export const CONFIGURACAO_DA_DEMONSTRACAO = Symbol('ConfiguracaoDaDemonstracao');

@Injectable()
export class DemonstracaoService {
  constructor(
    @Inject(CONFIGURACAO_DA_DEMONSTRACAO)
    private readonly configuracao: ConfiguracaoDaDemonstracao,
  ) {}

  /** A reconciliação dos ficheiros carregados. Dá `ErroDemonstracao` com o código do contrato. */
  async reconciliar(
    saft: FicheiroCarregado | undefined,
    extratos: readonly FicheiroCarregado[],
    pedido: PedidoDeReconciliacao,
  ): Promise<RespostaReconciliacaoDemonstracao> {
    if (saft === undefined) {
      throw new ErroDemonstracao('saft-em-falta', 'Carregue o SAF-T de contabilidade da empresa.');
    }
    if (extratos.length === 0) {
      throw new ErroDemonstracao('extratos-em-falta', 'Carregue pelo menos um extrato da conta.');
    }
    const saftLido = await lerSaft(saft);
    const anoPorOmissao = saftLido.saft.cabecalho.exercicio ?? undefined;
    const ocr = new OcrQuandoPreciso(this.configuracao.pastaDoModeloOcr);
    const carregados: ExtratoCarregado[] = [];
    try {
      for (const extrato of extratos)
        carregados.push(await lerExtrato(extrato, ocr, anoPorOmissao));
    } finally {
      await ocr.terminar();
    }
    return reconciliar(saftLido, carregados, pedido);
  }

  /** A reconciliação com os ficheiros fictícios do exemplo. */
  async exemplo(): Promise<RespostaReconciliacaoDemonstracao> {
    const { pasta } = this.configuracao;
    const manifesto = await lerManifesto(pasta);
    const carregar = async (nome: string): Promise<FicheiroCarregado> => ({
      nome,
      bytes: (await lerFicheiroDoExemplo(pasta, manifesto, nome)) as Uint8Array,
    });
    const usados = manifesto.ficheiros.filter((f) => f.usarNoExemplo);
    const saft = usados.find((f) => f.campo === 'saft');
    const extratos = usados.filter((f) => f.campo === 'extratos');
    return this.reconciliar(
      saft === undefined ? undefined : await carregar(saft.nome),
      await Promise.all(extratos.map((f) => carregar(f.nome))),
      {
        ...(manifesto.referencia !== undefined && { referencia: manifesto.referencia }),
        ...(manifesto.conta !== undefined && { conta: manifesto.conta }),
      },
    );
  }

  async ficheirosDoExemplo(): Promise<FicheirosDoExemplo> {
    return listaDoExemplo(await lerManifesto(this.configuracao.pasta));
  }

  /** Um ficheiro do exemplo, ou `undefined` se não for um deles. */
  async ficheiroDoExemplo(nome: string): Promise<Uint8Array | undefined> {
    const { pasta } = this.configuracao;
    return lerFicheiroDoExemplo(pasta, await lerManifesto(pasta), nome);
  }
}
