// Os papéis de um utilizador (ADR-003, secção 3), num só sítio (#52): o contrato da sessão, o dos
// utilizadores e a coluna `papel` da base de dados usam esta lista.

import { z } from 'zod';

/** O administrador vê todas as empresas e gere o gabinete; o colaborador vê as que lhe atribuem. */
export const PAPEIS = ['administrador', 'colaborador'] as const;

export type Papel = (typeof PAPEIS)[number];

export const papel = z.enum(PAPEIS);
