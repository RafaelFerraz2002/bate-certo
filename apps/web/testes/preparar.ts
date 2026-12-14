// Corre antes de cada ficheiro de testes dos componentes (vitest.config.ts): sem `globals`, a
// Testing Library não limpa sozinha o que cada teste desenhou.
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// O router repõe o scroll ao mudar de página; o jsdom não sabe fazer scroll e queixa-se.
window.scrollTo = () => {};
