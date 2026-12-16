// Corre antes de cada ficheiro de testes dos componentes (vitest.config.ts).

// O router repõe o scroll ao mudar de página; o jsdom não sabe fazer scroll e queixa-se.
window.scrollTo = () => {};
