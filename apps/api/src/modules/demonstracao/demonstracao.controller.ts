// As rotas da demonstração ao gabinete (#189; packages/contratos/src/demonstracao.ts). Só existem com
// BATE_CERTO_DEMONSTRACAO=1. Os ficheiros chegam em multipart/form-data e ficam em memória durante o
// pedido; nada se guarda nem vai para os logs.

import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBadRequestResponse, ApiConsumes, ApiOkResponse } from '@nestjs/swagger';
import {
  CAMPOS_DO_PEDIDO,
  erroDaDemonstracao,
  ficheirosDoExemplo,
  respostaReconciliacaoDemonstracao,
  type FicheirosDoExemplo,
  type RespostaReconciliacaoDemonstracao,
} from '@bate-certo/contratos';
import { DemonstracaoService } from './demonstracao.service.ts';
import { ErroDemonstracao } from './erros.ts';
import { ErroDoExemplo } from './exemplo.ts';
import type { FicheiroCarregado } from './ler-ficheiros.ts';

/** ⚠️ Os limites da demonstração: até 12 extratos e 50 MB por ficheiro (um SAF-T de um ano cabe). */
export const LIMITES_DO_PEDIDO = Object.freeze({
  extratos: 12,
  bytesPorFicheiro: 50 * 1024 * 1024,
});

/** O que o multer deixa de cada ficheiro (em memória). */
interface FicheiroDoMulter {
  readonly originalname: string;
  readonly buffer: Buffer;
}

type FicheirosDoPedido = Partial<Record<'saft' | 'extratos', FicheiroDoMulter[]>>;

/**
 * O nome do ficheiro como o browser o mandou: o multer lê-o como latin1, e os browsers mandam-no em
 * UTF-8 (um nome com acentos ficava estragado).
 */
export function nomeDoFicheiro(original: string): string {
  const utf8 = Buffer.from(original, 'latin1').toString('utf8');
  return utf8.includes('�') ? original : utf8;
}

const carregado = ({ originalname, buffer }: FicheiroDoMulter): FicheiroCarregado => ({
  nome: nomeDoFicheiro(originalname),
  bytes: buffer,
});

const texto = (valor: unknown): string | undefined =>
  typeof valor === 'string' && valor.trim() !== '' ? valor : undefined;

/** Troca os erros da demonstração pelas respostas HTTP do contrato. */
async function responder<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof ErroDemonstracao) throw erro.paraHttp();
    if (erro instanceof ErroDoExemplo) throw new NotFoundException(erro.message);
    throw erro;
  }
}

@Controller('demonstracao')
export class DemonstracaoController {
  constructor(private readonly servico: DemonstracaoService) {}

  @Post('reconciliacao')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ standardSchema: respostaReconciliacaoDemonstracao })
  @ApiBadRequestResponse({ standardSchema: erroDaDemonstracao })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: CAMPOS_DO_PEDIDO.saft, maxCount: 1 },
        { name: CAMPOS_DO_PEDIDO.extratos, maxCount: LIMITES_DO_PEDIDO.extratos },
      ],
      { limits: { fileSize: LIMITES_DO_PEDIDO.bytesPorFicheiro } },
    ),
  )
  reconciliar(
    @UploadedFiles() ficheiros: FicheirosDoPedido | undefined,
    @Body() corpo: Record<string, unknown> | undefined,
  ): Promise<RespostaReconciliacaoDemonstracao> {
    const referencia = texto(corpo?.[CAMPOS_DO_PEDIDO.referencia]);
    const conta = texto(corpo?.[CAMPOS_DO_PEDIDO.conta]);
    const saft = ficheiros?.saft?.[0];
    return responder(() =>
      this.servico.reconciliar(
        saft === undefined ? undefined : carregado(saft),
        (ficheiros?.extratos ?? []).map(carregado),
        { ...(referencia !== undefined && { referencia }), ...(conta !== undefined && { conta }) },
      ),
    );
  }

  @Get('exemplo')
  @ApiOkResponse({ standardSchema: respostaReconciliacaoDemonstracao })
  exemplo(): Promise<RespostaReconciliacaoDemonstracao> {
    return responder(() => this.servico.exemplo());
  }

  @Get('exemplo/ficheiros')
  @ApiOkResponse({ standardSchema: ficheirosDoExemplo })
  ficheirosDoExemplo(): Promise<FicheirosDoExemplo> {
    return responder(() => this.servico.ficheirosDoExemplo());
  }

  @Get('exemplo/ficheiros/:nome')
  async ficheiroDoExemplo(@Param('nome') nome: string): Promise<StreamableFile> {
    const bytes = await responder(() => this.servico.ficheiroDoExemplo(nome));
    if (bytes === undefined) throw new NotFoundException('Esse ficheiro não é do exemplo.');
    return new StreamableFile(bytes, {
      type: 'application/octet-stream',
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(nome)}`,
    });
  }
}
