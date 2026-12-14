// Ponto de entrada da web (#164): desenha a aplicação no <div id="raiz"> do index.html.
import { montar } from './app';
import './estilos.css';

const elemento = document.getElementById('raiz');

/** A aplicação desenhada (os testes desmontam-na no fim). */
export const montada = elemento ? montar(elemento) : undefined;
