import type { ClientConfig } from '../src/database/preparar-base.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    pgApp: ClientConfig;
    pgAdmin: ClientConfig;
    pgSuperutilizador: ClientConfig;
  }
}
