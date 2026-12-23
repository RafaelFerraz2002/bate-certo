// O corpo do 400 de um pedido que não cumpre o seu contrato (#51). Não é uma recusa da sessão: é o
// do Nest (o `StandardSchemaValidationPipe` da API), com uma mensagem por problema, cada uma com o
// caminho do campo e a mensagem do Zod (que diz o tipo e o tamanho esperados, não o valor recebido).

import { z } from 'zod';

export const pedidoInvalido = z
  .object({
    statusCode: z.literal(400),
    message: z.array(z.string()),
    error: z.string(),
  })
  .meta({ id: 'PedidoInvalido' });

export type PedidoInvalido = z.infer<typeof pedidoInvalido>;
