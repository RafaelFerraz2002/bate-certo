// A web compilada servida pela própria API (#164; ADR-001, secções 3 e 4: um só serviço no
// gabinete). Só os ficheiros de assets/ (onde o Vite põe tudo o que compila) se servem como estão;
// qualquer outro GET fora de /api recebe o index.html, para o router da web tratar o endereço.
// Assim, nenhum caminho, por mais voltas que dê (codificado, com `..`, com as regras de nomes do
// Windows), chega a outro ficheiro da pasta: as rotas de /api são sempre só da API.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger, type INestApplication } from '@nestjs/common';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PREFIXO_DAS_ROTAS } from '../../prefixo-das-rotas.ts';

/** A pasta dos ficheiros compilados, dentro da web e no endereço. */
const ASSETS = 'assets';

/**
 * `caminho` está debaixo de `/<pasta>`? Já descodificado (`/%61pi` é `/api`) e sem distinguir
 * maiúsculas. Mal codificado conta como sim: fica fora da web.
 */
function estaDebaixoDe(caminho: string, pasta: string): boolean {
  let minusculas: string;
  try {
    minusculas = decodeURIComponent(caminho).toLowerCase();
  } catch {
    return true;
  }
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
  // Um erro do disco ao ler um ficheiro segue como erro (500). Sem redirecionar /assets para
  // /assets/: uma pasta não é uma página.
  app.use(`/${ASSETS}`, express.static(join(raiz, ASSETS), { index: false, redirect: false }));
  app.use((pedido: Request, resposta: Response, seguinte: NextFunction) => {
    const daWeb =
      (pedido.method === 'GET' || pedido.method === 'HEAD') &&
      !estaDebaixoDe(pedido.path, PREFIXO_DAS_ROTAS) &&
      // Um ficheiro compilado em falta (de uma versão anterior) dá 404, e não uma página HTML.
      !estaDebaixoDe(pedido.path, ASSETS);
    if (!daWeb) return seguinte();
    resposta.sendFile('index.html', { root: raiz }, (erro?: Error) => erro && seguinte(erro));
  });
}
