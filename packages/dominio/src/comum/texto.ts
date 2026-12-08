// Portado da app Gabinete 1.10.30: app/recengine.js e app/ccengine.js (norm). Mudanças: a app
// repete esta normalização em 3 ficheiros; aqui existe uma só vez (#66).

/** Marcas dos acentos e da cedilha, depois de separadas da letra pela forma NFD. */
const ACENTOS = /[̀-ͯ]/g;

/** Texto sem acentos nem cedilha, em maiúsculas: «Transferência» → «TRANSFERENCIA». */
export function normalizarTexto(texto: string): string {
  return texto.normalize('NFD').replace(ACENTOS, '').toUpperCase();
}
