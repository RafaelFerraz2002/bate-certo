// O trabalhador do tesseract.js sem rede, para o teste do OCR (#83): o `fetch` deste fio falha
// sempre, antes de carregar o script do pacote (que o guarda para ir buscar o modelo à rede).

import { createRequire } from 'node:module';

globalThis.fetch = () => Promise.reject(new Error('Sem rede: o OCR não pode usar o fetch.'));

createRequire(import.meta.url)('tesseract.js/src/worker-script/node/index.js');
