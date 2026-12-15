// A web compilada servida pela própria API (#164; ADR-001, secções 3 e 4: um só serviço no
// gabinete). Os ficheiros da pasta servem-se como estão; qualquer outro GET fora de /api e de
// /assets recebe o index.html, para o router da web tratar o endereço. Tudo o que está debaixo de
// /api é só da API, mesmo que a pasta tenha um ficheiro com esse caminho.

import { existsSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { Logger, type INestApplication } from '@nestjs/common';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PREFIXO_DAS_ROTAS } from '../../prefixo-das-rotas.ts';

/**
 * O caminho do pedido como o `express.static` o procura no disco: descodificado (`/%61pi` é
 * `/api`), com as barras de Windows como barras e sem `//` nem `/./`, em minúsculas (as rotas do
 * Express não distinguem maiúsculas). `undefined` se estiver mal codificado.
 */
function normalizar(caminho: string): string | undefined {
  try {
    return posix.normalize(decodeURIComponent(caminho).replaceAll('\\', '/')).toLowerCase();
  } catch {
    return undefined;
  }
}

/** `caminho` (já normalizado) está debaixo de `/<pasta>`? */
function estaDebaixoDe(caminho: string, pasta: string): boolean {
  return caminho === `/${pasta}` || caminho.startsWith(`/${pasta}/`);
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
    const caminho = normalizar(pedido.path);
    const daWeb =
      (pedido.method === 'GET' || pedido.method === 'HEAD') &&
      caminho !== undefined &&
      !estaDebaixoDe(caminho, PREFIXO_DAS_ROTAS);
    if (!daWeb) return seguinte();
    ficheiros(pedido, resposta, (erro?: unknown) => {
      // Um erro do disco (não um ficheiro em falta) segue como erro, e não como a página.
      if (erro) return seguinte(erro);
      // Um ficheiro compilado em falta (de uma versão anterior) dá 404, e não uma página HTML.
      return estaDebaixoDe(caminho, 'assets') ? seguinte() : enviarIndex(resposta, seguinte);
    });
  });
}
