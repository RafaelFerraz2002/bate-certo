import { describe, expect, it } from 'vitest';

import { alarmesDoLoop, executarVigia, type Obter } from './vigia-do-loop.ts';

// Alarme fora do Mac (#26): o loop corre numa sessão do Claude Code no Mac do dono; se parar (limite
// de consumo, sessão fechada, rede), ninguém dá por isso até ao fim do dia. O workflow
// `vigia-do-loop.yml` corre esta verificação de 30 em 30 minutos e falha, e o GitHub manda email.

const AGORA = new Date('2026-12-08T12:00:00Z');
const minutosAntes = (m: number) => new Date(AGORA.getTime() - m * 60_000).toISOString();
const painel = (minutos: number, texto = '<!-- painel-loop -->\n| Última volta | … |') => ({
  atualizadoEm: minutosAntes(minutos),
  texto,
});
const CI_VERDE = { estado: 'completed', conclusao: 'success' };

describe('alarmesDoLoop', () => {
  it('sem alarmes com o painel recente e o CI do main verde', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(30), ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('o painel parado há mais de 90 minutos dá alarme, com os minutos', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(95), ciDoMain: CI_VERDE })).toEqual([
      'O loop não atualiza o painel (#100) há 95 minutos (limite: 90). Vê a sessão bate-certo-loop no Mac.',
    ]);
  });

  it('90 minutos certos ainda não dá alarme (a cadência mais lenta do loop é 60)', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(90), ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('um loop parado de propósito não dá alarme', () => {
    const parado = painel(600, '<!-- painel-loop -->\n**Loop parado de propósito:** sem trabalho.');
    expect(alarmesDoLoop({ agora: AGORA, painel: parado, ciDoMain: CI_VERDE })).toEqual([]);
  });

  it('sem painel dá alarme', () => {
    expect(alarmesDoLoop({ agora: AGORA, painel: null, ciDoMain: CI_VERDE })).toEqual([
      'Não encontrei o painel do loop (issue com a etiqueta painel-do-loop e o comentário <!-- painel-loop -->).',
    ]);
  });

  it('o CI do main vermelho dá alarme; a correr ou sem execução, não', () => {
    const vermelho = { estado: 'completed', conclusao: 'failure' };
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: vermelho })).toEqual([
      'O CI do main está vermelho: o loop não começa tickets novos até alguém o corrigir.',
    ]);
    const aCorrer = { estado: 'in_progress', conclusao: null };
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: aCorrer })).toEqual([]);
    expect(alarmesDoLoop({ agora: AGORA, painel: painel(5), ciDoMain: null })).toEqual([]);
  });
});

describe('executarVigia', () => {
  const respostas = (painelAtualizado: string, conclusao: string): Obter => {
    return (caminho) => {
      if (caminho.startsWith('issues?')) return Promise.resolve([{ number: 100 }]);
      if (caminho.startsWith('issues/100/comments')) {
        return Promise.resolve([
          { body: 'outro comentário', updated_at: painelAtualizado },
          { body: '<!-- painel-loop -->\n| x |', updated_at: painelAtualizado },
        ]);
      }
      if (caminho.startsWith('actions/workflows/ci.yml/runs')) {
        return Promise.resolve({ workflow_runs: [{ status: 'completed', conclusion: conclusao }] });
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
    expect(linhas).toEqual(['Loop bem: painel atualizado há 10 minutos, CI do main sem falhas.']);
  });

  it('devolve 1 e escreve cada alarme', async () => {
    const linhas: string[] = [];
    const codigo = await executarVigia(respostas(minutosAntes(200), 'failure'), AGORA, (t) =>
      linhas.push(t),
    );
    expect(codigo).toBe(1);
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toContain('há 200 minutos');
    expect(linhas[1]).toContain('CI do main está vermelho');
  });

  it('sem a issue do painel, devolve 1', async () => {
    const obter: Obter = (caminho) =>
      caminho.startsWith('issues?') ? Promise.resolve([]) : Promise.resolve({ workflow_runs: [] });
    const linhas: string[] = [];
    expect(await executarVigia(obter, AGORA, (t) => linhas.push(t))).toBe(1);
    expect(linhas[0]).toContain('Não encontrei o painel');
  });
});
