// Contrato da demonstração ao gabinete (branch de demonstração, dezembro de 2026): carregar um SAF-T
// e um ou mais extratos e ver a reconciliação bancária a uma data, sem guardar nada.
//
// Rotas (só existem com BATE_CERTO_DEMONSTRACAO=1; desligadas por omissão):
// - POST /api/demonstracao/reconciliacao, multipart/form-data com os campos de `CAMPOS_DO_PEDIDO`;
// - GET  /api/demonstracao/exemplo: a mesma resposta, com os ficheiros fictícios já carregados;
// - GET  /api/demonstracao/exemplo/ficheiros: a lista dos ficheiros fictícios do exemplo;
// - GET  /api/demonstracao/exemplo/ficheiros/:nome: um desses ficheiros, para os carregar à mão.
//
// Só dados fictícios (ADR-004). Os valores vão em cêntimos inteiros (R5: positivo entra na conta,
// negativo sai) e as datas em AAAA-MM-DD. Os textos (notas, sugestões, avisos) vêm já escritos pelo
// domínio; a web só os mostra.

import { z } from 'zod';

/** Os nomes dos campos do pedido multipart de POST /api/demonstracao/reconciliacao. */
export const CAMPOS_DO_PEDIDO = Object.freeze({
  /** Um ficheiro: o SAF-T de contabilidade, em XML ou dentro de um ZIP. */
  saft: 'saft',
  /** Um ou mais ficheiros: os extratos da mesma conta, em MT940 ou em PDF com texto. */
  extratos: 'extratos',
  /** Opcional: a data de referência (AAAA-MM-DD). Sem ela, o fim do último extrato. */
  referencia: 'referencia',
  /** Opcional: a conta 12 (por exemplo 12101). Sem ela, a conta sugerida para o IBAN. */
  conta: 'conta',
});

const cents = z.number().int().meta({ description: 'Cêntimos inteiros.' });
const data = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .meta({ description: 'Data civil, AAAA-MM-DD.' });

/** Um movimento do extrato. O `id` só vale dentro de uma resposta (liga sugestões e pares). */
export const movimentoDaDemonstracao = z
  .object({
    id: z.string(),
    data,
    dataValor: data,
    valor: cents,
    descritivo: z.string(),
  })
  .meta({ id: 'MovimentoDaDemonstracao' });

/** Uma linha da conta 12 no SAF-T. O `id` só vale dentro de uma resposta. */
export const linhaDaDemonstracao = z
  .object({
    id: z.string(),
    data,
    valor: cents,
    descricao: z.string(),
    diario: z.string(),
    numeroDocumento: z.string(),
  })
  .meta({ id: 'LinhaDaDemonstracao' });

/** Um aviso já escrito para uma pessoa ler. */
export const avisoDaDemonstracao = z
  .object({
    origem: z.enum(['saft', 'extrato', 'conta', 'reconciliacao']),
    tipo: z.string(),
    texto: z.string(),
  })
  .meta({ id: 'AvisoDaDemonstracao' });

/** A nota de um pendente (R11): a situação, não a causa. */
export const notaDaDemonstracao = z
  .object({ tipo: z.string(), texto: z.string() })
  .meta({ id: 'NotaDaDemonstracao' });

/** Uma sugestão para um pendente: sinal trocado, valor próximo ou lançamento duplicado. */
export const sugestaoDaDemonstracao = z
  .object({
    tipo: z.enum(['sinal', 'valor', 'duplicado']),
    texto: z.string(),
    /** Os ids dos movimentos e das linhas a que a sugestão se refere. */
    movimentos: z.array(z.string()),
    linhas: z.array(z.string()),
  })
  .meta({ id: 'SugestaoDaDemonstracao' });

export const extratoDaDemonstracao = z
  .object({
    ficheiro: z.string(),
    formato: z.enum(['mt940', 'pdf']),
    banco: z.string().optional(),
    iban: z.string().optional(),
    inicio: data,
    fim: data,
    saldoInicial: cents,
    saldoFinal: cents,
    movimentos: z.array(movimentoDaDemonstracao),
    avisos: z.array(avisoDaDemonstracao),
  })
  .meta({ id: 'ExtratoDaDemonstracao' });

/** Um emparelhamento aceite (R7): um movimento com uma linha, ou vários com um. */
export const emparelhamentoDaDemonstracao = z
  .object({
    tipo: z.enum(['um-para-um', 'varios-para-um']),
    movimentos: z.array(z.string()),
    linhas: z.array(z.string()),
  })
  .meta({ id: 'EmparelhamentoDaDemonstracao' });

export const pendenteDaDemonstracao = z
  .object({
    lado: z.enum(['banco', 'contabilidade']),
    /** O id do movimento (lado banco) ou da linha (lado contabilidade). */
    id: z.string(),
    nota: notaDaDemonstracao.optional(),
    /** R2: encontrado pela diferença de abertura, para uma pessoa confirmar. */
    provavel: z.boolean(),
    /** Pendente do período anterior (regularizado ou provável). */
    anterior: z.boolean(),
    sugestoes: z.array(sugestaoDaDemonstracao),
  })
  .meta({ id: 'PendenteDaDemonstracao' });

/** R10: os totais do mapa de reconciliação. */
export const mapaDaDemonstracao = z
  .object({
    saldoBanco: cents,
    saldoContab: cents,
    pendContabD: cents,
    pendContabC: cents,
    pendBancoC: cents,
    pendBancoD: cents,
    saldoCalculado: cents,
    diferenca: cents,
    reconciliado: z.boolean(),
    nPendentes: z.number().int(),
  })
  .meta({ id: 'MapaDaDemonstracao' });

/** Um ficheiro de texto pronto a descarregar (o MT940 para importar no Primavera). */
export const ficheiroDaDemonstracao = z
  .object({ nome: z.string(), conteudo: z.string() })
  .meta({ id: 'FicheiroDaDemonstracao' });

export const respostaReconciliacaoDemonstracao = z
  .object({
    empresa: z.object({ nome: z.string(), anoFiscal: z.number().int() }),
    conta: z.object({
      codigo: z.string(),
      descricao: z.string(),
      /** Se a conta foi escolhida pelo sistema (sugerida para o IBAN) e não pelo pedido. */
      sugerida: z.boolean(),
    }),
    referencia: data,
    extratos: z.array(extratoDaDemonstracao),
    linhas: z.array(linhaDaDemonstracao),
    emparelhamentos: z.array(emparelhamentoDaDemonstracao),
    pendentes: z.array(pendenteDaDemonstracao),
    mapa: mapaDaDemonstracao,
    /** A diferença de abertura e o que a explica, quando há (R2). */
    abertura: z.object({ diferenca: cents, texto: z.string() }).optional(),
    /** O MT940 dos extratos lidos de PDF, para importar no Primavera; vazio com extratos MT940. */
    mt940: z.array(ficheiroDaDemonstracao),
    avisos: z.array(avisoDaDemonstracao),
  })
  .meta({ id: 'RespostaReconciliacaoDemonstracao' });

export const ficheirosDoExemplo = z
  .object({
    ficheiros: z.array(
      z.object({
        nome: z.string(),
        campo: z.enum(['saft', 'extratos']),
        descricao: z.string(),
      }),
    ),
  })
  .meta({ id: 'FicheirosDoExemplo' });

/** O erro de um pedido: um código estável e uma mensagem para mostrar. */
export const erroDaDemonstracao = z
  .object({
    codigo: z.enum([
      'saft-em-falta',
      'saft-invalido',
      'extratos-em-falta',
      'extrato-invalido',
      'extrato-sem-texto',
      'contas-diferentes',
      'conta-desconhecida',
      'referencia-invalida',
    ]),
    mensagem: z.string(),
  })
  .meta({ id: 'ErroDaDemonstracao' });

export type MovimentoDaDemonstracao = z.infer<typeof movimentoDaDemonstracao>;
export type LinhaDaDemonstracao = z.infer<typeof linhaDaDemonstracao>;
export type AvisoDaDemonstracao = z.infer<typeof avisoDaDemonstracao>;
export type SugestaoDaDemonstracao = z.infer<typeof sugestaoDaDemonstracao>;
export type ExtratoDaDemonstracao = z.infer<typeof extratoDaDemonstracao>;
export type EmparelhamentoDaDemonstracao = z.infer<typeof emparelhamentoDaDemonstracao>;
export type PendenteDaDemonstracao = z.infer<typeof pendenteDaDemonstracao>;
export type MapaDaDemonstracao = z.infer<typeof mapaDaDemonstracao>;
export type FicheiroDaDemonstracao = z.infer<typeof ficheiroDaDemonstracao>;
export type RespostaReconciliacaoDemonstracao = z.infer<typeof respostaReconciliacaoDemonstracao>;
export type FicheirosDoExemplo = z.infer<typeof ficheirosDoExemplo>;
export type ErroDaDemonstracao = z.infer<typeof erroDaDemonstracao>;
