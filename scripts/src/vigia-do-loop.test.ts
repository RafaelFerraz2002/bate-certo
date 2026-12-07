import { describe, expect, it } from 'vitest';

import { alarmesDoLoop, executarVigia, type Obter } from './vigia-do-loop.ts';

// Alarme fora do Mac (#26): o loop corre numa sessão do Claude Code no Mac do dono; se parar (limite
// de consumo, sessão fechada, rede), ninguém dá por isso até ao fim do dia. O workflow
// `vigia-do-loop.yml` corre esta verificação de 30 em 30 minutos e falha, e o GitHub manda email.

const AGORA = new Date('2026-12-08T12:00:00Z');
const minutosAntes = (m: number) => new Date(AGORA.getTime() - m * 60_000).toISOString();
const painel = (minutos: number, texto = '<!-- painel-loop -->\n| Última volta | … |') => ({
  numero: 100,
  atualizadoEm: minutosAntes(minutos),
  texto,
});
const job = (nome: string, conclusao: string) => ({ nome, conclusao });
const CI_VERDE = {
  jobs: [job('Verificar (ubuntu-latest)', 'success'), job('Cobertura', 'success')],
};

describe('alarmesDoLoop: painel', () => {
  it('sem alarmes com o painel recente e o CI do main verde', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(30), ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('o painel parado há mais de 120 minutos dá alarme, com os minutos e o número da issue', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(125), ciDoMain: CI_VERDE })).toEqual([
      'O loop não atualiza o painel (#100) há 125 minutos (limite: 120). Vê a sessão bate-certo-loop no Mac.',
    ]);
  });

  it('120 minutos certos ainda não dá alarme (volta de 60 minutos mais uma volta comprida)', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(120), ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('um loop parado de propósito (linha própria no painel) não dá alarme', () => {
    const parado = painel(600, '<!-- painel-loop -->\n**Loop parado de propósito:** sem trabalho.');
    expect(alarmesDoLoop({ agora: AGORA, painel: parado, ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('a frase no meio de outra linha não cala o alarme', () => {
    const texto = '<!-- painel-loop -->\n| Histórico | ontem: **Loop parado de propósito:** x |';
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(600, texto), ciDoMain: CI_VERDE })).toEqual(
      [
        'O loop não atualiza o painel (#100) há 600 minutos (limite: 120). Vê a sessão bate-certo-loop no Mac.',
      ],
    );
  });

  it('uma data do painel que não se lê dá alarme, em vez de passar por boa', () => {
    const estranho = { numero: 100, atualizadoEm: 'ontem', texto: '<!-- painel-loop -->' };
    expect(alarmesDoLoop({ agora: AGORA, painel: estranho, ciDoMain: CI_VERDE })).toEqual([
      'Não consegui ler a data do painel do loop (#100): «ontem».',
    ]);
  });

  it('sem painel dá alarme', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: null, ciDoMain: CI_VERDE })).toEqual([
      'Não encontrei o painel do loop (issue com a etiqueta painel-do-loop e o comentário <!-- painel-loop -->).',
    ]);
  });
});

describe('alarmesDoLoop: CI do main', () => {
  it.each(['failure', 'timed_out', 'cancelled', 'startup_failure', 'action_required'])(
    'um job com %s dá alarme, com o nome do job',
    (conclusao) => {
      const ci = {
        jobs: [job('Verificar (windows-latest)', conclusao), job('Cobertura', 'success')],
      };
      expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: ci })).toEqual([
        'O CI do main está vermelho (Verificar (windows-latest)): o loop não começa tickets novos até alguém o corrigir.',
      ]);
    },
  );

  it('o job Dependências vermelho não dá alarme (um aviso de segurança novo não trava o loop)', () => {
    const ci = { jobs: [job('Dependências', 'failure'), job('Cobertura', 'success')] };
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: ci })).toEqual([]);
  });

  it('jobs saltados ou neutros não dão alarme; sem execução concluída, também não', () => {
    const ci = { jobs: [job('A', 'skipped'), job('B', 'neutral')] };
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: ci })).toEqual([]);
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: null })).toEqual([]);
  });
});

describe('executarVigia', () => {
  const respostas = (painelAtualizado: string, conclusaoDoJob: string): Obter => {
    return (caminho) => {
      if (caminho.startsWith('issues?')) return Promise.resolve([{ number: 123 }]);
      if (caminho.startsWith('issues/123/comments')) {
        return Promise.resolve([
          { body: 'outro comentário', updated_at: painelAtualizado },
          { body: '<!-- painel-loop -->\n| x |', updated_at: painelAtualizado },
        ]);
      }
      if (caminho.startsWith('actions/workflows/ci.yml/runs')) {
        return Promise.resolve({ workflow_runs: [{ id: 7 }] });
      }
      if (caminho.startsWith('actions/runs/7/jobs')) {
        return Promise.resolve({ jobs: [{ name: 'Cobertura', conclusion: conclusaoDoJob }] });
      }
      return Promise.reject(new Error(`caminho inesperado: ${caminho}`));
    };
  };

  it('devolve 0 e diz que está tudo bem', async () => {
    const linhas: string[] = [];
    const codigo = await executarVigia(respostas(minutosAntes(10), 'success'), AGORA, (t) =>
      linhas.push(t),
    );
    expect(codigo).toBe(0);
    expect(linhas).toEqual([
      'Loop bem: painel (#123) atualizado há 10 minutos, CI do main sem falhas.',
    ]);
  });

  it('devolve 1 e escreve cada alarme, com o número real da issue', async () => {
    const linhas: string[] = [];
    const codigo = await executarVigia(respostas(minutosAntes(200), 'failure'), AGORA, (t) =>
      linhas.push(t),
    );
    expect(codigo).toBe(1);
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toContain('(#123) há 200 minutos');
    expect(linhas[1]).toContain('CI do main está vermelho (Cobertura)');
  });

  it('parado de propósito: diz isso, não a idade do painel', async () => {
    const obter: Obter = (caminho) => {
      if (caminho.startsWith('issues?')) return Promise.resolve([{ number: 100 }]);
      if (caminho.startsWith('issues/100/comments')) {
        const texto = '<!-- painel-loop -->\n**Loop parado de propósito:** sem trabalho.';
        return Promise.resolve([{ body: texto, updated_at: minutosAntes(600) }]);
      }
      return Promise.resolve({ workflow_runs: [] });
    };
    const linhas: string[] = [];
    expect(await executarVigia(obter, AGORA, (t) => linhas.push(t))).toBe(0);
    expect(linhas).toEqual(['Loop parado de propósito (painel #100); CI do main sem falhas.']);
  });

  it('sem a issue do painel, devolve 1', async () => {
    const obter: Obter = (caminho) =>
      caminho.startsWith('issues?') ? Promise.resolve([]) : Promise.resolve({ workflow_runs: [] });
    const linhas: string[] = [];
    expect(await executarVigia(obter, AGORA, (t) => linhas.push(t))).toBe(1);
    expect(linhas[0]).toContain('Não encontrei o painel');
  });
});
