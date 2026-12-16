import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';

import {
  agruparEmLinhas,
  limparLinhas,
  TOLERANCIAS_LINHAS,
  type ItemDeTexto,
  type Linha,
  type PaginaLida,
  type Palavra,
} from './linhas.ts';

// Itens e palavras inventados; a altura de 20 dá tolerâncias fáceis de ler (0,5 × 20 = 10).

const item = (texto: string, x: number, y: number, largura: number, altura = 20): ItemDeTexto => ({
  texto,
  x,
  y,
  largura,
  altura,
});

const palavra = (
  texto: string,
  x0: number,
  x1: number,
  { y0 = 180, y1 = 200, confianca = 100 } = {},
): Palavra => ({ texto, caixa: { x0, y0, x1, y1 }, confianca });

const linhaCom = (palavras: Palavra[]): Linha => ({
  palavras,
  y0: Math.min(...palavras.map((p) => p.caixa.y0)),
  y1: Math.max(...palavras.map((p) => p.caixa.y1)),
  altura: 20,
  texto: palavras.map((p) => p.texto).join(' '),
});

const pagina = (...linhas: Linha[]): PaginaLida => ({
  largura: TOLERANCIAS_LINHAS.larguraDaPagina,
  numero: 1,
  linhas,
});

const textos = (resultado: PaginaLida): string[][] =>
  resultado.linhas.map((l) => l.palavras.map((p) => p.texto));

describe('agruparEmLinhas', () => {
  it('divide um item em palavras, com o x proporcional ao número de caracteres', () => {
    // 19 caracteres em 190 px: 10 px por carácter; «12,34» começa no carácter 14.
    const [linha] = agruparEmLinhas([item('Transferência 12,34', 100, 200, 190)]);
    expect(linha?.palavras).toEqual([
      { texto: 'Transferência', caixa: { x0: 100, y0: 180, x1: 230, y1: 200 }, confianca: 100 },
      { texto: '12,34', caixa: { x0: 240, y0: 180, x1: 290, y1: 200 }, confianca: 100 },
    ]);
    expect(linha).toMatchObject({ y0: 180, y1: 200, altura: 20, texto: 'Transferência 12,34' });
  });

  it('a confiança em falta é 100; a do OCR passa para as palavras', () => {
    const [linha] = agruparEmLinhas([{ ...item('Saldo 5,00', 0, 200, 100), confianca: 72 }]);
    expect(linha?.palavras.map((p) => p.confianca)).toEqual([72, 72]);
    expect(agruparEmLinhas([item('Saldo', 0, 200, 50)])[0]?.palavras[0]?.confianca).toBe(100);
  });

  it('tolerância mesmaLinha: a menos de 0,5 × altura da linha de base fica na mesma linha', () => {
    const linhas = agruparEmLinhas([
      item('Data', 0, 200, 40),
      item('Valor', 100, 209, 50),
      item('Saldo', 200, 211, 50),
    ]);
    expect(linhas.map((l) => l.texto)).toEqual(['Data Valor', 'Saldo']);
  });

  it('ordena as linhas de cima para baixo e as palavras da esquerda para a direita', () => {
    const linhas = agruparEmLinhas([
      item('Débito', 300, 300, 60),
      item('Crédito', 500, 200, 70),
      item('Data', 0, 300, 40),
      item('Saldo', 100, 200, 50),
    ]);
    expect(linhas.map((l) => l.texto)).toEqual(['Saldo Crédito', 'Data Débito']);
  });

  it('ignora os itens vazios ou só com espaços', () => {
    expect(agruparEmLinhas([item('', 0, 200, 10), item('   ', 0, 300, 30)])).toEqual([]);
  });

  it('lê as linhas de uma página fictícia do gerador', () => {
    const gerador = criarGerador(SEMENTE_DOS_TESTES);
    const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
    if (!conta) throw new Error('O gerador devia dar uma conta.');
    const [primeira] = gerador.paginas(gerador.extrato(conta), { layout: 'debito-credito' });
    if (!primeira) throw new Error('O gerador devia dar uma página.');
    const itens = primeira.palavras.map((p) =>
      item(p.texto, p.caixa.x0, p.caixa.y1, p.caixa.x1 - p.caixa.x0, p.caixa.y1 - p.caixa.y0),
    );
    const linhas = agruparEmLinhas(itens);
    expect(linhas).toHaveLength(new Set(primeira.palavras.map((p) => p.caixa.y1)).size);
    expect(linhas.flatMap((l) => l.palavras.map((p) => p.texto))).toEqual(
      primeira.palavras.map((p) => p.texto),
    );
  });
});

describe('limparLinhas', () => {
  it('tolerância negritoDuplicado: o texto desenhado duas vezes (negrito) fica uma só vez', () => {
    // 0,4 × 20 = 8: a 7 px é a mesma palavra; a 9 px é outra.
    const resultado = limparLinhas(
      pagina(
        linhaCom([palavra('Saldo', 100, 150), palavra('Saldo', 107, 157, { y0: 187, y1: 207 })]),
        linhaCom([palavra('Total', 100, 150), palavra('Total', 109, 159)]),
      ),
    );
    expect(textos(resultado)).toEqual([['Saldo'], ['Total', 'Total']]);
  });

  it('junta os pedaços colados («Transfer» + «ência»), com a confiança menor', () => {
    const resultado = limparLinhas(
      pagina(
        linhaCom([
          palavra('Transfer', 100, 180, { confianca: 95 }),
          palavra('ência', 181, 231, { y0: 178, confianca: 80 }),
        ]),
      ),
    );
    expect(resultado.linhas[0]?.palavras).toEqual([
      { texto: 'Transferência', caixa: { x0: 100, y0: 178, x1: 231, y1: 200 }, confianca: 80 },
    ]);
    expect(resultado.linhas[0]?.texto).toBe('Transferência');
  });

  it('um pedaço colado desenhado duas vezes (negrito) entra uma só vez (erro da app; #128)', () => {
    // A app comparava o 2.º «ência» com a palavra já junta («Transferência») e deixava-o ficar:
    // «Transferência ência».
    const resultado = limparLinhas(
      pagina(
        linhaCom([
          palavra('Transfer', 100, 180),
          palavra('ência', 181, 231),
          palavra('ência', 182, 232),
        ]),
      ),
    );
    expect(textos(resultado)).toEqual([['Transferência']]);
    // Letras iguais seguidas, uma por pedaço («rr»), não são negrito: só se sobrepõem as cópias.
    const letraALetra = limparLinhas(
      pagina(linhaCom([...'Correio'].map((letra, i) => palavra(letra, 100 + i * 7, 107 + i * 7)))),
    );
    expect(textos(letraALetra)).toEqual([['Correio']]);
  });

  describe('a caixa dos pedaços colados fica com o fundo mais baixo dos dois (erro da app; #128)', () => {
    // O OCR dá muitas vezes o acento como um pedaço à parte, por cima da letra (fundo mais alto).
    // A app ficava com o fundo do 1.º pedaço: com o acento primeiro, o fundo da palavra era o do acento.
    const acento = (x0: number, x1: number): Palavra => palavra('´', x0, x1, { y0: 170, y1: 192 });
    const juntos = (...palavras: Palavra[]): Palavra | undefined =>
      limparLinhas(pagina(linhaCom(palavras))).linhas[0]?.palavras[0];

    it('o acento primeiro e a letra depois: o fundo é o da letra', () => {
      expect(juntos(acento(100, 110), palavra('E', 110, 124))?.caixa).toEqual({
        x0: 100,
        y0: 170,
        x1: 124,
        y1: 200,
      });
    });

    it('a letra primeiro e o acento depois: o fundo continua a ser o da letra', () => {
      expect(juntos(palavra('E', 100, 114), acento(114, 124))?.caixa).toEqual({
        x0: 100,
        y0: 170,
        x1: 124,
        y1: 200,
      });
    });

    it('com os fundos iguais, fica esse fundo', () => {
      expect(juntos(palavra('AB', 100, 140, { y0: 178 }), palavra('CD', 140, 180))?.caixa).toEqual({
        x0: 100,
        y0: 178,
        x1: 180,
        y1: 200,
      });
    });

    it('com o acento primeiro, a linha fica com o fundo da letra e cola o pedaço seguinte', () => {
      // O fundo da linha é o fim de um movimento (movimentos.ts); com o do acento, ficava 8 px acima.
      const so = limparLinhas(pagina(linhaCom([acento(100, 110), palavra('E', 110, 124)])));
      expect(so.linhas[0]).toMatchObject({ texto: '´E', y0: 170, y1: 200 });
      // «ra» tem 12 px de altura: cola-se a menos de 6 px do fundo da palavra. Com o fundo do acento
      // (8 px acima), a app deixava-o à parte: «´E ra».
      const ra = palavra('ra', 124, 140, { y0: 188, y1: 200 });
      const comRa = limparLinhas(pagina(linhaCom([acento(100, 110), palavra('E', 110, 124), ra])));
      expect(textos(comRa)).toEqual([['´Era']]);
    });
  });

  it('tolerâncias coladaMinimo e coladaMaximo: junta só entre −0,5 e 0,1 × altura de distância', () => {
    // Altura 20: junta de −10 a 2 px (exclusive).
    const comDistancia = (distancia: number): string[] =>
      textos(
        limparLinhas(
          pagina(linhaCom([palavra('AB', 100, 140), palavra('CD', 140 + distancia, 180)])),
        ),
      )[0] ?? [];
    expect(comDistancia(1)).toEqual(['ABCD']);
    expect(comDistancia(3)).toEqual(['AB', 'CD']);
    expect(comDistancia(-9)).toEqual(['ABCD']);
    expect(comDistancia(-11)).toEqual(['AB', 'CD']);
  });

  it('tolerância mesmaBase: só junta com a linha de base a menos de 0,5 × altura', () => {
    const comBase = (y1: number): string[] =>
      textos(
        limparLinhas(
          pagina(linhaCom([palavra('AB', 100, 140), palavra('CD', 141, 180, { y0: y1 - 20, y1 })])),
        ),
      )[0] ?? [];
    expect(comBase(209)).toEqual(['ABCD']);
    expect(comBase(211)).toEqual(['AB', 'CD']);
  });

  it('tolerância alturaMinimaDaLinha: a altura da linha é a mediana das palavras, no mínimo 10', () => {
    const altura = (...alturas: number[]): number | undefined =>
      limparLinhas(
        pagina(
          linhaCom(alturas.map((a, i) => palavra(`P${i}`, i * 100, i * 100 + 50, { y0: 200 - a }))),
        ),
      ).linhas[0]?.altura;
    expect(altura(12, 30, 20)).toBe(20);
    expect(altura(12, 20)).toBe(20);
    expect(altura(8, 6)).toBe(10);
  });

  it('tira as palavras vazias, apara os espaços e tira as linhas que ficam vazias', () => {
    const resultado = limparLinhas(
      pagina(
        linhaCom([palavra(' ', 0, 10), palavra(' Saldo ', 100, 150)]),
        linhaCom([palavra('', 0, 10)]),
      ),
    );
    expect(textos(resultado)).toEqual([['Saldo']]);
  });

  it('ordena as palavras pelo x e as linhas pelo topo', () => {
    const resultado = limparLinhas(
      pagina(
        linhaCom([palavra('Fim', 100, 150, { y0: 380, y1: 400 })]),
        linhaCom([palavra('B', 300, 320), palavra('A', 100, 120)]),
      ),
    );
    expect(textos(resultado)).toEqual([['A', 'B'], ['Fim']]);
    expect(resultado.linhas[0]).toMatchObject({ y0: 180, y1: 200, texto: 'A B' });
  });

  it('não altera a página recebida', () => {
    const original = pagina(linhaCom([palavra('Transfer', 100, 180), palavra('ência', 181, 231)]));
    const copia = structuredClone(original);
    limparLinhas(original);
    expect(original).toEqual(copia);
  });
});

describe('TOLERANCIAS_LINHAS', () => {
  it('⚠️ guarda os valores da app Gabinete, num objeto congelado', () => {
    expect(Object.isFrozen(TOLERANCIAS_LINHAS)).toBe(true);
    expect(TOLERANCIAS_LINHAS).toEqual({
      larguraDaPagina: 1656,
      mesmaLinha: 0.5,
      negritoDuplicado: 0.4,
      coladaMinimo: -0.5,
      coladaMaximo: 0.1,
      mesmaBase: 0.5,
      alturaMinimaDaLinha: 10,
    });
  });
});
