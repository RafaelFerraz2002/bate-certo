// Ponto de entrada do servidor (#163): `pnpm --filter @bate-certo/api start`.

import type { INestApplication } from '@nestjs/common';
import { criarApp } from './app.ts';
import { ErroDeConfiguracao, lerConfiguracao } from './config/index.ts';

/** Lê a configuração de `ambiente`, monta a app e põe-na a escutar. */
export async function arrancar(
  ambiente: Readonly<Record<string, string | undefined>> = process.env,
): Promise<INestApplication> {
  const configuracao = lerConfiguracao(ambiente);
  const app = await criarApp(configuracao);
  try {
    await app.listen(configuracao.porta, configuracao.endereco);
  } catch (erro) {
    // Porta ocupada ou endereço inválido: fecha a base de dados e os sinais antes de sair.
    await app.close();
    throw erro;
  }
  return app;
}

/**
 * Arranca o servidor e devolve o código de saída: 0 se ficou a escutar, 1 se a configuração tem
 * problemas (já escritos em `escreverErro`). Outros erros seguem.
 */
export async function arrancarOuExplicar(
  ambiente: Readonly<Record<string, string | undefined>> = process.env,
  escreverErro: (texto: string) => void = console.error,
): Promise<number> {
  try {
    await arrancar(ambiente);
    return 0;
  } catch (erro) {
    if (!(erro instanceof ErroDeConfiguracao)) throw erro;
    escreverErro(erro.message);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await arrancarOuExplicar();
}
