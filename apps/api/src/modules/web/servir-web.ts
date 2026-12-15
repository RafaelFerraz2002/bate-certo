// A web compilada servida pela própria API (#164; ADR-001, secções 3 e 4: um só serviço no
// gabinete). Os ficheiros da pasta servem-se como estão; qualquer outro GET fora de /api e de
// /assets recebe o index.html, para o router da web tratar o endereço. Tudo o que está debaixo de
// /api é só da API, mesmo que a pasta tenha um ficheiro com esse caminho.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger, type INestApplication } from '@nestjs/common';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PREFIXO_DAS_ROTAS } from '../../prefixo-das-rotas.ts';

/** `caminho` está debaixo de `/<pasta>`? Sem distinguir maiúsculas, como as rotas do Express. */
function estaDebaixoDe(caminho: string, pasta: string): boolean {
  const minusculas = caminho.toLowerCase();
  return minusculas === `/${pasta}` || minusculas.startsWith(`/${pasta}/`);
}

/**
 * Liga a web à `app`, antes das rotas da API (que o Nest regista ao arrancar). `pasta`: a web
 * compilada, relativa à pasta de onde a API corre se não for absoluta. Sem pasta, não serve nada;
 * sem index.html nela (a web por compilar), também não, e avisa nos logs.
 */
export function servirWeb(app: INestApplication, pasta: string | undefined): void {
  if (pasta === undefined) return;
  const raiz = resolve(pasta);
  if (!existsSync(join(raiz, 'index.html'))) {
    new Logger('Web').warn(
      `Sem a web compilada em ${raiz} (falta o index.html): só as rotas de /api respondem.`,
    );
    return;
  }
  // Sem redirecionar /assets para /assets/: uma pasta não é uma página.
  const ficheiros = express.static(raiz, { index: false, redirect: false });
  const enviarIndex = (resposta: Response, seguinte: NextFunction) =>
    resposta.sendFile('index.html', { root: raiz }, (erro?: Error) => erro && seguinte(erro));

  app.use((pedido: Request, resposta: Response, seguinte: NextFunction) => {
    const daWeb =
      (pedido.method === 'GET' || pedido.method === 'HEAD') &&
      !estaDebaixoDe(pedido.path, PREFIXO_DAS_ROTAS);
    if (!daWeb) return seguinte();
    // Um ficheiro compilado em falta (de uma versão anterior) dá 404, e não uma página HTML.
    ficheiros(pedido, resposta, () =>
      estaDebaixoDe(pedido.path, 'assets') ? seguinte() : enviarIndex(resposta, seguinte),
    );
  });
}
