// Relatório de cobertura que o job `Cobertura` do CI põe num comentário fixo do PR (ADR-005,
// secção 6): as linhas alteradas contam para o mínimo; a global é só informação.

export type Alteradas = { percentagem: number; linhas: number };

export type DadosRelatorio = {
  alteradas: Alteradas | null;
  global: number | null;
  minimo: number;
};

/** Linhas de um lcov (`DA:`) e quantas correram pelo menos uma vez. */
export function somarLcov(lcov: string): { linhas: number; cobertas: number } {
  let linhas = 0;
  let cobertas = 0;
  for (const linha of lcov.split(/\r?\n/)) {
    if (!linha.startsWith('DA:')) continue;
    linhas++;
    if (Number(linha.slice(3).split(',')[1]) > 0) cobertas++;
  }
  return { linhas, cobertas };
}

/** Percentagem global; sem relatório ou sem linhas não há percentagem (nunca 100%). */
export function percentagemGlobal(lcov: string | null): number | null {
  if (lcov === null) return null;
  const { linhas, cobertas } = somarLcov(lcov);
  return linhas === 0 ? null : (cobertas / linhas) * 100;
}

/** Lê o JSON do diff-cover (`--format json:…`); noutro formato não há valor, em vez de rebentar. */
export function alteradasDoDiffCover(json: string | null): Alteradas | null {
  if (json === null) return null;
  let dados: unknown;
  try {
    dados = JSON.parse(json);
  } catch {
    return null;
  }
  const { total_percent_covered: percentagem, total_num_lines: linhas } = (dados ?? {}) as Record<
    string,
    unknown
  >;
  if (typeof percentagem !== 'number' || typeof linhas !== 'number') return null;
  return { percentagem, linhas };
}

/** Uma casa decimal, sempre arredondada para baixo: 79,96% nunca aparece como 80,0%. */
function formatarPercentagem(valor: number): string {
  const truncado = Math.floor(valor * 10) / 10;
  return `${truncado.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function linhaAlteradas({ alteradas, minimo }: DadosRelatorio): string {
  if (alteradas === null) {
    return '⚠️ **Linhas alteradas:** indisponível (os testes ou o diff-cover falharam; ver o log do job).';
  }
  if (alteradas.linhas === 0) return '✅ **Linhas alteradas:** sem linhas de código que contem.';
  const marca = alteradas.percentagem >= minimo ? '✅' : '❌';
  return (
    `${marca} **Linhas alteradas:** ${formatarPercentagem(alteradas.percentagem)} ` +
    `(${alteradas.linhas} linhas; mínimo ${minimo}%)`
  );
}

/** Texto (Markdown) do comentário. */
export function montarRelatorio(dados: DadosRelatorio): string {
  const linhas = ['## Cobertura dos testes', '', linhaAlteradas(dados)];
  if (dados.global !== null) {
    linhas.push('', `**Global (só informativa):** ${formatarPercentagem(dados.global)}`);
  }
  return `${linhas.join('\n')}\n`;
}
