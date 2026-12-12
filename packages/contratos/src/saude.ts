// Contrato da rota de saúde da API (GET /api/saude, #163): diz só que o servidor está a responder.

import { z } from 'zod';

export const respostaSaude = z
  .object({
    estado: z.literal('ok'),
  })
  .meta({ id: 'RespostaSaude' });

export type RespostaSaude = z.infer<typeof respostaSaude>;
