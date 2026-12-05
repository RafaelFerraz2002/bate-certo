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

/** Lê o `--json-report` do diff-cover. */
export function alteradasDoDiffCover(json: string | null): Alteradas | null {
  if (json === null) return null;
  const dados = JSON.parse(json) as { total_percent_covered: number; total_num_lines: number };
  return { percentagem: dados.total_percent_covered, linhas: dados.total_num_lines };
}

function formatarPercentagem(valor: number): string {
  return `${valor.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function linhaAlteradas({ alteradas, minimo }: DadosRelatorio): string {
  if (alteradas === null) {
    return '⚠️ **Linhas alteradas:** indisponível (o diff-cover não chegou ao fim; ver o log do job).';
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
