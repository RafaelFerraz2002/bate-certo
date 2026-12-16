#!/usr/bin/env python3
# Gerador dos ficheiros de demonstração (#189, parte 4): uma empresa fictícia, o SAF-T de
# contabilidade de 2026 e os extratos da conta à ordem de outubro (PDF digitalizado) e de novembro
# (MT940 e PDF com texto), coerentes entre si e com os casos do guião (../LEIA-ME.md).
#
# Só dados inventados (ADR-004): a empresa, os terceiros, as moradas, os valores, o banco e o código
# do banco (9999, que não existe). Os NIF e o IBAN têm o dígito de controlo certo: o dono autorizou-os
# a 2026-12-16 e estão em scripts/dados-ficticios.txt (o gerador escreve-os no fim). Com
# --digitos-errados, saem com o dígito errado, como os do pacote dados-ficticios.
#
# Porquê Python: o PDF de um extrato tem de parecer de um banco (letras proporcionais, linhas, negrito)
# para a demo, e o repositório não tem uma biblioteca de escrita de PDF (o pdf-minimo.ts dos testes só
# escreve Courier); juntar uma ao package.json só para estes ficheiros foi rejeitado. Corre-se à mão,
# raramente, e os ficheiros gerados ficam versionados.
#
# Precisa de: Python 3.10+, reportlab e Pillow (pip install reportlab pillow) e o pdftoppm (poppler,
# brew install poppler), para a digitalização. Corre-se da raiz do repositório:
#   python3 apps/api/demonstracao/gerador/gerar.py [--digitos-errados]

from __future__ import annotations

import argparse
import datetime as dt
import io
import random
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from xml.sax.saxutils import escape

from PIL import Image, ImageFilter
from reportlab.lib.colors import Color, black, white
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen.canvas import Canvas

PASTA = Path(__file__).resolve().parent.parent

# --- A empresa, o banco e os terceiros (tudo inventado) ---------------------------------------

EMPRESA = 'Sabores da Serra Exemplo, Lda'
MORADA_EMPRESA = ('Rua do Forno Fictício, 7', '9999-101', 'Vila Exemplo')
BANCO = 'Banco Fictício de Exemplo'
BIC = 'FICTPTPL'
# PT50 + banco 9999 (não existe) + balcão 0001 + conta 01234567890 + dígitos do NIB.
BBAN_SEM_CONTROLO = '9999' + '0001' + '01234567890'
CONTA_BANCO = '12101'
OUTRA_CONTA_BANCO = '12102'
EXERCICIO = 2026

# Os 8 primeiros algarismos dos NIF; o 9.º é o de controlo (certo ou errado, conforme a opção).
# Começam por 599: os NIF de pessoas coletivas (5…) ainda não chegaram aí, por isso um NIF válido
# destes não deve ser de uma empresa real (⚠️ ninguém o confirmou; o dono autorizou-os a 2026-12-16).
NIF_EMPRESA = '59912345'
CLIENTES = {
    '2111001': ('Café Central Exemplo, Lda', '59900011', 'Praça Inventada, 1', '9999-201', 'Vila Exemplo'),
    '2111002': ('Restaurante do Largo Fictício, Lda', '59900022', 'Largo da Fonte, 3', '9999-202', 'Vila Exemplo'),
    '2111003': ('Hotel Miradouro Fictício, SA', '59900033', 'Estrada do Alto, 40', '9999-301', 'Serra Exemplo'),
    '2111004': ('Pastelaria Exemplo, Unipessoal Lda', '59900044', 'Avenida Nenhures, 12', '9999-102', 'Vila Exemplo'),
}
FORNECEDORES = {
    '2211001': ('Moagem Exemplo, Lda', '59900055', 'Zona Industrial Fictícia, lote 4', '9999-401', 'Vale Exemplo'),
    '2211002': ('Farinhas do Norte Fictícias, SA', '59900066', 'Rua do Moinho, 90', '9999-402', 'Norte Exemplo'),
    '2211003': ('Embalagens Exemplo, Lda', '59900077', 'Rua do Cartão, 5', '9999-403', 'Vale Exemplo'),
    '2211004': ('Eletricidade Exemplo, SA', '59900088', 'Avenida da Energia, 100', '9999-501', 'Cidade Exemplo'),
    '2211005': ('Telecomunicações Exemplo, SA', '59900099', 'Rua das Antenas, 8', '9999-502', 'Cidade Exemplo'),
    '2211006': ('Seguros Exemplo, SA', '59900110', 'Rua da Apólice, 21', '9999-503', 'Cidade Exemplo'),
}

# O plano de contas: (conta, descrição, categoria, conta-mãe, código de taxonomia). Só as contas 12,
# 21 e 22 levam o código de taxonomia (2, 10 e 37, os do SAF-T de referência do repositório); as
# outras ficam sem ele, para não se inventar códigos.
PLANO = [
    ('12', 'Depósitos à ordem', 'GR', None, None),
    ('121', 'Bancos', 'GA', '12', None),
    (CONTA_BANCO, f'{BANCO} c/ 1234567890', 'GM', '121', '2'),
    (OUTRA_CONTA_BANCO, 'Banco do Vale Fictício c/ 5556667778', 'GM', '121', '2'),
    ('21', 'Clientes', 'GR', None, None),
    ('211', 'Clientes c/c', 'GA', '21', None),
    ('2111', 'Clientes gerais', 'GA', '211', None),
    *[(c, n[0], 'GM', '2111', '10') for c, n in CLIENTES.items()],
    ('22', 'Fornecedores', 'GR', None, None),
    ('221', 'Fornecedores c/c', 'GA', '22', None),
    ('2211', 'Fornecedores gerais', 'GA', '221', None),
    *[(c, n[0], 'GM', '2211', '37') for c, n in FORNECEDORES.items()],
    ('23', 'Pessoal', 'GR', None, None),
    ('231', 'Remunerações a pagar', 'GM', '23', None),
    ('24', 'Estado e outros entes públicos', 'GR', None, None),
    ('242', 'Retenção de impostos sobre rendimentos', 'GM', '24', None),
    ('243', 'Imposto sobre o valor acrescentado', 'GA', '24', None),
    ('2432', 'IVA dedutível', 'GM', '243', None),
    ('2433', 'IVA liquidado', 'GM', '243', None),
    ('245', 'Contribuições para a Segurança Social', 'GM', '24', None),
    ('31', 'Compras', 'GR', None, None),
    ('312', 'Matérias-primas, subsidiárias e de consumo', 'GM', '31', None),
    ('62', 'Fornecimentos e serviços externos', 'GR', None, None),
    ('6241', 'Eletricidade', 'GM', '62', None),
    ('6262', 'Comunicação', 'GM', '62', None),
    ('6263', 'Seguros', 'GM', '62', None),
    ('6268', 'Outros serviços', 'GM', '62', None),
    ('63', 'Gastos com o pessoal', 'GR', None, None),
    ('632', 'Remunerações do pessoal', 'GM', '63', None),
    ('68', 'Outros gastos', 'GR', None, None),
    ('681', 'Impostos', 'GM', '68', None),
    ('56', 'Resultados transitados', 'GM', None, None),
    ('71', 'Vendas', 'GR', None, None),
    ('711', 'Vendas de produtos', 'GM', '71', None),
]
# Os saldos de abertura, em cêntimos, a 1 de janeiro (débito menos crédito). Simplificado: só os
# bancos e, do outro lado, os resultados transitados.
ABERTURA = {CONTA_BANCO: 1_523_047, OUTRA_CONTA_BANCO: 412_380}
ABERTURA['56'] = -sum(ABERTURA.values())

DIARIOS = {'1': 'Vendas', '2': 'Compras', '3': 'Bancos', '4': 'Pessoal', '5': 'Operações diversas'}

IVA_VENDAS = 6  # % (pão e pastelaria, fictício)
IVA_COMPRAS = 23

# --- Os movimentos da conta 12101 desenhados para o guião ---------------------------------------


@dataclass
class Caso:
    """Um movimento do banco e/ou uma linha da conta 12101, com o que o lançamento leva."""

    valor: int  # cêntimos, R5: positivo entra, negativo sai
    banco: dt.date | None  # a data do movimento no banco (None: não aparece no banco)
    descritivo: str  # o descritivo do banco
    contab: dt.date | None  # a data do lançamento (None: não está lançado)
    descricao: str  # a descrição da linha na contabilidade
    tipo: str  # cliente, fornecedor, tpa, ordenados, seg-social, comissao, selo
    terceiro: str | None = None  # a conta 21/22, se for o caso
    valor_contab: int | None = None  # se a contabilidade tiver outro valor (erro de propósito)
    data_valor: dt.date | None = None
    grupo: list[tuple[int, str, str]] = field(default_factory=list)  # pagamento agrupado
    doc: str = ''


D = dt.date

OUTUBRO = [
    Caso(153_240, D(2026, 10, 2), 'TRF RECEBIDA CAFE CENTRAL EXEMPLO', D(2026, 10, 2), 'Recebimento Café Central Exemplo', 'cliente', '2111001'),
    Caso(-28_715, D(2026, 10, 3), 'PAG SERV ELETRICIDADE EXEMPLO', D(2026, 10, 2), 'Pagamento Eletricidade Exemplo setembro', 'fornecedor', '2211004'),
    Caso(70_285, D(2026, 10, 6), 'TPA VENDAS 05/10', D(2026, 10, 5), 'Vendas TPA 05/10', 'tpa', data_valor=D(2026, 10, 7)),
    Caso(-107_820, D(2026, 10, 9), 'PAG FORNECEDOR FARINHAS DO NORTE', D(2026, 10, 9), 'Pagamento Farinhas do Norte Fictícias', 'fornecedor', '2211002'),
    Caso(204_500, D(2026, 10, 13), 'TRF RECEBIDA HOTEL MIRADOURO', D(2026, 10, 13), 'Recebimento Hotel Miradouro Fictício', 'cliente', '2111003'),
    Caso(-9_499, D(2026, 10, 15), 'DD TELECOMUNICACOES EXEMPLO', D(2026, 10, 15), 'Telecomunicações Exemplo outubro', 'fornecedor', '2211005'),
    Caso(84_530, D(2026, 10, 17), 'TPA VENDAS 16/10', D(2026, 10, 16), 'Vendas TPA 16/10', 'tpa'),
    Caso(0, D(2026, 10, 20), 'PAG ESTADO DUC SEG SOCIAL', D(2026, 10, 20), 'Segurança Social setembro', 'seg-social'),
    Caso(-61_240, D(2026, 10, 22), 'PAG FORNECEDOR EMBALAGENS EXEMPLO', D(2026, 10, 22), 'Pagamento Embalagens Exemplo', 'fornecedor', '2211003'),
    Caso(128_890, D(2026, 10, 24), 'TRF RECEBIDA RESTAURANTE DO LARGO', D(2026, 10, 23), 'Recebimento Restaurante do Largo Fictício', 'cliente', '2111002'),
    Caso(-481_560, D(2026, 10, 27), 'TRF SEPA ORDENADOS OUT', D(2026, 10, 27), 'Ordenados outubro', 'ordenados'),
    # O cheque passado a 28/10 só é descontado a 06/11: pendente no fim de outubro.
    Caso(-85_000, D(2026, 11, 6), 'CHEQUE 0000123', D(2026, 10, 28), 'Cheque n.º 0000123 Farinhas do Norte', 'fornecedor', '2211002', doc='CH 0000123'),
    Caso(-520, D(2026, 10, 30), 'COMISSAO MANUTENCAO CONTA', D(2026, 10, 30), 'Comissão de manutenção outubro', 'comissao'),
    Caso(-21, D(2026, 10, 30), 'IMPOSTO SELO S/ COMISSAO', D(2026, 10, 30), 'Imposto do selo s/ comissão outubro', 'selo'),
]

NOVEMBRO = [
    Caso(184_560, D(2026, 11, 2), 'TRF RECEBIDA CAFE CENTRAL EXEMPLO', D(2026, 11, 2), 'Recebimento Café Central Exemplo', 'cliente', '2111001'),
    Caso(-31_248, D(2026, 11, 3), 'PAG SERV ELETRICIDADE EXEMPLO', D(2026, 11, 3), 'Pagamento Eletricidade Exemplo outubro', 'fornecedor', '2211004'),
    Caso(62_435, D(2026, 11, 4), 'TPA VENDAS 03/11', D(2026, 11, 3), 'Vendas TPA 03/11', 'tpa', data_valor=D(2026, 11, 5)),
    Caso(-14_590, D(2026, 11, 9), 'DD SEGURO MULTIRRISCOS EXEMPLO', D(2026, 11, 9), 'Seguro multirriscos Seguros Exemplo', 'fornecedor', '2211006'),
    # Pagamento agrupado: uma transferência do banco paga três faturas lançadas à parte.
    Caso(-347_040, D(2026, 11, 10), 'TRF SEPA LOTE FORNECEDORES 11-2026', D(2026, 11, 10), '', 'lote', grupo=[
        (-123_000, '2211002', 'Pagamento Farinhas do Norte Fictícias'),
        (-161_590, '2211001', 'Pagamento Moagem Exemplo'),
        (-62_450, '2211003', 'Pagamento Embalagens Exemplo'),
    ]),
    Caso(231_875, D(2026, 11, 12), 'TRF RECEBIDA RESTAURANTE DO LARGO', D(2026, 11, 12), 'Recebimento Restaurante do Largo Fictício', 'cliente', '2111002'),
    # Dígitos trocados: o banco pagou 1.254,80 e lançou-se 1.245,80.
    Caso(-125_480, D(2026, 11, 13), 'PAG FORNECEDOR MOAGEM EXEMPLO', D(2026, 11, 13), 'Pagamento Moagem Exemplo', 'fornecedor', '2211001', valor_contab=-124_580),
    Caso(98_710, D(2026, 11, 16), 'TPA VENDAS 15/11', D(2026, 11, 15), 'Vendas TPA 15/11', 'tpa'),
    # Sinal trocado: o recebimento foi lançado como pagamento.
    Caso(56_000, D(2026, 11, 17), 'TRF RECEBIDA HOTEL MIRADOURO', D(2026, 11, 17), 'Recebimento Hotel Miradouro Fictício', 'cliente', '2111003', valor_contab=-56_000),
    # Lançamento duplicado: o débito direto foi lançado duas vezes (19/11 e 20/11).
    Caso(-8_999, D(2026, 11, 19), 'DD TELECOMUNICACOES EXEMPLO', D(2026, 11, 19), 'Telecomunicações Exemplo novembro', 'fornecedor', '2211005'),
    Caso(0, D(2026, 11, 20), 'PAG ESTADO DUC SEG SOCIAL', D(2026, 11, 20), 'Segurança Social outubro', 'seg-social'),
    Caso(310_200, D(2026, 11, 24), 'TRF RECEBIDA PASTELARIA EXEMPLO', D(2026, 11, 24), 'Recebimento Pastelaria Exemplo', 'cliente', '2111004'),
    # Cheque por descontar: passado a 25/11, o banco ainda não o mostra a 30/11.
    Caso(-215_000, None, '', D(2026, 11, 25), 'Cheque n.º 0000131 Embalagens Exemplo', 'fornecedor', '2211003', doc='CH 0000131'),
    Caso(-487_230, D(2026, 11, 27), 'TRF SEPA ORDENADOS NOV', D(2026, 11, 27), 'Ordenados novembro', 'ordenados'),
    # Lançado mais tarde: as vendas de 27/11 entram no banco a 28/11 e na contabilidade a 02/12.
    Caso(41_260, D(2026, 11, 28), 'TPA VENDAS 27/11', D(2026, 12, 2), 'Vendas TPA 27/11', 'tpa', data_valor=D(2026, 11, 30)),
    # Comissão por lançar: o banco cobrou-a a 30/11 e a contabilidade ainda não a tem.
    Caso(-780, D(2026, 11, 30), 'COMISSAO MANUTENCAO CONTA', None, '', 'comissao'),
    Caso(-31, D(2026, 11, 30), 'IMPOSTO SELO S/ COMISSAO', None, '', 'selo'),
]
DUPLICADO = Caso(-8_999, None, '', D(2026, 11, 20), 'Telecomunicações Exemplo novembro', 'fornecedor', '2211005')

DEZEMBRO = [
    Caso(-29_864, None, '', D(2026, 12, 3), 'Pagamento Eletricidade Exemplo novembro', 'fornecedor', '2211004'),
    Caso(141_025, None, '', D(2026, 12, 4), 'Recebimento Café Central Exemplo', 'cliente', '2111001'),
    Caso(-94_010, None, '', D(2026, 12, 9), 'Pagamento Farinhas do Norte Fictícias', 'fornecedor', '2211002'),
    Caso(73_345, None, '', D(2026, 12, 11), 'Vendas TPA 10/12', 'tpa'),
]

# --- Números de identificação ------------------------------------------------------------------


def controlo_nif(oito: str) -> int:
    soma = sum(int(a) * (9 - i) for i, a in enumerate(oito))
    resto = soma % 11
    return 0 if resto < 2 else 11 - resto


def nif(oito: str, validos: bool) -> str:
    certo = controlo_nif(oito)
    return f'{oito}{certo if validos else (certo + 3) % 10}'


def iban(validos: bool) -> str:
    # O NIB (os 21 algarismos) tem os 2 últimos de controlo: 98 − (BBAN × 100 mod 97). Com eles
    # certos, o IBAN português é sempre PT50.
    certo = 98 - (int(BBAN_SEM_CONTROLO) * 100) % 97
    controlo = certo if validos else (certo + 1) % 97
    return f'PT50{BBAN_SEM_CONTROLO}{controlo:02d}'


def iban_impresso(texto: str) -> str:
    return ' '.join(texto[i : i + 4] for i in range(0, len(texto), 4))


# --- Formatação ----------------------------------------------------------------------------------


def euros_saft(c: int) -> str:
    return f'{abs(c) // 100}.{abs(c) % 100:02d}'


def euros_pt(c: int) -> str:
    inteiros = f'{abs(c) // 100:,}'.replace(',', '.')
    return f'{"-" if c < 0 else ""}{inteiros},{abs(c) % 100:02d}'


def euros_mt940(c: int) -> str:
    return f'{abs(c) // 100},{abs(c) % 100:02d}'


def data_pt(d: dt.date) -> str:
    return d.strftime('%d-%m-%Y')


# --- Os lançamentos ------------------------------------------------------------------------------


@dataclass
class Linha:
    conta: str
    lado: str  # D ou C
    valor: int  # cêntimos, sempre positivo
    descricao: str


@dataclass
class Lancamento:
    data: dt.date
    diario: str
    descricao: str
    doc: str
    linhas: list[Linha]


def iva_de(total: int, taxa: int) -> tuple[int, int]:
    base = round(total * 100 / (100 + taxa))
    return base, total - base


class Contabilidade:
    def __init__(self) -> None:
        self.lancamentos: list[Lancamento] = []
        self.numeros: dict[str, int] = {}
        self.ordenados: dict[int, int] = {}  # mês → líquido pago

    def documento(self, serie: str) -> str:
        self.numeros[serie] = self.numeros.get(serie, 0) + 1
        return f'{serie} {EXERCICIO}/{self.numeros[serie]}'

    def lancar(self, data: dt.date, diario: str, descricao: str, linhas: list[Linha], doc: str = '') -> None:
        debito = sum(l.valor for l in linhas if l.lado == 'D')
        credito = sum(l.valor for l in linhas if l.lado == 'C')
        assert debito == credito, (descricao, debito, credito)
        self.lancamentos.append(Lancamento(data, diario, descricao, doc, linhas))

    def fatura_venda(self, data: dt.date, cliente: str, total: int) -> None:
        data = max(data, D(EXERCICIO, 1, 2))  # as faturas ficam dentro do exercício
        base, iva = iva_de(total, IVA_VENDAS)
        nome = CLIENTES[cliente][0]
        doc = self.documento('FT')
        self.lancar(data, '1', f'Fatura {doc} {nome}', [
            Linha(cliente, 'D', total, f'Fatura {doc}'),
            Linha('711', 'C', base, f'Fatura {doc}'),
            Linha('2433', 'C', iva, f'Fatura {doc}'),
        ], doc)

    def fatura_compra(self, data: dt.date, fornecedor: str, total: int) -> None:
        data = max(data, D(EXERCICIO, 1, 2))
        nome = FORNECEDORES[fornecedor][0]
        gasto = {'2211004': '6241', '2211005': '6262', '2211006': '6263'}.get(fornecedor, '312')
        base, iva = iva_de(total, IVA_COMPRAS)
        doc = f'VFA {fornecedor[-2:]}/{self.numeros.setdefault("VFA" + fornecedor, 0) + 101}'
        self.numeros['VFA' + fornecedor] += 1
        self.lancar(data, '2', f'Fatura de {nome}', [
            Linha(gasto, 'D', base, f'Fatura {doc}'),
            Linha('2432', 'D', iva, f'Fatura {doc}'),
            Linha(fornecedor, 'C', total, f'Fatura {doc}'),
        ], doc)

    def processar_ordenados(self, mes: int, liquido: int) -> None:
        bruto = round(liquido / 0.78)
        ss = round(bruto * 0.11)
        irs = bruto - liquido - ss
        fim = (D(EXERCICIO, mes + 1, 1) if mes < 12 else D(EXERCICIO + 1, 1, 1)) - dt.timedelta(days=1)
        data = min(fim, D(EXERCICIO, mes, 25))
        encargos = round(bruto * 0.2375)
        self.ordenados[mes] = ss + encargos
        self.lancar(data, '4', f'Processamento de ordenados {mes:02d}/{EXERCICIO}', [
            Linha('632', 'D', bruto, 'Remunerações'),
            Linha('632', 'D', encargos, 'Encargos sobre remunerações'),
            Linha('231', 'C', liquido, 'Líquido a pagar'),
            Linha('245', 'C', ss + encargos, 'Segurança Social'),
            Linha('242', 'C', irs, 'Retenção de IRS'),
        ], self.documento('PO'))

    def movimento_banco(self, caso: Caso, conta: str = CONTA_BANCO) -> None:
        """O lançamento de um movimento da conta bancária (e o documento de origem, antes)."""
        assert caso.contab is not None
        data = caso.contab
        if caso.tipo == 'lote':
            for valor, fornecedor, descricao in caso.grupo:
                self.fatura_compra(data - dt.timedelta(days=18), fornecedor, -valor)
            self.lancar(data, '3', 'Pagamento a fornecedores', [
                *[Linha(f, 'D', -v, d) for v, f, d in caso.grupo],
                *[Linha(conta, 'C', -v, d) for v, f, d in caso.grupo],
            ], self.documento('PAG'))
            return
        valor = caso.valor if caso.valor_contab is None else caso.valor_contab
        lado_banco = 'D' if valor > 0 else 'C'
        outro = 'C' if lado_banco == 'D' else 'D'
        montante = abs(valor)
        if caso.tipo == 'cliente':
            assert caso.terceiro
            if caso.valor_contab is None or caso.valor_contab > 0:
                self.fatura_venda(data - dt.timedelta(days=20), caso.terceiro, montante)
            contrapartida = caso.terceiro
            doc = caso.doc or self.documento('REC')
        elif caso.tipo == 'fornecedor':
            assert caso.terceiro
            self.fatura_compra(data - dt.timedelta(days=15), caso.terceiro, montante)
            contrapartida = caso.terceiro
            doc = caso.doc or self.documento('PAG')
        elif caso.tipo == 'tpa':
            base, iva = iva_de(montante, IVA_VENDAS)
            doc = self.documento('VD')
            self.lancar(data, '3', caso.descricao, [
                Linha(conta, 'D', montante, caso.descricao),
                Linha('711', 'C', base, caso.descricao),
                Linha('2433', 'C', iva, caso.descricao),
            ], doc)
            return
        elif caso.tipo == 'ordenados':
            self.processar_ordenados(data.month, montante)
            contrapartida = '231'
            doc = self.documento('PAG')
        elif caso.tipo == 'seg-social':
            contrapartida = '245'
            doc = self.documento('DUC')
        elif caso.tipo == 'comissao':
            contrapartida = '6268'
            doc = self.documento('ND')
        elif caso.tipo == 'selo':
            contrapartida = '681'
            doc = self.documento('ND')
        else:
            raise ValueError(caso.tipo)
        # O sinal trocado: o recebimento lançado como pagamento (a fatura não existe, o cliente fica
        # com um débito a mais; é o erro que o guião mostra).
        self.lancar(data, '3', caso.descricao, [
            Linha(conta, lado_banco, montante, caso.descricao),
            Linha(contrapartida, outro, montante, caso.descricao),
        ], doc)


# --- Os meses antes de outubro (só na contabilidade) ---------------------------------------------


def meses_anteriores(rng: random.Random, usados: set[int]) -> list[Caso]:
    """De janeiro a setembro: recebimentos, pagamentos, vendas TPA, ordenados e Segurança Social."""

    def valor_unico(minimo: int, maximo: int) -> int:
        while True:
            v = rng.randint(minimo, maximo)
            if v not in usados:
                usados.add(v)
                return v

    casos: list[Caso] = []
    for mes in range(1, 10):
        def dia(d: int) -> dt.date:
            data = D(EXERCICIO, mes, d)
            while data.weekday() >= 5:
                data += dt.timedelta(days=1)
            return data

        for cliente, d in zip(CLIENTES, (3, 11, 14, 24)):
            casos.append(Caso(valor_unico(120_000, 380_000), None, '', dia(d), f'Recebimento {CLIENTES[cliente][0].split(",")[0]}', 'cliente', cliente))
        for d in (6, 16, 26):
            casos.append(Caso(valor_unico(60_000, 140_000), None, '', dia(d), f'Vendas TPA {dia(d).day - 1:02d}/{mes:02d}', 'tpa'))
        for fornecedor, d in (('2211001', 9), ('2211002', 13), ('2211003', 21)):
            casos.append(Caso(-valor_unico(40_000, 190_000), None, '', dia(d), f'Pagamento {FORNECEDORES[fornecedor][0].split(",")[0]}', 'fornecedor', fornecedor))
        casos.append(Caso(-valor_unico(24_000, 36_000), None, '', dia(4), 'Pagamento Eletricidade Exemplo', 'fornecedor', '2211004'))
        casos.append(Caso(-valor_unico(9_000, 9_800), None, '', dia(15), 'Telecomunicações Exemplo', 'fornecedor', '2211005'))
        casos.append(Caso(-valor_unico(470_000, 490_000), None, '', dia(27), 'Ordenados', 'ordenados'))
        casos.append(Caso(-valor_unico(500, 650), None, '', dia(28), 'Comissão de manutenção', 'comissao'))
    return casos


# --- O SAF-T -------------------------------------------------------------------------------------


def escrever_saft(contab: Contabilidade, validos: bool) -> str:
    movimentos: dict[str, int] = {}
    for l in (l for lanc in contab.lancamentos for l in lanc.linhas):
        movimentos[l.conta] = movimentos.get(l.conta, 0) + (l.valor if l.lado == 'D' else -l.valor)
    filhos: dict[str, list[str]] = {}
    for conta, _, _, mae, _ in PLANO:
        if mae:
            filhos.setdefault(mae, []).append(conta)

    def saldo(conta: str, abertura: bool) -> int:
        if conta in filhos:
            return sum(saldo(f, abertura) for f in filhos[conta])
        inicial = ABERTURA.get(conta, 0)
        return inicial if abertura else inicial + movimentos.get(conta, 0)

    x: list[str] = []
    a = x.append
    a('<?xml version="1.0" encoding="UTF-8"?>')
    a('<!-- SAF-T de contabilidade FICTÍCIO, gerado para a demonstração do Bate Certo')
    a('     (apps/api/demonstracao/gerador/gerar.py). Empresa, terceiros, moradas, NIF e valores')
    a('     inventados (ADR-004). Plano de contas simplificado. -->')
    a('<AuditFile xmlns="urn:OECD:StandardAuditFile-Tax:PT_1.04_01">')
    a('  <Header>')
    for tag, valor in [
        ('AuditFileVersion', '1.04_01'),
        ('CompanyID', 'Conservatória Fictícia 51234'),
        ('TaxRegistrationNumber', nif(NIF_EMPRESA, validos)),
        ('TaxAccountingBasis', 'C'),
        ('CompanyName', EMPRESA),
    ]:
        a(f'    <{tag}>{escape(valor)}</{tag}>')
    a('    <CompanyAddress>')
    a(f'      <AddressDetail>{escape(MORADA_EMPRESA[0])}</AddressDetail>')
    a(f'      <City>{escape(MORADA_EMPRESA[2])}</City>')
    a(f'      <PostalCode>{MORADA_EMPRESA[1]}</PostalCode>')
    a('      <Country>PT</Country>')
    a('    </CompanyAddress>')
    for tag, valor in [
        ('FiscalYear', str(EXERCICIO)),
        ('StartDate', f'{EXERCICIO}-01-01'),
        ('EndDate', f'{EXERCICIO}-12-31'),
        ('CurrencyCode', 'EUR'),
        ('DateCreated', f'{EXERCICIO}-12-12'),
        ('TaxEntity', 'Global'),
        ('ProductCompanyTaxID', nif('59999999', validos)),
        ('SoftwareCertificateNumber', '0'),
        ('ProductID', 'Programa de Contabilidade Fictício/Exemplo'),
        ('ProductVersion', '1.0'),
    ]:
        a(f'    <{tag}>{escape(valor)}</{tag}>')
    a('  </Header>')
    a('  <MasterFiles>')
    a('    <GeneralLedgerAccounts>')
    a('      <TaxonomyReference>S</TaxonomyReference>')
    for conta, descricao, categoria, mae, taxonomia in PLANO:
        ab = saldo(conta, True)
        fe = saldo(conta, False)
        a('      <Account>')
        a(f'        <AccountID>{conta}</AccountID>')
        a(f'        <AccountDescription>{escape(descricao)}</AccountDescription>')
        a(f'        <OpeningDebitBalance>{euros_saft(max(ab, 0))}</OpeningDebitBalance>')
        a(f'        <OpeningCreditBalance>{euros_saft(max(-ab, 0))}</OpeningCreditBalance>')
        a(f'        <ClosingDebitBalance>{euros_saft(max(fe, 0))}</ClosingDebitBalance>')
        a(f'        <ClosingCreditBalance>{euros_saft(max(-fe, 0))}</ClosingCreditBalance>')
        a(f'        <GroupingCategory>{categoria}</GroupingCategory>')
        if mae:
            a(f'        <GroupingCode>{mae}</GroupingCode>')
        if taxonomia:
            a(f'        <TaxonomyCode>{taxonomia}</TaxonomyCode>')
        a('      </Account>')
    a('    </GeneralLedgerAccounts>')
    for tipo, terceiros in (('Customer', CLIENTES), ('Supplier', FORNECEDORES)):
        for i, (conta, (nome, oito, morada, postal, cidade)) in enumerate(terceiros.items(), 1):
            a(f'    <{tipo}>')
            a(f'      <{tipo}ID>{tipo[0]}{i}</{tipo}ID>')
            a(f'      <AccountID>{conta}</AccountID>')
            a(f'      <{tipo}TaxID>{nif(oito, validos)}</{tipo}TaxID>')
            a(f'      <CompanyName>{escape(nome)}</CompanyName>')
            a('      <BillingAddress>')
            a(f'        <AddressDetail>{escape(morada)}</AddressDetail>')
            a(f'        <City>{escape(cidade)}</City>')
            a(f'        <PostalCode>{postal}</PostalCode>')
            a('        <Country>PT</Country>')
            a('      </BillingAddress>')
            a('      <SelfBillingIndicator>0</SelfBillingIndicator>')
            a(f'    </{tipo}>')
    a('  </MasterFiles>')
    debito = sum(l.valor for lanc in contab.lancamentos for l in lanc.linhas if l.lado == 'D')
    a('  <GeneralLedgerEntries>')
    a(f'    <NumberOfEntries>{len(contab.lancamentos)}</NumberOfEntries>')
    a(f'    <TotalDebit>{euros_saft(debito)}</TotalDebit>')
    a(f'    <TotalCredit>{euros_saft(debito)}</TotalCredit>')
    for diario, nome in DIARIOS.items():
        lancs = sorted((l for l in contab.lancamentos if l.diario == diario), key=lambda l: l.data)
        if not lancs:
            continue
        a('    <Journal>')
        a(f'      <JournalID>{diario}</JournalID>')
        a(f'      <Description>{nome}</Description>')
        for n, lanc in enumerate(lancs, 1):
            data = lanc.data.isoformat()
            a('      <Transaction>')
            a(f'        <TransactionID>{data} {diario} {n}</TransactionID>')
            a(f'        <Period>{lanc.data.month}</Period>')
            a(f'        <TransactionDate>{data}</TransactionDate>')
            a('        <SourceID>Demo</SourceID>')
            a(f'        <Description>{escape(lanc.descricao)}</Description>')
            a(f'        <DocArchivalNumber>{escape(lanc.doc or str(n))}</DocArchivalNumber>')
            a('        <TransactionType>N</TransactionType>')
            a(f'        <GLPostingDate>{data}</GLPostingDate>')
            a('        <Lines>')
            for r, linha in enumerate(sorted(lanc.linhas, key=lambda l: l.lado != 'D'), 1):
                tag = 'DebitLine' if linha.lado == 'D' else 'CreditLine'
                montante = 'DebitAmount' if linha.lado == 'D' else 'CreditAmount'
                a(f'          <{tag}>')
                a(f'            <RecordID>{r}</RecordID>')
                a(f'            <AccountID>{linha.conta}</AccountID>')
                a(f'            <SourceDocumentID>{escape(lanc.doc or str(n))}</SourceDocumentID>')
                a(f'            <SystemEntryDate>{data}T10:00:00</SystemEntryDate>')
                a(f'            <Description>{escape(linha.descricao)}</Description>')
                a(f'            <{montante}>{euros_saft(linha.valor)}</{montante}>')
                a(f'          </{tag}>')
            a('        </Lines>')
            a('      </Transaction>')
        a('    </Journal>')
    a('  </GeneralLedgerEntries>')
    a('</AuditFile>')
    return '\n'.join(x) + '\n'


# --- Os extratos ---------------------------------------------------------------------------------


@dataclass
class Movimento:
    data: dt.date
    data_valor: dt.date
    valor: int
    descritivo: str
    saldo: int = 0


def movimentos_do_mes(casos: list[Caso], mes: int, saldo_inicial: int) -> list[Movimento]:
    lista = sorted(
        (Movimento(c.banco, c.data_valor or c.banco, c.valor, c.descritivo) for c in casos if c.banco and c.banco.month == mes),
        key=lambda m: m.data,
    )
    saldo = saldo_inicial
    for m in lista:
        saldo += m.valor
        m.saldo = saldo
    return lista


def escrever_mt940(movimentos: list[Movimento], inicio: dt.date, fim: dt.date, saldo_inicial: int, numero: int, iban_texto: str) -> str:
    def lado(c: int) -> str:
        return 'C' if c >= 0 else 'D'

    linhas = [
        f':20:BFE{fim:%Y%m%d}{numero:03d}',
        f':25:{iban_texto}',
        f':28C:{numero}/1',
        f':60F:{lado(saldo_inicial)}{inicio - dt.timedelta(days=1):%y%m%d}EUR{euros_mt940(saldo_inicial)}',
    ]
    for i, m in enumerate(movimentos, 1):
        codigo = 'NCHK' if m.descritivo.startswith('CHEQUE') else 'NCHG' if 'COMISSAO' in m.descritivo or 'SELO' in m.descritivo else 'NDDT' if m.descritivo.startswith('DD ') else 'NTRF'
        linhas.append(f':61:{m.data_valor:%y%m%d}{m.data:%m%d}{lado(m.valor)}{euros_mt940(m.valor)}{codigo}NONREF//{fim:%y%m}{i:04d}')
        linhas.append(f':86:{m.descritivo}')
    final = movimentos[-1].saldo if movimentos else saldo_inicial
    linhas.append(f':62F:{lado(final)}{fim:%y%m%d}EUR{euros_mt940(final)}')
    linhas.append(f':64:{lado(final)}{fim:%y%m%d}EUR{euros_mt940(final)}')
    linhas.append('-')
    return '\r\n'.join(linhas) + '\r\n'


CINZA = Color(0.35, 0.35, 0.35)
FUNDO = Color(0.92, 0.94, 0.96)
AZUL = Color(0.08, 0.2, 0.38)

# As colunas, em pontos (A4 tem 595 de largura): as do texto pela esquerda, as dos montantes pela
# direita. As mesmas proporções das páginas do gerador de dados fictícios (paginas-formatar.ts).
X_DATA, X_VALOR, X_DESCRITIVO = 34, 96, 158
X_DEBITO, X_CREDITO, X_SALDO = 418, 490, 562
POR_PAGINA = 30


def pdf_extrato(movimentos: list[Movimento], inicio: dt.date, fim: dt.date, saldo_inicial: int, numero: int, iban_texto: str) -> bytes:
    buffer = io.BytesIO()
    c = Canvas(buffer, pagesize=A4, invariant=1)
    c.setTitle(f'Extrato fictício n.º {numero}/{fim.year}')
    c.setAuthor(BANCO)
    largura, altura = A4
    paginas = [movimentos[i : i + POR_PAGINA] for i in range(0, max(len(movimentos), 1), POR_PAGINA)]
    saldo = saldo_inicial
    for p, troco in enumerate(paginas, 1):
        y = altura - 52
        c.setFillColor(AZUL)
        c.rect(0, altura - 70, largura, 70, stroke=0, fill=1)
        c.setFillColor(white)
        c.setFont('Helvetica-Bold', 17)
        c.drawString(X_DATA, y, BANCO)
        c.setFont('Helvetica', 8)
        c.drawRightString(X_SALDO, y + 4, 'Documento fictício para demonstração.')
        c.drawRightString(X_SALDO, y - 7, 'Não é um extrato verdadeiro.')
        c.setFillColor(black)
        y = altura - 98
        c.setFont('Helvetica-Bold', 12)
        c.drawString(X_DATA, y, 'Extrato de conta à ordem')
        c.setFont('Helvetica', 9)
        c.drawRightString(X_SALDO, y, f'Página {p} de {len(paginas)}')
        if p == 1:
            y -= 24
            c.setFont('Helvetica-Bold', 9)
            c.drawString(X_DATA, y, EMPRESA)
            c.setFont('Helvetica', 9)
            c.drawString(X_DATA, y - 12, MORADA_EMPRESA[0])
            c.drawString(X_DATA, y - 24, f'{MORADA_EMPRESA[1]} {MORADA_EMPRESA[2]}')
            c.drawString(330, y, f'IBAN {iban_impresso(iban_texto)}')
            c.drawString(330, y - 12, f'BIC {BIC}')
            c.drawString(330, y - 24, f'Extrato n.º {numero}/{fim.year}')
            y -= 48
            c.drawString(X_DATA, y, f'Período {data_pt(inicio)} a {data_pt(fim)}')
            y -= 26
            c.setFont('Helvetica-Bold', 9)
            c.drawString(X_DATA, y, 'SALDO ANTERIOR')
            c.drawRightString(X_SALDO, y, euros_pt(saldo))
        else:
            y -= 26
            c.setFont('Helvetica-Bold', 9)
            c.drawString(X_DATA, y, 'TRANSPORTE')
            c.drawRightString(X_SALDO, y, euros_pt(saldo))
        # Mais de 2,6 linhas entre o saldo e os títulos: senão, o leitor junta-os no cabeçalho da
        # tabela (GEOMETRIA_EXTRATO.distanciaNoCabecalho) e o saldo anterior não se lê.
        y -= 34
        c.setFillColor(FUNDO)
        c.rect(X_DATA - 6, y - 5, X_SALDO - X_DATA + 12, 17, stroke=0, fill=1)
        c.setFillColor(black)
        c.setFont('Helvetica-Bold', 9)
        c.drawString(X_DATA, y, 'Data Mov.')
        c.drawString(X_VALOR, y, 'Data Valor')
        c.drawString(X_DESCRITIVO, y, 'Descritivo')
        c.drawRightString(X_DEBITO, y, 'Débito')
        c.drawRightString(X_CREDITO, y, 'Crédito')
        c.drawRightString(X_SALDO, y, 'Saldo')
        c.setFont('Helvetica', 9)
        for m in troco:
            y -= 16
            c.drawString(X_DATA, y, data_pt(m.data))
            c.drawString(X_VALOR, y, data_pt(m.data_valor))
            c.drawString(X_DESCRITIVO, y, m.descritivo)
            c.drawRightString(X_DEBITO if m.valor < 0 else X_CREDITO, y, euros_pt(abs(m.valor)))
            c.drawRightString(X_SALDO, y, euros_pt(m.saldo))
            saldo = m.saldo
        y -= 8
        c.setStrokeColor(CINZA)
        c.setLineWidth(0.5)
        c.line(X_DATA - 6, y, X_SALDO + 6, y)
        y -= 16
        c.setFont('Helvetica-Bold', 9)
        ultima = p == len(paginas)
        c.drawString(X_DATA, y, 'SALDO FINAL' if ultima else 'A TRANSPORTAR')
        c.drawRightString(X_SALDO, y, euros_pt(saldo))
        c.setFont('Helvetica', 7)
        c.setFillColor(CINZA)
        c.drawString(X_DATA, 30, f'{BANCO} · Rua Inventada, 1 · {MORADA_EMPRESA[2]} · Exemplo sem valor legal.')
        c.setFillColor(black)
        c.showPage()
    c.save()
    return buffer.getvalue()


def digitalizar(pdf: bytes, semente: int) -> bytes:
    """Como se o extrato tivesse sido impresso e passado no scanner: uma imagem por página, sem texto."""
    rng = random.Random(semente)
    with tempfile.TemporaryDirectory() as pasta:
        origem = Path(pasta) / 'extrato.pdf'
        origem.write_bytes(pdf)
        subprocess.run(['pdftoppm', '-r', '200', '-gray', '-png', str(origem), str(Path(pasta) / 'p')], check=True)
        imagens = []
        for png in sorted(Path(pasta).glob('p-*.png')):
            img = Image.open(png).convert('L')
            img = img.rotate(rng.uniform(-0.4, 0.4), resample=Image.BICUBIC, expand=False, fillcolor=255)
            img = img.filter(ImageFilter.GaussianBlur(0.4))
            pixeis = img.load()
            w, h = img.size
            for _ in range(w * h // 400):  # pó do vidro do scanner
                x, y = rng.randrange(w), rng.randrange(h)
                pixeis[x, y] = rng.randint(120, 200)
            jpeg = io.BytesIO()
            img.save(jpeg, 'JPEG', quality=72)
            imagens.append(Image.open(io.BytesIO(jpeg.getvalue())))
        saida = io.BytesIO()
        # Com as datas fixas, o PDF sai sempre igual.
        fixa = dt.datetime(EXERCICIO, 11, 3, 9, 30).timetuple()
        imagens[0].save(saida, 'PDF', resolution=200.0, save_all=True, append_images=imagens[1:], creationDate=fixa, modDate=fixa)
        return saida.getvalue()


# --- Principal -----------------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--digitos-errados', action='store_true', help='NIF e IBAN com o dígito de controlo errado (os certos estão autorizados em scripts/dados-ficticios.txt)')
    validos = not parser.parse_args().digitos_errados

    rng = random.Random(189)
    desenhados = OUTUBRO + NOVEMBRO + [DUPLICADO] + DEZEMBRO
    usados = {abs(c.valor) for c in desenhados} | {abs(v) for c in desenhados for v, _, _ in c.grupo}
    usados |= {abs(c.valor_contab) for c in desenhados if c.valor_contab}
    anteriores = meses_anteriores(rng, usados)
    # A Segurança Social de cada mês, de fevereiro a novembro.
    ss = [Caso(0, None, '', D(EXERCICIO, m, 20), f'Segurança Social {m - 1:02d}/{EXERCICIO}', 'seg-social') for m in range(2, 10)]

    contab = Contabilidade()
    todos = sorted(anteriores + ss + OUTUBRO + NOVEMBRO + [DUPLICADO] + DEZEMBRO, key=lambda c: (c.contab or D(9999, 1, 1)))
    for caso in todos:
        if caso.contab is None:
            continue
        if caso.tipo == 'seg-social':
            # A Segurança Social paga-se a dia 20 do mês seguinte, pelo valor processado (o valor 0
            # dos casos desenhados é substituído aqui).
            caso.valor = -contab.ordenados[caso.contab.month - 1]
        contab.movimento_banco(caso)
    # A outra conta bancária: só para a sugestão da conta ter por onde escolher.
    for mes in (2, 5, 8, 11):
        caso = Caso(-rng.randint(20_000, 60_000), None, '', D(EXERCICIO, mes, 10), 'Seguro de saúde Seguros Exemplo', 'fornecedor', '2211006')
        contab.movimento_banco(caso, OUTRA_CONTA_BANCO)

    # O saldo do banco no início de outubro é o da contabilidade no fim de setembro (sem pendentes).
    def saldo_contab(ate: dt.date) -> int:
        total = ABERTURA[CONTA_BANCO]
        for lanc in contab.lancamentos:
            if lanc.data <= ate:
                total += sum((l.valor if l.lado == 'D' else -l.valor) for l in lanc.linhas if l.conta == CONTA_BANCO)
        return total

    saldo_outubro = saldo_contab(D(EXERCICIO, 9, 30))
    iban_texto = iban(validos)
    mov_out = movimentos_do_mes(OUTUBRO + NOVEMBRO, 10, saldo_outubro)
    saldo_novembro = mov_out[-1].saldo
    assert saldo_novembro == saldo_contab(D(EXERCICIO, 10, 31)) + 85_000, 'o cheque de outubro explica a abertura'
    mov_nov = movimentos_do_mes(OUTUBRO + NOVEMBRO, 11, saldo_novembro)

    # Nenhum valor da conta 12101 se repete, menos o lançamento duplicado de propósito.
    valores = [l.valor * (1 if l.lado == 'D' else -1) for lanc in contab.lancamentos for l in lanc.linhas if l.conta == CONTA_BANCO]
    repetidos = {v for v in valores if valores.count(v) > 1}
    assert repetidos == {-8_999}, repetidos

    out, nov = (D(EXERCICIO, 10, 1), D(EXERCICIO, 10, 31)), (D(EXERCICIO, 11, 1), D(EXERCICIO, 11, 30))
    (PASTA / f'saft-{EXERCICIO}.xml').write_text(escrever_saft(contab, validos), encoding='utf-8')
    (PASTA / f'extrato-{EXERCICIO}-11-mt940.txt').write_bytes(escrever_mt940(mov_nov, *nov, saldo_novembro, 11, iban_texto).encode('ascii'))
    (PASTA / f'extrato-{EXERCICIO}-11.pdf').write_bytes(pdf_extrato(mov_nov, *nov, saldo_novembro, 11, iban_texto))
    (PASTA / f'extrato-{EXERCICIO}-10-digitalizado.pdf').write_bytes(digitalizar(pdf_extrato(mov_out, *out, saldo_outubro, 10, iban_texto), 10))

    print(f'Saldo do banco a 30/09: {euros_pt(saldo_outubro)}; a 31/10: {euros_pt(saldo_novembro)}; a 30/11: {euros_pt(mov_nov[-1].saldo)}')
    print(f'Contabilidade (12101) a 31/10: {euros_pt(saldo_contab(D(EXERCICIO, 10, 31)))}; a 30/11: {euros_pt(saldo_contab(D(EXERCICIO, 11, 30)))}')
    if validos:
        print('Os NIF e o IBAN, com o dígito de controlo certo (autorizados em scripts/dados-ficticios.txt):')
        for oito in [NIF_EMPRESA, '59999999', *[t[1] for t in CLIENTES.values()], *[t[1] for t in FORNECEDORES.values()]]:
            print(f'  {nif(oito, True)}')
        print(f'  {iban_texto}')


if __name__ == '__main__':
    main()
