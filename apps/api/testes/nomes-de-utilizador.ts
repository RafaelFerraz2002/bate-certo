// Os casos do formato do nome de utilizador (#166), partilhados pelo teste da função e pelo teste da
// verificação na base de dados: as duas têm de dizer o mesmo. Nomes inventados.

export const CASOS_DO_NOME_DE_UTILIZADOR = {
  validos: ['ana', 'ana.silva', 'joao-pereira', 'colab.2', '123', 'a.b-c', '...', 'a'.repeat(32)],
  invalidos: [
    '',
    '   ',
    'ab',
    'a'.repeat(33),
    'Ana.Silva',
    'ANA',
    'joão',
    'ana silva',
    ' ana',
    'ana ',
    'ana_silva',
    'ana@gabinete',
    'ana\tsilva',
    'ana\n',
  ],
} as const;
