"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/lib/AuthContext";
import { useFirestoreSync } from "@/lib/useFirestoreSync";
import {
  LineChart, Line, PieChart, Pie, Cell, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, ReferenceLine
} from "recharts";

// ============================================================
// TIPOS
// ============================================================
interface Batida { horario: string; editado?: boolean; }
interface RegistroDia {
  batidas: (string | null)[];
  editado: boolean[];
  ausencia: string;
  observacao: string;
  rhDivergencias?: (string | null)[];
}
interface Periodo { id: string; inicio: string; fim: string; fechado: boolean; horaExtraRH?: string; horaExtraAntesRH?: string; horaExtraDepoisRH?: string; }
type TipoRecebimento = "pagamento" | "adiantamento" | "decimo_terceiro" | "plr" | "ferias" | "bonus" | "reembolso" | "outro";
interface Recebimento {
  id: number;
  dataRecebimento: string;
  competencia: string;
  tipo: TipoRecebimento;
  tipoManual?: boolean;
  obs?: string;
  parcelaDecimo?: "1a" | "2a";
  salario: string;
  horaExtra: string;
  acrescimos: string;
  acrescimosObs: string;
  adiantamento: string;
  inss: string;
  irrf: string;
  vt: string;
  va: string;
  vr: string;
  planoSaude: string;
  planoOdonto: string;
  outros: string;
  outrosObs: string;
}
interface Notificacao { id: number; label: string; horario: string; antecedencia: number; ativa: boolean; mensagem: string; }
interface FeriasRegistro { id: number; inicio: string; fim: string; obs: string; valorRecebido?: string; naoDescontarSaldo?: boolean; }
interface SalarioHistorico { id: number; dataInicio: string; valor: string; obs: string; }
interface DecimoTerceiroPagamento { id: number; data: string; parcela: "1a" | "2a"; valor: string; obs: string; }
interface EscalaVersao { vigencia: string; dias: number[]; entrada: string; saidaAlmoco: string; voltaAlmoco: string; saida: string; almocoDuracao: number;
  flexivel?: boolean; entradaMin?: string; entradaMax?: string; saidaMin?: string; saidaMax?: string; jornadaMin?: number; }
interface Config {
  nome: string; empresa: string; cargo: string; admissao: string; salarioBruto: string;
  escala: { dias: number[]; entrada: string; saidaAlmoco: string; voltaAlmoco: string; saida: string;
    flexivel?: boolean; vigencia?: string; entradaMin?: string; entradaMax?: string; saidaMin?: string; saidaMax?: string; jornadaMin?: number; historico?: EscalaVersao[]; };
  tolerancia: number; toleranciaTipo: "marcacao" | "dia";
  toleranciaEntrada?: number; toleranciaAlmoco?: number; toleranciaSaida?: number; toleranciaDia?: number;
  almocoDuracao: number; fechamentoDia: number; pagamentoDia: number; adiantamentoDia: number; adiantamentoPercentual?: number;
  adicionalHE: number; darkMode: boolean;
  notificacoes: Notificacao[];
  // Descontos fixos mensais
  descontoVT: string;
  descontoVA: string;
  descontoVR: string;
  descontoPlanoSaude: string;
  descontoPlanoOdonto: string;
  descontoOutros: string;
  descontoOutrosObs: string;
  // Histórico de salários
  salarioHistorico: SalarioHistorico[];
}

// ============================================================
// FERIADOS
// ============================================================
function calcularPascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

function addDias(d: Date, n: number): Date {
  const r = new Date(d); r.setDate(r.getDate() + n); return r;
}

function getFeriados(ano: number): Record<string, string> {
  const f: Record<string, string> = {};
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const add = (d: Date, nome: string) => { f[fmt(d)] = nome; };
  const pascoa = calcularPascoa(ano);

  // Nacionais fixos
  add(new Date(ano,0,1), "Confraternização Universal");
  add(new Date(ano,3,21), "Tiradentes");
  add(new Date(ano,4,1), "Dia do Trabalho");
  add(new Date(ano,8,7), "Independência do Brasil");
  add(new Date(ano,9,12), "Nossa Sra. Aparecida");
  add(new Date(ano,10,2), "Finados");
  add(new Date(ano,10,15), "Proclamação da República");
  add(new Date(ano,10,20), "Consciência Negra");
  add(new Date(ano,11,25), "Natal");

  // Nacionais móveis
  add(addDias(pascoa,-48), "Carnaval (Seg)");
  add(addDias(pascoa,-47), "Carnaval (Ter)");
  add(addDias(pascoa,-2), "Sexta-feira Santa");
  add(pascoa, "Páscoa");
  add(addDias(pascoa,60), "Corpus Christi");

  // Estaduais SP fixos
  add(new Date(ano,0,25), "Aniversário de São Paulo");
  add(new Date(ano,6,9), "Revolução Constitucionalista");
  add(new Date(ano,10,20), "Consciência Negra SP");

  return f;
}

// ============================================================
// CONSTANTES
// ============================================================
const INSS_2025 = [
  { ate: 1518.0, aliquota: 7.5 },
  { ate: 2793.88, aliquota: 9.0 },
  { ate: 4190.83, aliquota: 12.0 },
  { ate: 8157.41, aliquota: 14.0 },
];
const IRRF_2025 = [
  { ate: 2259.2, aliquota: 0, deducao: 0 },
  { ate: 2826.65, aliquota: 7.5, deducao: 169.44 },
  { ate: 3751.05, aliquota: 15, deducao: 381.44 },
  { ate: 4664.68, aliquota: 22.5, deducao: 662.77 },
  { ate: Infinity, aliquota: 27.5, deducao: 896.0 },
];
const DIAS_SEMANA = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
const MESES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const MESES_CURTOS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const NOMES_BATIDAS = ["Entrada","Saída Almoço","Volta Almoço","Saída"];
function nomeBatida(i: number, estendido = false): string {
  if (!estendido && i < NOMES_BATIDAS.length) return NOMES_BATIDAS[i];
  if (i === 0) return "Entrada";
  return i % 2 === 0 ? "Retorno" : "Saída";
}

const DEFAULT_CONFIG: Config = {
  nome: "", empresa: "", cargo: "", admissao: "", salarioBruto: "",
  escala: { dias: [1,2,3,4,5], entrada: "08:00", saidaAlmoco: "12:00", voltaAlmoco: "13:00", saida: "17:00" },
  tolerancia: 5, toleranciaTipo: "marcacao", almocoDuracao: 60,
  toleranciaEntrada: 5, toleranciaAlmoco: 5, toleranciaSaida: 5, toleranciaDia: 10,
  fechamentoDia: 25, pagamentoDia: 5, adiantamentoDia: 20, adicionalHE: 50, darkMode: true,
  descontoVT: "", descontoVA: "", descontoVR: "",
  descontoPlanoSaude: "", descontoPlanoOdonto: "",
  descontoOutros: "", descontoOutrosObs: "",
  salarioHistorico: [],
  notificacoes: [
    { id: 1, label: "Entrada", horario: "07:55", antecedencia: 5, ativa: true, mensagem: "☀️ Hora de registrar sua entrada!" },
    { id: 2, label: "Almoço", horario: "11:55", antecedencia: 5, ativa: true, mensagem: "🍽️ Faltam 5 minutos para o almoço!" },
    { id: 3, label: "Volta Almoço", horario: "12:55", antecedencia: 5, ativa: true, mensagem: "⏰ Faltam 5 minutos para voltar do almoço!" },
    { id: 4, label: "Saída", horario: "16:50", antecedencia: 10, ativa: true, mensagem: "🚶 Faltam 10 minutos para ir embora!" },
  ],
};

// ============================================================
// UTILITÁRIOS
// ============================================================
function calcINSS(b: number): number {
  let r = 0, base = b, ant = 0;
  for (const f of INSS_2025) {
    if (base <= 0) break;
    const fv = Math.min(base, f.ate - ant);
    r += fv * (f.aliquota / 100);
    base -= fv; ant = f.ate;
    if (b <= f.ate) break;
  }
  return Math.min(r, 8157.41 * 0.14);
}
function calcIRRF(b: number, inss: number): number {
  const base = b - inss;
  for (const f of IRRF_2025) {
    if (base <= f.ate) return Math.max(0, base * (f.aliquota / 100) - f.deducao);
  }
  return 0;
}
// Retorna o salário bruto vigente para uma data (considera histórico de reajustes)
// config.salarioBruto = valor-base (o primeiro salário, ex. na admissão)
// config.salarioHistorico = reajustes em ordem cronológica, cada um com a data a partir da qual passou a valer
function salarioBrutoNaData(config: Config, data: string): number {
  const hist = (config.salarioHistorico || []).slice().sort((a,b)=>a.dataInicio.localeCompare(b.dataInicio));
  let valor = Number(config.salarioBruto) || 0;
  for (const h of hist) {
    if (h.dataInicio && h.dataInicio <= data) valor = Number(h.valor) || 0;
  }
  return valor;
}

// Verifica se um dia é útil conforme a escala configurada
function isDiaUtil(data: string, config: Config, feriados: Record<string,string>): boolean {
  config = escalaNaData(config, data);
  const d = strParaData(data);
  const diaSemana = d.getDay();
  if (!config.escala.dias.includes(diaSemana)) return false;
  if (feriados[data]) return false;
  return true;
}

function parseHHMM(s: string): number {
  if (!s) return 0;
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}
function minToHHMM(min: number): string {
  const neg = min < 0, abs = Math.abs(min);
  return `${neg ? "-" : "+"}${String(Math.floor(abs/60)).padStart(2,"0")}:${String(abs%60).padStart(2,"0")}`;
}
function hojeStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function formatarData(s: string): string {
  if (!s) return "";
  const [y,m,d] = s.split("-");
  return `${d}/${m}/${y}`;
}
function minutosPrevistos(config: Config): number {
  return Math.max(0, parseHHMM(config.escala.saida)-parseHHMM(config.escala.entrada)-Math.max(0, Number(config.almocoDuracao)||0));
}
function escalaNaData(config: Config, data: string): Config {
  const versoes = [...(config.escala.historico || [])]
    .filter(v => v.vigencia <= data)
    .sort((a,b) => a.vigencia.localeCompare(b.vigencia));
  const atual = config.escala.vigencia && config.escala.vigencia <= data ? config.escala : null;
  const versao = atual && (!versoes.length || atual.vigencia! >= versoes[versoes.length-1].vigencia)
    ? { ...atual, almocoDuracao: config.almocoDuracao }
    : versoes[versoes.length-1];
  if (!versao) {
    const legado = (config.escala.historico || []).filter(v => v.vigencia > data).sort((a,b)=>a.vigencia.localeCompare(b.vigencia))[0];
    if (legado) return { ...config, escala: { ...config.escala, ...legado }, almocoDuracao: legado.almocoDuracao };
    if (config.escala.flexivel && config.escala.vigencia && data < config.escala.vigencia)
      return { ...config, escala: { ...config.escala, flexivel: false } };
    return config;
  }
  return { ...config, escala: { ...config.escala, ...versao }, almocoDuracao: versao.almocoDuracao };
}
function getTolerancias(config: Config) {
  const fallback = Math.max(0, Number(config.tolerancia)||0);
  return {
    entrada: config.toleranciaEntrada ?? fallback,
    almoco: config.toleranciaAlmoco ?? fallback,
    saida: config.toleranciaSaida ?? fallback,
    dia: config.toleranciaDia ?? Math.max(fallback, 10),
  };
}
interface ExtrasDia {
  extraAntes: number; extraDepois: number; extraTotal: number;
  negativo: number; saldo: number; saldoBruto: number;
}
function calcExtrasDia(batidas: (string|null)[], config: Config, data = ""): ExtrasDia | null {
  if (data) config = escalaNaData(config, data);
  // Registros antigos mantêm o cálculo original das quatro marcações.
  // Com marcações adicionais, calcula o tempo efetivamente trabalhado em cada par.
  if (batidas.length > 4) {
    if (batidas.some(b => !b) || batidas.length % 2 !== 0) return null;
    let trabalhado = 0;
    for (let i = 0; i < batidas.length; i += 2) {
      trabalhado += Math.max(0, parseHHMM(batidas[i + 1]!) - parseHHMM(batidas[i]!));
    }
    const jornada = config.escala.flexivel && data
      ? Math.max(0, Number(config.escala.jornadaMin) || 504)
      : minutosPrevistos(config);
    const saldoBruto = trabalhado - jornada;
    const tol = getTolerancias(config);
    const negativo = saldoBruto < -tol.dia ? saldoBruto : 0;
    const extraTotal = saldoBruto > tol.dia ? saldoBruto : 0;
    return { extraAntes: 0, extraDepois: extraTotal, extraTotal, negativo, saldo: extraTotal + negativo, saldoBruto };
  }
  const [e, sa, va, s] = batidas;
  if (!e || !sa || !va || !s) return null;
  const tol = getTolerancias(config);
  // A escala flexível apura o total trabalhado. As marcações dentro das janelas
  // não geram atraso; o saldo depende da jornada diária contratada.
  if (config.escala.flexivel && data && (!config.escala.vigencia || data >= config.escala.vigencia)) {
    const trabalhado = Math.max(0, parseHHMM(sa)-parseHHMM(e)) + Math.max(0, parseHHMM(s)-parseHHMM(va));
    const saldoBruto = trabalhado - Math.max(0, Number(config.escala.jornadaMin) || 504);
    const negativo = saldoBruto < -tol.dia ? saldoBruto : 0;
    const extraTotal = saldoBruto > tol.dia ? saldoBruto : 0;
    return { extraAntes: 0, extraDepois: extraTotal, extraTotal, negativo, saldo: extraTotal + negativo, saldoBruto };
  }
  const padEntrada = parseHHMM(config.escala.entrada);
  const padSaida = parseHHMM(config.escala.saida);
  const padVolta = parseHHMM(config.escala.voltaAlmoco);
  const mEntrada = parseHHMM(e), mSaida = parseHHMM(s), mVolta = parseHHMM(va);

  const antecipEntrada = Math.max(0, padEntrada - mEntrada);
  const extraAntes = antecipEntrada > tol.entrada ? antecipEntrada : 0;

  const atrasoSaidaRaw = Math.max(0, mSaida - padSaida);
  const extraDepois = atrasoSaidaRaw > tol.saida ? atrasoSaidaRaw : 0;

  const atrasoEntrada = Math.max(0, mEntrada - padEntrada);
  const saidaAntecipada = Math.max(0, padSaida - mSaida);
  const atrasoAlmocoRaw = Math.max(0, mVolta - padVolta);
  const atrasoAlmoco = Math.max(0, atrasoAlmocoRaw - tol.almoco);

  const negativoBruto = atrasoEntrada + saidaAntecipada + atrasoAlmoco;
  const negativo = negativoBruto > tol.dia ? -negativoBruto : 0;

  const extraTotal = extraAntes + extraDepois;
  const saldoBruto = antecipEntrada + atrasoSaidaRaw - (atrasoEntrada + saidaAntecipada + atrasoAlmocoRaw);
  return { extraAntes, extraDepois, extraTotal, negativo, saldo: extraTotal + negativo, saldoBruto };
}
function calcSaldoBruto(batidas: (string|null)[], config: Config, data = ""): number | null {
  return calcExtrasDia(batidas, config, data)?.saldoBruto ?? null;
}
function calcSaldo(batidas: (string|null)[], config: Config, data = ""): number | null {
  return calcExtrasDia(batidas, config, data)?.saldo ?? null;
}
function batidasEfetivas(r: RegistroDia): (string|null)[] {
  return r.batidas.map((b,i) => r.rhDivergencias?.[i] ?? b);
}
function strParaData(s: string): Date {
  const [y,m,d] = s.split("-").map(Number);
  return new Date(y, m-1, d);
}
function dataParaStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function addDiasStr(s: string, n: number): string {
  const d = strParaData(s); d.setDate(d.getDate()+n); return dataParaStr(d);
}
function periodoFechamento(dataRef: string, fechamentoDia: number): {inicio:string; fim:string} {
  const base = strParaData(dataRef);
  const dia = Math.max(1, Math.min(28, Number(fechamentoDia)||25));
  const fim = new Date(base.getFullYear(), base.getMonth(), dia);
  if (base.getDate() > dia) fim.setMonth(fim.getMonth()+1);
  const inicio = new Date(fim.getFullYear(), fim.getMonth()-1, dia+1);
  return {inicio:dataParaStr(inicio), fim:dataParaStr(fim)};
}
function periodoMes(ano: number, mes: number): {inicio:string; fim:string} {
  return {
    inicio: dataParaStr(new Date(ano, mes, 1)),
    fim: dataParaStr(new Date(ano, mes+1, 0)),
  };
}
function entreDatas(data: string, inicio?: string, fim?: string): boolean {
  return (!inicio || data >= inicio) && (!fim || data <= fim);
}
function listarDias(inicio: string, fim: string, somenteComRegistro = false, registros: Record<string,RegistroDia> = {}): string[] {
  const dias: string[] = [];
  if (!inicio || !fim) return dias;
  let d = inicio;
  while (d <= fim) {
    if (!somenteComRegistro || registros[d]) dias.push(d);
    d = addDiasStr(d, 1);
  }
  return dias;
}
function resumoRegistros(dias: string[], registros: Record<string,RegistroDia>, config: Config, feriados: Record<string,string> = {}) {
  return dias.reduce((acc, dia) => {
    const r = registros[dia];
    // Ignora dias fora da escala (fins de semana / feriados) sem ausência marcada
    const util = isDiaUtil(dia, config, feriados);
    if (!r) {
      // dia útil sem registro = não contabiliza (usuário não registrou)
      return acc;
    }
    // Se tem ausência e é feriado/folga/férias — não conta negativamente
    if (!util && !r.ausencia) return acc;
    const efetivas = batidasEfetivas(r);
    const ex = calcExtrasDia(efetivas, config, dia);
    if (ex !== null) {
      acc.bruto += ex.saldoBruto;
      acc.considerado += ex.saldo;
      acc.extras += ex.extraTotal;
      acc.extrasAntes += ex.extraAntes;
      acc.extrasDepois += ex.extraDepois;
      acc.negativas += ex.negativo;
      acc.diasComPonto++;
    }
    if (r.ausencia === "falta") acc.faltas++;
    if (r.ausencia === "atestado") acc.atestados++;
    return acc;
  }, {bruto:0, considerado:0, extras:0, extrasAntes:0, extrasDepois:0, negativas:0, faltas:0, atestados:0, diasComPonto:0});
}
// Conta dias úteis em um período (excluindo fins de semana e feriados)
function contarDiasUteis(inicio: string, fim: string, config: Config, feriados: Record<string,string>): number {
  let count = 0, d = inicio;
  while (d <= fim) {
    if (isDiaUtil(d, config, feriados)) count++;
    d = addDiasStr(d, 1);
  }
  return count;
}
function totalDescontosFixos(config: Config): number {
  return (Number(config.descontoVT)||0)
    + (Number(config.descontoVA)||0)
    + (Number(config.descontoVR)||0)
    + (Number(config.descontoPlanoSaude)||0)
    + (Number(config.descontoPlanoOdonto)||0)
    + (Number(config.descontoOutros)||0);
}
function salarioLiquido(config: Config): number {
  const bruto = salarioBrutoNaData(config, hojeStr());
  const inss = calcINSS(bruto);
  const irrf = calcIRRF(bruto,inss);
  return bruto - inss - irrf - totalDescontosFixos(config);
}
function valorHoraLiquida(config: Config): number {
  const liq = salarioLiquido(config);
  return liq > 0 ? liq / 220 : 0;
}
function valorHoraExtra(minutos: number, config: Config): number {
  const horas = Math.max(0, minutos) / 60;
  return horas * valorHoraLiquida(config) * (1 + (Number(config.adicionalHE)||0)/100);
}
function horasExtrasFinanceiras(periodos: Periodo[] = [], registros: Record<string,RegistroDia>, config: Config, inicio?: string, fim?: string): number {
  let total = 0;
  const fechados = periodos.filter(p=>p.fechado && (!inicio || p.fim >= inicio) && (!fim || p.inicio <= fim));
  fechados.forEach(p=>{
    if (p.horaExtraAntesRH || p.horaExtraDepoisRH) {
      total += Math.max(0, Number(p.horaExtraAntesRH)||0) * 60 + Math.max(0, Number(p.horaExtraDepoisRH)||0) * 60;
      return;
    }
    if (p.horaExtraRH) {
      total += Math.max(0, Number(p.horaExtraRH)||0) * 60;
      return;
    }
    const dias = listarDias(p.inicio, p.fim, true, registros).filter(d=>entreDatas(d,inicio,fim));
    total += resumoRegistros(dias, registros, config).extras;
  });
  const diasAbertos = Object.keys(registros).filter(d=>
    entreDatas(d,inicio,fim) && !fechados.some(p=>d>=p.inicio&&d<=p.fim)
  );
  total += resumoRegistros(diasAbertos, registros, config).extras;
  return total;
}

function useLocalStorage<T>(key: string, init: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [val, setVal] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : init; } catch { return init; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }, [key, val]);
  return [val, setVal];
}

// ============================================================
// ÍCONES
// ============================================================
function Ic({ n, size=20, cls="" }: { n: string; size?: number; cls?: string }) {
  const p: Record<string,React.ReactNode> = {
    home: <><path d="m3 9 9-6 9 6v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></>,
    clock: <><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></>,
    dollar: <><line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></>,
    menu: <><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></>,
    x: <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>,
    chevLeft: <><polyline points="15 18 9 12 15 6"/></>,
    chevRight: <><polyline points="9 18 15 12 9 6"/></>,
    chevDown: <><polyline points="6 9 12 15 18 9"/></>,
    chevUp: <><polyline points="18 15 12 9 6 15"/></>,
    edit: <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>,
    trash: <><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></>,
    plus: <><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>,
    check: <><polyline points="20 6 9 17 4 12"/></>,
    info: <><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></>,
    sun: <><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></>,
    moon: <><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></>,
    bell: <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></>,
    upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></>,
    beach: <><path d="M17 18a5 5 0 0 0-10 0"/><line x1="12" y1="2" x2="12" y2="9"/><path d="m4.2 10.6 2.6-5.4"/><path d="m19.8 10.6-2.6-5.4"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></>,
    trending: <><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></>,
    lock: <><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></>,
    alert: <><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></>,
    eye: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>,
    msg: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 0 2 2z"/></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
      {p[n]}
    </svg>
  );
}

// ============================================================
// COMPONENTES BASE
// ============================================================
function Card({ children, cls="", onClick }: { children: React.ReactNode; cls?: string; onClick?: () => void }) {
  return <div onClick={onClick} className={`rounded-2xl border backdrop-blur-sm transition-all duration-200 ${cls}`}>{children}</div>;
}
function Btn({ children, onClick, v="primary", cls="", disabled=false, sz="md" }: {
  children: React.ReactNode; onClick?: () => void; v?: string; cls?: string; disabled?: boolean; sz?: string;
}) {
  const sizes: Record<string,string> = { sm:"px-3 py-1.5 text-xs", md:"px-4 py-2.5 text-sm", lg:"px-6 py-3 text-base" };
  const vars: Record<string,string> = {
    primary:"bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/20 active:scale-95",
    secondary:"bg-slate-700 hover:bg-slate-600 text-white active:scale-95",
    ghost:"text-slate-300 hover:text-white hover:bg-slate-700/50 active:scale-95",
    danger:"bg-red-600/20 hover:bg-red-600/40 text-red-400 border border-red-500/30 active:scale-95",
    success:"bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/20 active:scale-95",
    warning:"bg-yellow-600/20 hover:bg-yellow-600/40 text-yellow-300 border border-yellow-500/30 active:scale-95",
  };
  return (
    <button disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-200 disabled:opacity-40 ${sizes[sz]} ${vars[v]} ${cls}`}>
      {children}
    </button>
  );
}
function Inp({ label, value, onChange, type="text", placeholder="", hint="", min }: {
  label?: string; value: string|number; onChange: (v: string) => void; type?: string; placeholder?: string; hint?: string; min?: string|number;
}) {
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">{label}</label>}
      <input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} min={min}
        className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition-all"/>
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </div>
  );
}

function parseValor(v: string|number|undefined|null): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (!v) return 0;
  const limpo = String(v).trim().replace(/\s/g,"");
  const normalizado = limpo.includes(",") ? limpo.replace(/\./g,"").replace(",",".") : limpo;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : 0;
}
function fmtBRL(v: number): string {
  return `R$ ${(Number.isFinite(v)?v:0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
}
function fmtPct(v: number): string {
  return `${v.toLocaleString("pt-BR",{minimumFractionDigits:0,maximumFractionDigits:1})}%`;
}
function MoneyInp({ label, value, onChange, placeholder="0,00", hint="" }: {
  label?: string; value: string|number; onChange: (v: string) => void; placeholder?: string; hint?: string;
}) {
  const numero = parseValor(value);
  const exibido = value === "" || value === null || value === undefined ? "" : numero.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">{label}</label>}
      <input type="text" inputMode="numeric" autoComplete="off" value={exibido} placeholder={placeholder}
        onChange={e=>{
          const digitos = e.target.value.replace(/\D/g,"").slice(0,15);
          onChange(digitos ? (Number(digitos)/100).toFixed(2) : "");
        }}
        className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition-all"/>
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </div>
  );
}
function Sel({ label, value, onChange, opts }: {
  label?: string; value: string|number; onChange: (v: string) => void; opts: {value: string|number; label: string}[];
}) {
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">{label}</label>}
      <select value={value} onChange={e=>onChange(e.target.value)}
        className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all">
        {opts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}
function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer select-none">
      {label && <span className="text-sm text-slate-300">{label}</span>}
      <div onClick={()=>onChange(!value)} className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${value?"bg-blue-600":"bg-slate-700"}`}>
        <div className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${value?"translate-x-6":"translate-x-1"}`}/>
      </div>
    </label>
  );
}
function Badge({ children, color="blue" }: { children: React.ReactNode; color?: string }) {
  const c: Record<string,string> = {
    blue:"bg-blue-500/20 text-blue-300 border-blue-500/30",
    green:"bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    red:"bg-red-500/20 text-red-300 border-red-500/30",
    yellow:"bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
    gray:"bg-slate-500/20 text-slate-300 border-slate-500/30",
    orange:"bg-orange-500/20 text-orange-300 border-orange-500/30",
  };
  return <span className={`px-2 py-0.5 rounded-full text-xs border font-medium ${c[color]}`}>{children}</span>;
}

function urlBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const padding = "=".repeat((4 - base64.length % 4) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  const bytes = Uint8Array.from(Array.from(raw).map(char => char.charCodeAt(0)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function notificacoesAtivas(config: Config): Notificacao[] {
  return (config.notificacoes?.length ? config.notificacoes : DEFAULT_CONFIG.notificacoes).filter(n => n.ativa);
}

function buscarNotificacao(config: Config, termos: string[]): Notificacao | null {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return notificacoesAtivas(config).find(n => {
    const label = norm(n.label);
    return termos.every(t => label.includes(norm(t)));
  }) || null;
}

async function obterRegistroNotificacao(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const existente = await navigator.serviceWorker.getRegistration("/push/");
  return existente || navigator.serviceWorker.register("/push-sw.js", { scope: "/push/" });
}

async function emitirNotificacaoLocal(title: string, body: string, tag: string) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = {
    body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag,
    data: { url: "/?tela=ponto" },
    vibrate: [200, 100, 200],
  } as NotificationOptions & { vibrate: number[] };
  try {
    const reg = await obterRegistroNotificacao();
    if (reg?.showNotification) {
      await reg.showNotification(title, options);
      return;
    }
  } catch {}
  new Notification(title, options);
}

// ============================================================
// TELA: PONTO
// ============================================================
function TelaPonto({ config, registros, setRegistros, periodos, dark }: {
  config: Config; registros: Record<string,RegistroDia>; setRegistros: React.Dispatch<React.SetStateAction<Record<string,RegistroDia>>>;
  periodos: Periodo[]; dark: boolean;
}) {
  const [diaAtual, setDiaAtual] = useState(hojeStr);
  const [hora, setHora] = useState<Date|null>(null);
  const [pulso, setPulso] = useState(false);
  const [editIdx, setEditIdx] = useState<number|null>(null);
  const [editVal, setEditVal] = useState("");
  const [modoEdicao, setModoEdicao] = useState(false);
  const [showObs, setShowObs] = useState(false);
  const notificacoesDisparadas = useRef<Set<string>>(new Set());

  useEffect(() => {
    setHora(new Date());
    const t = setInterval(()=>setHora(new Date()),1000);
    return ()=>clearInterval(t);
  }, []);

  const hoje = hojeStr();
  const ehHoje = diaAtual === hoje;
  const configDia = escalaNaData(config, diaAtual);
  const reg = registros[diaAtual] || { batidas:[null,null,null,null], editado:[false,false,false,false], ausencia:"", observacao:"" };
  const voltaAlmocoPrevista = reg.batidas[1] ? minToHHMM(parseHHMM(reg.batidas[1]) + configDia.almocoDuracao).replace("+","") : "";
  const jornadaFlexivel = !!configDia.escala.flexivel;
  const saidaFlexivelPrevista = (() => {
    if (!jornadaFlexivel || !reg.batidas[0]) return "";
    const jornada = Number(configDia.escala.jornadaMin) || 504;
    const entrada = parseHHMM(reg.batidas[0]);
    const trabalhadoAntesAlmoco = reg.batidas[1] ? Math.max(0,parseHHMM(reg.batidas[1])-entrada) : 0;
    const base = reg.batidas[2] ? parseHHMM(reg.batidas[2])
      : reg.batidas[1] ? parseHHMM(reg.batidas[1]) + configDia.almocoDuracao
      : entrada + configDia.almocoDuracao;
    return minToHHMM(base + Math.max(0,jornada-trabalhadoAntesAlmoco)).replace("+","");
  })();
  const padroes = [jornadaFlexivel ? (configDia.escala.entradaMin || "07:00") : configDia.escala.entrada,
    configDia.escala.saidaAlmoco, voltaAlmocoPrevista,
    jornadaFlexivel ? saidaFlexivelPrevista : configDia.escala.saida];
  const proxIdx = reg.batidas.findIndex(b=>!b);
  const podeRegistrarExtra = proxIdx < 0 && reg.batidas.length >= 4;
  const indiceProximaBatida = podeRegistrarExtra ? reg.batidas.length : proxIdx;
  const saldo = calcSaldo(batidasEfetivas(reg), configDia, diaAtual);
  const podeBater = ehHoje && (modoEdicao || ehHoje);
  const podeEditar = modoEdicao || ehHoje;

  // Período do dia
  const periodoAtivo = periodos.find(p => !p.fechado) || null;
  const diaEmPeriodoFechado = periodos.find(p => p.fechado && diaAtual >= p.inicio && diaAtual <= p.fim);

  function salvar(novo: RegistroDia) { setRegistros(prev=>({...prev,[diaAtual]:novo})); }

  function bater() {
    if (!hora || (proxIdx < 0 && !podeRegistrarExtra)) return;
    const h = String(hora.getHours()).padStart(2,"0");
    const m = String(hora.getMinutes()).padStart(2,"0");
    const novas = [...reg.batidas]; novas[indiceProximaBatida] = `${h}:${m}`;
    salvar({...reg, batidas: novas});
    setPulso(true); setTimeout(()=>setPulso(false),600);
  }

  function excluir(i: number) {
    const novas = [...reg.batidas]; novas[i] = null;
    const edit = [...reg.editado]; edit[i] = false;
    salvar({...reg, batidas: novas, editado: edit});
  }

  function salvarEdicao() {
    if (editIdx===null) return;
    const novas = [...reg.batidas]; novas[editIdx] = editVal;
    const edit = [...reg.editado]; edit[editIdx] = true;
    salvar({...reg, batidas: novas, editado: edit});
    setEditIdx(null);
  }

  function navDia(n: number) {
    const d = strParaData(diaAtual); d.setDate(d.getDate()+n);
    setDiaAtual(dataParaStr(d));
    setModoEdicao(false);
  }

  const countdown = (() => {
    const saidaAlvo = jornadaFlexivel ? saidaFlexivelPrevista : configDia.escala.saida;
    if (!hora || reg.batidas[3] || (!reg.batidas[2] && !jornadaFlexivel) || !saidaAlvo) return null;
    return parseHHMM(saidaAlvo) - (hora.getHours()*60+hora.getMinutes());
  })();

  const almocoCountdown = (() => {
    if (!hora || !reg.batidas[1] || reg.batidas[2]) return null;
    const fim = parseHHMM(reg.batidas[1]) + Math.max(0, Number(configDia.almocoDuracao)||0);
    const agora = hora.getHours()*60 + hora.getMinutes() + hora.getSeconds()/60;
    return Math.ceil((fim - agora) * 60);
  })();

  useEffect(() => {
    if (!hora || !ehHoje) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const agora = hora.getHours() * 60 + hora.getMinutes() + hora.getSeconds() / 60;
    const tentarDisparar = (key: string, alvoMin: number, notif: Notificacao | null, titulo: string, mensagemPadrao: string) => {
      if (!notif) return;
      const antecedencia = Math.max(0, Number(notif.antecedencia) || 0);
      const disparo = alvoMin - antecedencia;
      const chave = `${diaAtual}:${key}:${alvoMin}:${antecedencia}`;
      if (notificacoesDisparadas.current.has(chave)) return;
      if (agora >= disparo && agora <= alvoMin) {
        notificacoesDisparadas.current.add(chave);
        const texto = notif.mensagem?.trim();
        const body = texto
          ? texto.replace(/\d+\s*minutos?/i, `${antecedencia} minutos`)
          : mensagemPadrao.replace("{min}", String(antecedencia));
        void emitirNotificacaoLocal(titulo, body, `meuponto-${key}-${diaAtual}`);
      }
    };

    if (reg.batidas[1] && !reg.batidas[2]) {
      const fimAlmoco = parseHHMM(reg.batidas[1]) + Math.max(0, Number(configDia.almocoDuracao) || 0);
      tentarDisparar(
        "fim-almoco",
        fimAlmoco,
        buscarNotificacao(config, ["volta", "almoco"]) || buscarNotificacao(config, ["almoco"]),
        "Fim do almoço chegando",
        "Faltam {min} minutos para voltar do almoço."
      );
    }

    if (reg.batidas[2] && !reg.batidas[3]) {
      tentarDisparar(
        "fim-expediente",
        parseHHMM(jornadaFlexivel ? saidaFlexivelPrevista : configDia.escala.saida),
        buscarNotificacao(config, ["saida"]),
        "Fim do expediente chegando",
        "Faltam {min} minutos para encerrar o expediente."
      );
    }
  }, [config, diaAtual, ehHoje, hora, reg.batidas]);

  const diaLabel = (() => {
    if (ehHoje) return "Hoje";
    const d = strParaData(diaAtual);
    const diff = Math.round((strParaData(hoje).getTime()-d.getTime())/(1000*60*60*24));
    if (diff===1) return "Ontem";
    if (diff===-1) return "Amanhã";
    return DIAS_SEMANA[d.getDay()];
  })();

  return (
    <div className="space-y-4 pb-6">
      {/* Navegação de dias */}
      <div className="flex items-center justify-between">
        <button onClick={()=>navDia(-1)} className="p-2 rounded-xl hover:bg-slate-700/50 text-slate-400 hover:text-white transition-all">
          <Ic n="chevLeft" size={20}/>
        </button>
        <div className="text-center">
          <p className={`text-lg font-bold ${dark?"text-white":"text-slate-800"}`}>{diaLabel}</p>
          <p className="text-xs text-slate-400">{formatarData(diaAtual)} · {DIAS_SEMANA[strParaData(diaAtual).getDay()]}</p>
          {!ehHoje && (
            <button onClick={()=>{setDiaAtual(hojeStr());setModoEdicao(false);}}
              className="mt-1 text-xs text-blue-400 hover:text-blue-300 font-medium underline underline-offset-2 transition-colors">
              ↩ Voltar para hoje
            </button>
          )}
        </div>
        <button onClick={()=>navDia(1)} disabled={ehHoje} className="p-2 rounded-xl hover:bg-slate-700/50 text-slate-400 hover:text-white transition-all disabled:opacity-30">
          <Ic n="chevRight" size={20}/>
        </button>
      </div>

      {/* Badge de período */}
      {diaEmPeriodoFechado && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-700/30 border border-slate-600/30">
          <Ic n="lock" size={14} cls="text-slate-400"/>
          <span className="text-xs text-slate-400">Período fechado · {formatarData(diaEmPeriodoFechado.inicio)} a {formatarData(diaEmPeriodoFechado.fim)}</span>
          {!modoEdicao && (
            <button onClick={()=>setModoEdicao(true)} className="ml-auto text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
              <Ic n="edit" size={12}/> Editar
            </button>
          )}
        </div>
      )}

      {/* Botão principal de bater ponto */}
      {ehHoje && (
        <Card cls={`p-6 text-center border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          {proxIdx >= 0 || podeRegistrarExtra ? (
            <>
              <p className="text-xs text-slate-400 mb-1 uppercase tracking-widest">Próximo registro</p>
              <p className={`text-lg font-bold mb-3 ${dark?"text-white":"text-slate-800"}`}>{nomeBatida(indiceProximaBatida)}</p>
              {/* Autocomplete de horário padrão */}
              {padroes[indiceProximaBatida] && (
                <button
                  onClick={()=>{
                    const novas=[...reg.batidas]; novas[indiceProximaBatida]=padroes[indiceProximaBatida];
                    salvar({...reg,batidas:novas,editado:[...reg.editado.map((e,i)=>i===indiceProximaBatida?true:e)]});
                    setPulso(true); setTimeout(()=>setPulso(false),600);
                  }}
                  className="mb-4 mx-auto flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-700/60 border border-slate-600 text-xs text-slate-300 hover:bg-blue-600/30 hover:border-blue-500 hover:text-white transition-all">
                  <Ic n="clock" size={12}/> Usar horário padrão · {padroes[indiceProximaBatida]}
                </button>
              )}
              <button onClick={bater}
                className={`relative w-32 h-32 rounded-full mx-auto flex items-center justify-center text-white font-bold shadow-2xl transition-all duration-200 active:scale-90
                  ${pulso?"scale-110 shadow-blue-500/60":"hover:scale-105"} bg-gradient-to-br from-blue-500 to-blue-700`}>
                <div className={`absolute inset-0 rounded-full bg-blue-400/20 ${pulso?"animate-ping":""}`}/>
                <span className="relative z-10 flex flex-col items-center gap-1">
                  <Ic n="clock" size={26}/>
                  <span className="text-sm">Bater</span>
                </span>
              </button>
              <p className="text-xs text-slate-500 mt-4 font-mono">
                {hora ? `${String(hora.getHours()).padStart(2,"0")}:${String(hora.getMinutes()).padStart(2,"0")}:${String(hora.getSeconds()).padStart(2,"0")}` : "--:--:--"}
              </p>
            </>
          ) : (
            <div className="py-4 space-y-1">
              <div className="text-4xl mb-3">🌙</div>
              <p className={`text-lg font-bold ${dark?"text-white":"text-slate-800"}`}>Bom descanso!</p><p className="text-sm text-slate-400">Todas as batidas registradas. Até amanhã! 👋</p>
            </div>
          )}
        </Card>
      )}

      {/* Countdown */}
      {countdown !== null && (
        <Card cls={`p-3 border-blue-500/20 ${dark?"bg-blue-900/20":"bg-blue-50"}`}>
          <div className="flex justify-between items-center">
            <span className="text-sm text-blue-300">⏱ {jornadaFlexivel ? `Saída prevista · ${saidaFlexivelPrevista}` : "Faltam para saída"}</span>
            <span className={`font-mono font-bold ${countdown>0?"text-blue-400":"text-emerald-400"}`}>
              {countdown>0 ? minToHHMM(countdown).replace("+","") : "Pode sair!"}
            </span>
          </div>
        </Card>
      )}

      {almocoCountdown !== null && (
        <Card cls={`p-3 border-emerald-500/20 ${dark?"bg-emerald-900/20":"bg-emerald-50"}`}>
          <div className="flex justify-between items-center">
            <span className="text-sm text-emerald-300">Intervalo de almoço</span>
            <span className={`font-mono font-bold ${almocoCountdown>0?"text-emerald-400":"text-blue-400"}`}>
              {almocoCountdown>0
                ? `${String(Math.floor(almocoCountdown/60)).padStart(2,"0")}:${String(almocoCountdown%60).padStart(2,"0")}`
                : "Intervalo concluído"}
            </span>
          </div>
        </Card>
      )}

      {/* Registros do dia */}
      <Card cls={`border-slate-700/50 overflow-hidden ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <div className={`px-4 py-3 border-b flex justify-between items-center ${dark?"border-slate-700/50":"border-slate-200"}`}>
          <h3 className={`font-semibold text-sm ${dark?"text-white":"text-slate-800"}`}>Marcações</h3>
          {saldo !== null && (
            <span className={`font-mono font-bold text-sm ${saldo>=0?"text-emerald-400":"text-red-400"}`}>{minToHHMM(saldo)}</span>
          )}
        </div>
        {reg.batidas.map((batida,i) => {
          const nome = nomeBatida(i, reg.batidas.length > 4);
          const padrao = padroes[i];
          const diff = batida && padrao && i !== 1 && i !== 2 ? parseHHMM(batida)-parseHHMM(padrao) : null;
          return (
            <div key={i} className={`flex items-center px-4 py-3 ${dark?"border-b border-slate-700/30 last:border-0":"border-b border-slate-100 last:border-0"}`}>
              <div className="flex-1">
                <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>{nome}</p>
                {reg.editado[i] && <span className="text-xs text-yellow-400">✏ editado</span>}
              </div>
              <div className="flex items-center gap-3">
                {batida ? (
                  <>
                    <div className="text-right">
                      <p className={`font-mono font-bold text-sm ${dark?"text-blue-300":"text-blue-600"}`}>{batida}</p>
                      {diff!==null && <p className={`text-xs ${diff<0?"text-red-400":diff>0?"text-emerald-400":"text-slate-400"}`}>
                        {diff===0?"no horário":`${diff>0?"+":""}${diff}min`}
                      </p>}
                    </div>
                    {podeEditar && <>
                      <button onClick={()=>{setEditIdx(i);setEditVal(batida);}} className="text-slate-500 hover:text-blue-400 transition-colors p-1">
                        <Ic n="edit" size={13}/>
                      </button>
                      <button onClick={()=>excluir(i)} className="text-slate-500 hover:text-red-400 transition-colors p-1">
                        <Ic n="trash" size={13}/>
                      </button>
                    </>}
                  </>
                ) : (
                  <span className={`font-mono text-sm ${dark?"text-slate-600":"text-slate-400"}`}>{padrao}</span>
                )}
              </div>
            </div>
          );
        })}
      </Card>

      {/* Ausência */}
      <Sel label="Ausência / Ocorrência" value={reg.ausencia||""}
        onChange={v=>salvar({...reg,ausencia:v})}
        opts={[
          {value:"",label:"Nenhuma"},
          {value:"falta",label:"❌ Falta injustificada"},
          {value:"atestado",label:"🟡 Atestado médico"},
          {value:"feriado",label:"🔵 Feriado"},
          {value:"ferias",label:"🏖️ Férias"},
          {value:"folga",label:"🔄 Folga compensada"},
        ]}
      />

      {/* Observação */}
      <div>
        <button onClick={()=>setShowObs(!showObs)}
          className={`flex items-center gap-2 text-sm font-medium mb-2 ${dark?"text-slate-300":"text-slate-600"}`}>
          <Ic n={showObs?"chevUp":"chevDown"} size={14}/>
          {reg.observacao ? "Observação (preenchida)" : "Adicionar observação"}
        </button>
        {showObs && (
          <textarea value={reg.observacao||""} onChange={e=>salvar({...reg,observacao:e.target.value})}
            placeholder="Anotações sobre o dia (opcional)..."
            rows={3}
            className="w-full bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none transition-all"/>
        )}
      </div>

      {/* Modal edição */}
      {editIdx!==null && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-xs rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <h3 className={`font-bold ${dark?"text-white":"text-slate-800"}`}>Editar {nomeBatida(editIdx, reg.batidas.length > 4)}</h3>
            <Inp label="Horário" type="time" value={editVal} onChange={setEditVal}/>
            <div className="flex gap-3">
              <Btn onClick={salvarEdicao} cls="flex-1">Salvar</Btn>
              <Btn v="secondary" onClick={()=>setEditIdx(null)} cls="flex-1">Cancelar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// TELA: INÍCIO / DASHBOARD
// ============================================================
function TelaInicio({ config, registros, setRegistros, dark, abrirRelatorioPeriodo }: {
  config: Config;
  registros: Record<string,RegistroDia>;
  setRegistros: React.Dispatch<React.SetStateAction<Record<string,RegistroDia>>>;
  dark: boolean;
  abrirRelatorioPeriodo: (inicio: string, fim: string) => void;
}) {
  const [hora, setHora] = useState<Date|null>(null);
  const [calAno, setCalAno] = useState(()=>new Date().getFullYear());
  const [calMes, setCalMes] = useState(()=>new Date().getMonth());
  const [diaSel, setDiaSel] = useState<string|null>(null);
  const [modoEdicaoCal, setModoEdicaoCal] = useState(false);
  const [regEdicao, setRegEdicao] = useState<RegistroDia>({batidas:[null,null,null,null],editado:[false,false,false,false],ausencia:"",observacao:""});
  const [editBatidaIdx, setEditBatidaIdx] = useState<number|null>(null);
  const [editBatidaVal, setEditBatidaVal] = useState("");

  useEffect(()=>{
    setHora(new Date());
    const t=setInterval(()=>setHora(new Date()),1000);
    return ()=>clearInterval(t);
  },[]);

  const feriados = getFeriados(calAno);
  const hoje = hojeStr();
  const bruto = salarioBrutoNaData(config, hoje);
  const inss = calcINSS(bruto);
  const irrf = calcIRRF(bruto,inss);
  const liquido = salarioLiquido(config);

  // Horas trabalhadas hoje para calcular por hora
  const hoje_d = new Date();
  const diasSemana = Array.from({length:7},(_,i)=>{
    const d=new Date(hoje_d); d.setDate(hoje_d.getDate()-hoje_d.getDay()+i);
    return dataParaStr(d);
  });
  const saldoSemana = diasSemana.reduce((acc,dia)=>{
    const r=registros[dia]; if(!r) return acc;
    return acc+(calcSaldo(batidasEfetivas(r), config, dia)||0);
  },0);

  const periodoAtual = periodoFechamento(hoje, config.fechamentoDia);
  const diasPeriodoAtual = listarDias(periodoAtual.inicio, periodoAtual.fim, true, registros);
  const feriadosPeriodo = getFeriados(new Date().getFullYear());
  const resumoPeriodoAtual = resumoRegistros(diasPeriodoAtual, registros, config, feriadosPeriodo);
  const minPeriodo = resumoPeriodoAtual.considerado;
  const liquidoPorHora=valorHoraLiquida(config);

  // Resumo mês atual
  const mesAtual = periodoMes(new Date().getFullYear(), new Date().getMonth());
  const diasMesAtual = listarDias(mesAtual.inicio, mesAtual.fim, false);
  const diasUteisTotal = contarDiasUteis(mesAtual.inicio, hoje, config, feriadosPeriodo);
  const diasMesComPonto = diasMesAtual.filter(d => d <= hoje && registros[d] && calcSaldo(batidasEfetivas(registros[d]), config, d) !== null).length;
  const faltasMes = diasMesAtual.filter(d => d <= hoje && registros[d]?.ausencia === "falta").length;
  const heMinMes = diasMesAtual.filter(d => d <= hoje && registros[d]).reduce((acc,d)=>{
    const s = calcSaldo(batidasEfetivas(registros[d]), config, d);
    return acc + (s !== null ? Math.max(0,s) : 0);
  }, 0);
  const valorHEMes = valorHoraExtra(heMinMes, config);
  const estimativaMes = liquido + valorHEMes;

  // Calendário
  const primeiroDia=new Date(calAno,calMes,1).getDay();
  const totalDias=new Date(calAno,calMes+1,0).getDate();
  const celulas=Array.from({length:primeiroDia+totalDias},(_,i)=>i<primeiroDia?null:i-primeiroDia+1);

  function statusDia(d:number):{emoji:string;cor:string}|null{
    const str=`${calAno}-${String(calMes+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
    const fer=feriados[str];
    if(fer) return {emoji:"🔵",cor:"text-blue-400"};
    const r=registros[str]; if(!r) return null;
    if(r.ausencia==="atestado") return {emoji:"🟡",cor:"text-yellow-400"};
    if(r.ausencia==="ferias") return {emoji:"🏖️",cor:""};
    if(r.ausencia==="falta") return {emoji:"❌",cor:"text-red-400"};
    if(r.ausencia==="feriado") return {emoji:"🔵",cor:"text-blue-400"};
    if(calcSaldo(batidasEfetivas(r), config, str)!==null) return {emoji:"✅",cor:"text-emerald-400"};
    return null;
  }

  const h=hora?.getHours()??12;
  const saudacao=h<12?"Bom dia ☀️":h<18?"Boa tarde 🌤️":"Boa noite 🌙";

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <Card cls={`p-5 border-blue-500/20 ${dark?"bg-gradient-to-br from-blue-900/40 to-slate-900/60":"bg-gradient-to-br from-blue-50 to-white"}`}>
        <div className="flex justify-between items-start">
          <div>
            <p className="text-xs text-blue-400 font-medium uppercase tracking-widest mb-1">{saudacao}</p>
            <h2 className={`text-xl font-bold ${dark?"text-white":"text-slate-800"}`}>{config.nome||"Bem-vindo ao MeuPonto"}</h2>
            {config.empresa && <p className="text-sm text-slate-400 mt-0.5">{config.empresa} · {config.cargo}</p>}
          </div>
          <div className="text-right">
            <div className={`text-2xl font-bold font-mono tabular-nums ${dark?"text-white":"text-slate-800"}`}>
              {hora?`${String(hora.getHours()).padStart(2,"0")}:${String(hora.getMinutes()).padStart(2,"0")}`:"--:--"}
            </div>
            <div className="text-xs text-slate-400">{hora?`${String(hora.getSeconds()).padStart(2,"0")}s`:"--"}</div>
          </div>
        </div>
      </Card>

      {/* Cards resumo */}
      <div className="grid grid-cols-2 gap-3">
        {[
          {label:"Saldo Semana", value:minToHHMM(saldoSemana), color:saldoSemana>=0?"text-emerald-400":"text-red-400", icon:"trending"},
          {label:"Salário Líquido", value:bruto?`R$ ${liquido.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"—", color:dark?"text-white":"text-slate-800", icon:"dollar"},
          {label:"Líquido / Hora", value:liquidoPorHora>0?`R$ ${liquidoPorHora.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"—", color:"text-blue-400", icon:"clock"},
          {label:"Saldo Período", value:minToHHMM(minPeriodo), color:minPeriodo>=0?"text-emerald-400":"text-red-400", icon:"file"},
        ].map((c,i)=>(
          <Card key={i} cls={`p-4 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <div className="flex items-center gap-2 mb-2">
              <Ic n={c.icon} size={14} cls="text-slate-400"/>
              <span className="text-xs text-slate-400">{c.label}</span>
            </div>
            <p className={`text-lg font-bold font-mono ${c.color}`}>{c.value}</p>
          </Card>
        ))}
      </div>

      {/* Resumo Mensal */}
      <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={`font-semibold text-sm ${dark?"text-white":"text-slate-800"}`}>📊 Resumo do Mês</h3>
          <span className="text-xs text-slate-400">{MESES[new Date().getMonth()]} {new Date().getFullYear()}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            {label:"Dias trabalhados", value:`${diasMesComPonto} / ${diasUteisTotal}`, color:"text-emerald-400"},
            {label:"Faltas", value:faltasMes > 0 ? String(faltasMes) : "Nenhuma", color:faltasMes>0?"text-red-400":"text-slate-400"},
            {label:"Horas extras", value:heMinMes>0?minToHHMM(heMinMes):"—", color:heMinMes>0?"text-blue-400":"text-slate-400"},
            {label:"Estimativa líquida", value:liquido>0?`R$ ${estimativaMes.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"—", color:"text-emerald-400"},
          ].map((item,i)=>(
            <div key={i} className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
              <p className="text-xs text-slate-400 mb-1">{item.label}</p>
              <p className={`font-bold font-mono text-sm ${item.color}`}>{item.value}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Calendário */}
      <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <div className="flex items-center justify-between mb-4">
          <button onClick={()=>{if(calMes===0){setCalMes(11);setCalAno(calAno-1);}else setCalMes(calMes-1);}}
            className="p-1.5 rounded-xl hover:bg-slate-700/50 text-slate-400 hover:text-white transition-all">
            <Ic n="chevLeft" size={16}/>
          </button>
          <button
            onClick={()=>{ const p = periodoMes(calAno, calMes); abrirRelatorioPeriodo(p.inicio, p.fim); }}
            className={`px-3 py-1 rounded-xl font-semibold transition-all ${dark?"text-white hover:bg-slate-700/50":"text-slate-800 hover:bg-slate-100"}`}>
            {MESES[calMes]} {calAno}
          </button>
          <button onClick={()=>{if(calMes===11){setCalMes(0);setCalAno(calAno+1);}else setCalMes(calMes+1);}}
            className="p-1.5 rounded-xl hover:bg-slate-700/50 text-slate-400 hover:text-white transition-all">
            <Ic n="chevRight" size={16}/>
          </button>
        </div>
        {(calMes!==new Date().getMonth() || calAno!==new Date().getFullYear()) && (
          <button
            onClick={()=>{const d=new Date(); setCalMes(d.getMonth()); setCalAno(d.getFullYear());}}
            className="w-full mb-3 py-2 rounded-xl text-xs font-semibold text-blue-300 bg-blue-500/10 border border-blue-500/20 hover:bg-blue-500/20 transition-all">
            Voltar ao mês atual
          </button>
        )}
        <div className="grid grid-cols-7 gap-1 text-center mb-2">
          {DIAS_SEMANA.map(d=><div key={d} className="text-xs text-slate-500 font-medium">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {celulas.map((d,i)=>{
            if(!d) return <div key={i}/>;
            const str=`${calAno}-${String(calMes+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
            const st=statusDia(d);
            const isHoje=str===hoje;
            const fer=feriados[str];
            const r=registros[str];
            const indicadores=[
              fer ? "bg-blue-400" : "",
              r?.ausencia==="falta" ? "bg-red-400" : "",
              r?.ausencia==="atestado" ? "bg-yellow-400" : "",
              r?.ausencia==="ferias" ? "bg-sky-300" : "",
              r && calcSaldo(batidasEfetivas(r), config, str)!==null ? "bg-emerald-400" : "",
            ].filter(Boolean);
            return (
              <button key={i} onClick={()=>setDiaSel(str)}
                className={`relative h-11 flex flex-col items-center justify-center rounded-lg text-xs font-medium transition-all hover:ring-2 hover:ring-blue-500/50
                  ${isHoje?"bg-blue-600 text-white ring-2 ring-blue-400":dark?"text-slate-300 hover:bg-slate-700/50":"text-slate-600 hover:bg-slate-100"}
                  ${fer&&!isHoje?"text-blue-400":""}`}>
                <span className="leading-none">{d}</span>
                {st && <span className="sr-only">{st.emoji}</span>}
                {indicadores.length>0 && (
                  <span className="absolute bottom-1 flex gap-0.5">
                    {indicadores.slice(0,4).map((cor,idx)=><span key={idx} className={`w-1.5 h-1.5 rounded-full ${cor}`}/>)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 mt-3 text-xs text-slate-500">
          <span>✅ OK</span><span>❌ Falta</span><span>🟡 Atestado</span><span>🔵 Feriado</span><span>🏖️ Férias</span>
        </div>
      </Card>

      {/* Modal dia selecionado — popup centralizado */}
      {diaSel && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={()=>{setDiaSel(null);setModoEdicaoCal(false);}}>
          <div className={`w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden ${dark?"bg-slate-800 border border-slate-700":"bg-white border border-slate-200"}`}
            onClick={e=>e.stopPropagation()}>

            {/* Header */}
            <div className={`px-5 py-4 border-b flex justify-between items-center ${dark?"border-slate-700":"border-slate-200"}`}>
              <div>
                <h3 className={`font-bold text-base ${dark?"text-white":"text-slate-800"}`}>{formatarData(diaSel)}</h3>
                <p className="text-xs text-slate-400">
                  {DIAS_SEMANA[strParaData(diaSel).getDay()]}
                  {feriados[diaSel] ? ` · 🔵 ${feriados[diaSel]}` : ""}
                </p>
              </div>
              <button onClick={()=>{setDiaSel(null);setModoEdicaoCal(false);}}
                className="p-2 rounded-xl hover:bg-slate-700/50 text-slate-400 hover:text-white transition-colors">
                <Ic n="x" size={18}/>
              </button>
            </div>

            {/* Conteúdo scrollável */}
            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {!modoEdicaoCal ? (
                // Modo visualização
                <>
                  {(() => {
                    const r = registros[diaSel];
                    const s = r ? calcSaldo(batidasEfetivas(r), config, diaSel) : null;
                    return (
                      <div className="space-y-3">
                        {/* Batidas */}
                        <div className="grid grid-cols-2 gap-2">
                          {(r?.batidas || []).map((_,i)=>(
                            (nome =>
                            <div key={i} className={`p-3 rounded-xl ${dark?"bg-slate-700/50":"bg-slate-100"}`}>
                              <p className="text-xs text-slate-400 mb-1">{nome}</p>
                              <p className={`font-mono font-bold text-sm ${r?.batidas[i]?(dark?"text-blue-300":"text-blue-600"):"text-slate-500"}`}>
                                {r?.batidas[i]||"--:--"}
                              </p>
                            </div>)(nomeBatida(i, (r?.batidas.length||0) > 4))
                          ))}
                        </div>
                        {/* Saldo */}
                        {s!==null && (
                          <div className={`flex justify-between p-3 rounded-xl ${s>=0?"bg-emerald-500/10 border border-emerald-500/20":"bg-red-500/10 border border-red-500/20"}`}>
                            <span className="text-sm text-slate-400">Saldo do dia</span>
                            <span className={`font-mono font-bold ${s>=0?"text-emerald-400":"text-red-400"}`}>{minToHHMM(s)}</span>
                          </div>
                        )}
                        {/* Ausência */}
                        {r?.ausencia && (
                          <Badge color={r.ausencia==="falta"?"red":r.ausencia==="atestado"?"yellow":"blue"}>
                            {r.ausencia}
                          </Badge>
                        )}
                        {/* Observação */}
                        {r?.observacao && (
                          <div className={`p-3 rounded-xl ${dark?"bg-slate-700/30":"bg-slate-100"}`}>
                            <p className="text-xs text-slate-400 mb-1">Observação</p>
                            <p className="text-sm text-slate-300">{r.observacao}</p>
                          </div>
                        )}
                        {!r && (
                          <p className="text-slate-500 text-sm text-center py-2">Nenhum registro para este dia.</p>
                        )}
                      </div>
                    );
                  })()}
                  {/* Botão editar/inserir */}
                  <Btn cls="w-full" v="secondary" sz="sm" onClick={()=>{
                    const r = registros[diaSel];
                    setRegEdicao(r ? {...r} : {batidas:[null,null,null,null],editado:[false,false,false,false],ausencia:"",observacao:""});
                    setModoEdicaoCal(true);
                  }}>
                    <Ic n="edit" size={14}/>
                    {registros[diaSel] ? "Editar registro" : "Inserir registro"}
                  </Btn>
                </>
              ) : (
                // Modo edição
                <div className="space-y-4">
                  <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">Editando marcações</p>
                  {/* Batidas */}
                  <div className="space-y-2">
                    {regEdicao.batidas.map((_,i)=>(
                      (nome =>
                      <div key={i} className={`flex items-center justify-between p-3 rounded-xl ${dark?"bg-slate-700/40":"bg-slate-100"}`}>
                        <div>
                          <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>{nome}</p>
                          <p className={`font-mono text-sm mt-0.5 ${regEdicao.batidas[i]?(dark?"text-blue-300":"text-blue-600"):"text-slate-500"}`}>
                            {regEdicao.batidas[i] || "--:--"}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={()=>{setEditBatidaIdx(i);setEditBatidaVal(regEdicao.batidas[i]||"");}}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-400 transition-colors">
                            <Ic n="edit" size={14}/>
                          </button>
                          {regEdicao.batidas[i] && (
                            <button onClick={()=>{
                              const novas=[...regEdicao.batidas]; novas[i]=null;
                              setRegEdicao(p=>({...p,batidas:novas}));
                            }} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 transition-colors">
                              <Ic n="trash" size={14}/>
                            </button>
                          )}
                        </div>
                      </div>)(nomeBatida(i, regEdicao.batidas.length > 4))
                    ))}
                  </div>
                  <button onClick={()=>setRegEdicao(p=>({...p,batidas:[...p.batidas,null],editado:[...p.editado,false]}))}
                    className="w-full rounded-lg border border-dashed border-slate-600 px-3 py-2 text-xs text-slate-400 hover:border-blue-500 hover:text-blue-300 transition-colors">
                    + Adicionar marcação
                  </button>
                  {/* Ausência */}
                  <Sel label="Ausência" value={regEdicao.ausencia||""}
                    onChange={v=>setRegEdicao(p=>({...p,ausencia:v}))}
                    opts={[
                      {value:"",label:"Nenhuma"},
                      {value:"falta",label:"❌ Falta injustificada"},
                      {value:"atestado",label:"🟡 Atestado médico"},
                      {value:"feriado",label:"🔵 Feriado"},
                      {value:"ferias",label:"🏖️ Férias"},
                      {value:"folga",label:"🔄 Folga compensada"},
                    ]}
                  />
                  {/* Observação */}
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">Observação</label>
                    <textarea value={regEdicao.observacao||""} onChange={e=>setRegEdicao(p=>({...p,observacao:e.target.value}))}
                      placeholder="Anotações sobre o dia..." rows={2}
                      className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none transition-all"/>
                  </div>
                  {/* Botões */}
                  <div className="flex gap-3">
                    <Btn v="secondary" cls="flex-1" sz="sm" onClick={()=>setModoEdicaoCal(false)}>Cancelar</Btn>
                    <Btn v="success" cls="flex-1" sz="sm" onClick={()=>{
                      setRegistros(prev=>({...prev,[diaSel]:regEdicao}));
                      setModoEdicaoCal(false);
                    }}>
                      <Ic n="check" size={14}/>Salvar
                    </Btn>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal editar batida individual */}
      {editBatidaIdx!==null && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-xs rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <h3 className={`font-bold ${dark?"text-white":"text-slate-800"}`}>
              {nomeBatida(editBatidaIdx, regEdicao.batidas.length > 4)}
            </h3>
            <Inp label="Horário" type="time" value={editBatidaVal} onChange={setEditBatidaVal}/>
            <div className="flex gap-3">
              <Btn cls="flex-1" onClick={()=>{
                const novas=[...regEdicao.batidas]; novas[editBatidaIdx]=editBatidaVal;
                const edit=[...regEdicao.editado]; edit[editBatidaIdx]=true;
                setRegEdicao(p=>({...p,batidas:novas,editado:edit}));
                setEditBatidaIdx(null);
              }}>Salvar</Btn>
              <Btn v="secondary" cls="flex-1" onClick={()=>setEditBatidaIdx(null)}>Cancelar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// TELA: FINANCEIRO
// ============================================================
function calcLiquidoRec(r: Recebimento): number {
  const bruto = Number(r.salario)||0;
  const horaExtra = Number(r.horaExtra)||0;
  const acrescimos = Number(r.acrescimos)||0;
  const inss = Number(r.inss)||0;
  const irrf = Number(r.irrf)||0;
  const vt = Number(r.vt)||0;
  const va = Number(r.va)||0;
  const vr = Number(r.vr)||0;
  const planoSaude = Number(r.planoSaude)||0;
  const planoOdonto = Number(r.planoOdonto)||0;
  const outros = Number(r.outros)||0;
  const adiant = Number(r.adiantamento)||0;
  return bruto + horaExtra + acrescimos - inss - irrf - vt - va - vr - planoSaude - planoOdonto - outros - adiant;
}

function calcTotalMes(recs: Recebimento[], competencia: string): number {
  const doMes = recs.filter(r => r.competencia === competencia);
  return doMes.reduce((acc, r) => acc + calcLiquidoRec(r), 0);
}

const TIPOS_RECEITA: {value: TipoRecebimento; label: string; icon: string; color: string; recorrente: boolean}[] = [
  {value:"pagamento", label:"Salário", icon:"💰", color:"blue", recorrente:true},
  {value:"adiantamento", label:"Adiantamento", icon:"💵", color:"gray", recorrente:true},
  {value:"decimo_terceiro", label:"13º", icon:"🎁", color:"yellow", recorrente:false},
  {value:"plr", label:"PLR", icon:"🏆", color:"green", recorrente:false},
  {value:"ferias", label:"Férias", icon:"🏖️", color:"orange", recorrente:false},
  {value:"bonus", label:"Bônus/Comissão", icon:"✨", color:"green", recorrente:false},
  {value:"reembolso", label:"Reembolso", icon:"↩️", color:"gray", recorrente:false},
  {value:"outro", label:"Outro benefício", icon:"➕", color:"orange", recorrente:false},
];
function infoTipo(tipo: TipoRecebimento) {
  return TIPOS_RECEITA.find(t=>t.value===tipo) || TIPOS_RECEITA[TIPOS_RECEITA.length-1];
}
function textoObsRec(r: Recebimento): string {
  const partes = [r.obs, r.acrescimosObs, r.outrosObs].map(v=>(v||"").trim()).filter(Boolean);
  const unicas: string[] = [];
  for (const parte of partes) {
    const norm = parte.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9/]+/g," ").trim();
    const duplicada = unicas.some(u=>{
      const un = u.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9/]+/g," ").trim();
      if (un === norm || un.includes(norm) || norm.includes(un)) return true;
      // "Décimo terceiro 1/2" x "Décimo terceiro. Parcela 1/2"
      const parcela = (t:string)=>/1\s*\/\s*2/.test(t)?"1/2":/2\s*\/\s*2/.test(t)?"2/2":"";
      return /decimo terceiro/.test(un) && /decimo terceiro/.test(norm) && parcela(un) !== "" && parcela(un) === parcela(norm);
    });
    if (!duplicada) unicas.push(parte);
  }
  return unicas.join(" · ");
}
function tipoEfetivoRec(r: Recebimento): TipoRecebimento {
  // Tipo gravado explicitamente pelo usuário prevalece sobre a
  // classificação legada por observação.
  if (r.tipoManual) return r.tipo;
  if (r.tipo !== "pagamento" && r.tipo !== "adiantamento") return r.tipo;
  const obs = textoObsRec(r).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if (/decimo terceiro|13\s*[ºo°]|13o salario/.test(obs)) return "decimo_terceiro";
  if (/\bplr\b|participacao (nos|de) lucros/.test(obs)) return "plr";
  if (/ferias|terco constitucional|1\/3/.test(obs)) return "ferias";
  return r.tipo;
}
function classificarRec(r: Recebimento): {tipo: TipoRecebimento; recorrente: number; extra: number; liquido: number} {
  const tipo = tipoEfetivoRec(r);
  const liquido = calcLiquidoRec(r);
  if (infoTipo(tipo).recorrente) return {tipo, recorrente: liquido, extra: 0, liquido};
  // Lançamento antigo misto: salário + extra em "Outros acréscimos" com observação.
  // Separa só o acréscimo como extra, sem alterar o dado salvo.
  if (!r.tipoManual && (r.tipo === "pagamento" || r.tipo === "adiantamento") && parseValor(r.salario) > 0 && parseValor(r.acrescimos) > 0) {
    const extra = Math.min(parseValor(r.acrescimos), Math.max(liquido, 0));
    return {tipo, recorrente: liquido - extra, extra, liquido};
  }
  return {tipo, recorrente: 0, extra: liquido, liquido};
}
function calcTotaisMes(recs: Recebimento[], competencia: string) {
  return recs.filter(r=>r.competencia===competencia).reduce((acc,r)=>{
    const c = classificarRec(r);
    acc.total += c.liquido; acc.recorrente += c.recorrente; acc.extra += c.extra;
    return acc;
  }, {total:0, recorrente:0, extra:0});
}

const FORM_VAZIO: Omit<Recebimento,"id"> = {
  dataRecebimento: "", competencia: "", tipo: "pagamento", obs: "",
  salario: "", horaExtra: "", acrescimos: "", acrescimosObs: "",
  adiantamento: "", inss: "", irrf: "", vt: "", va: "", vr: "",
  planoSaude: "", planoOdonto: "",
  outros: "", outrosObs: ""
};

function TelaFinanceiro({ config, registros, financeiro, setFinanceiro, periodos = [], dark }: {
  config: Config; registros: Record<string,RegistroDia>;
  financeiro: {recebimentos: Recebimento[]};
  setFinanceiro: React.Dispatch<React.SetStateAction<{recebimentos: Recebimento[]}>>;
  periodos: Periodo[];
  dark: boolean;
}) {
  const [aba, setAba] = useState("resumo");
  const [form, setForm] = useState<Omit<Recebimento,"id">>(FORM_VAZIO);
  const [formInicial, setFormInicial] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number|null>(null);
  const [viewRec, setViewRec] = useState<Recebimento|null>(null);
  const [adiantHint, setAdiantHint] = useState("");
  const [filtroInicio, setFiltroInicio] = useState("");
  const [filtroFim, setFiltroFim] = useState("");
  const [filtroTipo, setFiltroTipo] = useState<"todos"|TipoRecebimento>("todos");

  const bruto=salarioBrutoNaData(config, hojeStr());
  const inss=calcINSS(bruto), irrf=calcIRRF(bruto,inss), liquido=salarioLiquido(config);
  const rec=financeiro.recebimentos||[];
  const recFiltrados = rec.filter(r=>entreDatas(r.dataRecebimento || `${r.competencia}-01`, filtroInicio, filtroFim));
  const heFinanceiroMin = horasExtrasFinanceiras(periodos, registros, config, filtroInicio, filtroFim);
  const heFinanceiroValor = valorHoraExtra(heFinanceiroMin, config);
  const competenciaAtual = hojeStr().slice(0,7);

  function getAdiantamentoCompetencia(competencia: string): string {
    const adi = rec.filter(r => r.competencia === competencia && tipoEfetivoRec(r) === "adiantamento");
    if (adi.length === 0) return "";
    return adi[adi.length-1].salario || "";
  }
  function ultimoAdiantamento(): Recebimento|undefined {
    return rec.filter(r=>tipoEfetivoRec(r)==="adiantamento")
      .slice().sort((a,b)=>(a.dataRecebimento||a.competencia).localeCompare(b.dataRecebimento||b.competencia)).pop();
  }
  function dataSugerida(tipo: TipoRecebimento): {data: string; competencia: string} {
    const hoje = new Date();
    const compAtual = competenciaAtual;
    if (tipo !== "pagamento" && tipo !== "adiantamento") return {data: hojeStr(), competencia: compAtual};
    const diaConfig = tipo === "pagamento" ? config.pagamentoDia : config.adiantamentoDia;
    const dia = Math.max(1, Math.min(28, Number(diaConfig)|| (tipo==="pagamento"?5:20)));
    const data = `${hoje.getFullYear()}-${String(hoje.getMonth()+1).padStart(2,"0")}-${String(dia).padStart(2,"0")}`;
    // Pagamento no início do mês normalmente fecha a competência do mês anterior.
    let competencia = compAtual;
    if (tipo === "pagamento" && dia <= 15) {
      const anterior = new Date(hoje.getFullYear(), hoje.getMonth()-1, 1);
      competencia = `${anterior.getFullYear()}-${String(anterior.getMonth()+1).padStart(2,"0")}`;
    }
    return {data, competencia};
  }
  function montarForm(tipo: TipoRecebimento, base?: Omit<Recebimento,"id">): Omit<Recebimento,"id"> {
    const sugestao = dataSugerida(tipo);
    const comum: Omit<Recebimento,"id"> = {
      ...FORM_VAZIO,
      tipo,
      dataRecebimento: base?.dataRecebimento || sugestao.data,
      competencia: base?.competencia || sugestao.competencia,
      obs: base?.obs || "",
      parcelaDecimo: tipo==="decimo_terceiro" ? (base?.parcelaDecimo || "1a") : undefined,
    };
    if (tipo === "pagamento") {
      const hint = getAdiantamentoCompetencia(comum.competencia);
      setAdiantHint(hint);
      return {
        ...comum,
        salario: bruto ? bruto.toFixed(2) : "",
        inss: bruto ? calcINSS(bruto).toFixed(2) : "",
        irrf: bruto ? calcIRRF(bruto, calcINSS(bruto)).toFixed(2) : "",
        vt: config.descontoVT || "", va: config.descontoVA || "", vr: config.descontoVR || "",
        planoSaude: config.descontoPlanoSaude || "", planoOdonto: config.descontoPlanoOdonto || "",
        outros: config.descontoOutros || "", outrosObs: config.descontoOutrosObs || "",
        adiantamento: hint || "",
      };
    }
    setAdiantHint("");
    if (tipo === "adiantamento") {
      const ultimo = ultimoAdiantamento();
      const percentual = Number(config.adiantamentoPercentual)||0;
      const valor = ultimo && parseValor(ultimo.salario)>0
        ? parseValor(ultimo.salario)
        : (percentual>0 && bruto>0 ? bruto*percentual/100 : 0);
      return {...comum, salario: valor ? valor.toFixed(2) : ""};
    }
    if (tipo === "decimo_terceiro") {
      return {...comum, salario: bruto ? (bruto/2).toFixed(2) : "", obs: comum.obs || "Décimo terceiro 1/2"};
    }
    return comum;
  }
  function abrirNovoForm(tipo: TipoRecebimento = "pagamento") {
    const novo = montarForm(tipo);
    setForm(novo);
    setFormInicial(JSON.stringify(novo));
    setEditId(null);
    setShowForm(true);
  }
  function trocarTipo(tipo: TipoRecebimento) {
    if (editId !== null) {
      setForm(p=>({...p, tipo, parcelaDecimo: tipo==="decimo_terceiro" ? (p.parcelaDecimo||"1a") : undefined}));
      return;
    }
    const novo = montarForm(tipo, form);
    setForm(novo);
  }
  function abrirEditar(r: Recebimento) {
    const classe = classificarRec(r);
    // Lançamento antigo misto (salário + extra no mesmo registro) mantém o tipo
    // original ao editar, para não converter o salário inteiro em extra.
    const tipoEditavel = classe.recorrente !== 0 && classe.extra !== 0 ? r.tipo : tipoEfetivoRec(r);
    const editavel: Omit<Recebimento,"id"> = {
      dataRecebimento: r.dataRecebimento, competencia: r.competencia, tipo: tipoEditavel,
      // Observação antiga (obs/acrescimosObs/outrosObs) vira um campo só,
      // editável e preservado, sem duplicar no texto exibido.
      obs: textoObsRec(r), parcelaDecimo: r.parcelaDecimo,
      salario: r.salario||"", horaExtra: r.horaExtra||"",
      acrescimos: r.acrescimos||"", acrescimosObs: "",
      adiantamento: r.adiantamento||"",
      inss: r.inss||"", irrf: r.irrf||"", vt: r.vt||"", va: r.va||"", vr: r.vr||"",
      planoSaude: r.planoSaude||"", planoOdonto: r.planoOdonto||"",
      outros: r.outros||"", outrosObs: ""
    };
    setForm(editavel);
    setFormInicial(JSON.stringify(editavel));
    setAdiantHint("");
    setEditId(r.id);
    setViewRec(null);
    setShowForm(true);
  }
  const camposMonetarios: (keyof Omit<Recebimento,"id">)[] = ["salario","horaExtra","acrescimos","adiantamento","inss","irrf","vt","va","vr","planoSaude","planoOdonto","outros"];
  const liquidoForm = calcLiquidoRec({...form, id:0} as Recebimento);
  const formValido = !!form.dataRecebimento && /^\d{4}-\d{2}$/.test(form.competencia)
    && parseValor(form.salario) > 0
    && camposMonetarios.every(c=>parseValor(form[c] as string) >= 0)
    && liquidoForm >= 0;
  const duplicado = rec.some(r=>r.id!==editId && r.competencia===form.competencia && tipoEfetivoRec(r)===form.tipo
    && (form.tipo!=="decimo_terceiro" || !r.parcelaDecimo || !form.parcelaDecimo || r.parcelaDecimo===form.parcelaDecimo));
  function salvar() {
    if (!formValido) return;
    const limpo: Omit<Recebimento,"id"> = {...form, tipoManual: true};
    // Firestore rejeita valores undefined (ex.: parcelaDecimo fora do 13º)
    // e o erro síncrono do setDoc derrubava a tela ao atualizar.
    (Object.keys(limpo) as (keyof typeof limpo)[]).forEach(k=>{
      if (limpo[k] === undefined) delete limpo[k];
    });
    if (limpo.tipo !== "decimo_terceiro") delete limpo.parcelaDecimo;
    camposMonetarios.forEach(c=>{
      const v = parseValor(limpo[c] as string);
      (limpo as Record<string,unknown>)[c] = v ? v.toFixed(2) : "";
    });
    if (editId !== null) {
      setFinanceiro(p=>({...p, recebimentos: p.recebimentos.map(r=>r.id===editId?{...limpo,id:editId}:r)}));
    } else {
      setFinanceiro(p=>({...p, recebimentos:[...p.recebimentos,{...limpo,id:Date.now()}]}));
    }
    setShowForm(false);
    setForm(FORM_VAZIO);
    setEditId(null);
  }
  function fecharForm() {
    if (JSON.stringify(form) !== formInicial && !window.confirm("Descartar as alterações deste lançamento?")) return;
    setShowForm(false);
    setEditId(null);
  }
  function excluir(id: number) {
    if(!window.confirm("Excluir este registro?")) return;
    setFinanceiro(p=>({...p, recebimentos: p.recebimentos.filter(r=>r.id!==id)}));
    setViewRec(null);
  }

  const porCompetencia: Record<string, Recebimento[]> = {};
  recFiltrados.forEach(r => {
    if (!porCompetencia[r.competencia]) porCompetencia[r.competencia] = [];
    porCompetencia[r.competencia].push(r);
  });
  const competencias = Object.keys(porCompetencia).sort();
  const dadosGrafico = competencias.map(c => {
    const [ano, mes] = c.split("-");
    const totais = calcTotaisMes(recFiltrados, c);
    return {
      mes: MESES_CURTOS[parseInt(mes)-1]+"/"+ano.slice(2),
      recorrente: Math.round(totais.recorrente*100)/100,
      extras: Math.round(totais.extra*100)/100,
      total: Math.round(totais.total*100)/100,
    };
  });
  // Média recorrente: só meses fechados com salário/adiantamento; mês atual
  // sem pagamento e meses futuros ficam fora para não puxar a média.
  const competenciasMedia = competencias.filter(c=>{
    if (c > competenciaAtual) return false;
    const recs = porCompetencia[c];
    const temRecorrente = recs.some(r=>classificarRec(r).recorrente !== 0);
    if (!temRecorrente) return false;
    // Mês sem pagamento do salário é parcial (ex.: só adiantamento/extra).
    if (!recs.some(r=>tipoEfetivoRec(r)==="pagamento")) return false;
    return true;
  });
  const mediaRecorrente = competenciasMedia.length
    ? competenciasMedia.reduce((a,c)=>a+calcTotaisMes(recFiltrados,c).recorrente,0)/competenciasMedia.length
    : liquido;
  const mediaComExtras = competenciasMedia.length
    ? competenciasMedia.reduce((a,c)=>a+calcTotaisMes(recFiltrados,c).total,0)/competenciasMedia.length
    : mediaRecorrente;
  const extrasPeriodo = recFiltrados.reduce((a,r)=>a+classificarRec(r).extra,0);
  const anoAtual = String(new Date().getFullYear());
  const extrasAno = rec.filter(r=>(r.competencia||"").startsWith(anoAtual)).reduce((a,r)=>a+classificarRec(r).extra,0);
  const recebidoAno = rec.filter(r=>(r.competencia||"").startsWith(anoAtual)).reduce((a,r)=>a+calcLiquidoRec(r),0);

  const descontosFixos = totalDescontosFixos(config);
  const dadosPizza=[
    {name:"INSS",value:Math.round(inss*100)/100},
    {name:"IRRF",value:Math.round(irrf*100)/100},
    ...(descontosFixos>0?[{name:"Outros descontos",value:Math.round(descontosFixos*100)/100}]:[]),
    {name:"Líquido",value:Math.round(liquido*100)/100},
  ];
  const CORES=["#ef4444","#f59e0b","#a855f7","#10b981"];

  const hoje_d=new Date();
  const dadosBH=Array.from({length:6},(_,i)=>{
    const d=new Date(hoje_d.getFullYear(),hoje_d.getMonth()-5+i,1);
    const ano=d.getFullYear(), mes=d.getMonth();
    const total=new Date(ano,mes+1,0).getDate();
    let saldo=0;
    for(let dd=1;dd<=total;dd++){
      const str=`${ano}-${String(mes+1).padStart(2,"0")}-${String(dd).padStart(2,"0")}`;
      if(!entreDatas(str, filtroInicio, filtroFim)) continue;
      const r=registros[str]; if(!r) continue;
      saldo+=calcSaldo(batidasEfetivas(r), config, str)||0;
    }
    return {mes:MESES_CURTOS[mes], saldo:parseFloat((saldo/60).toFixed(1))};
  });

  const abas=["resumo","gráficos","tabelas","histórico"];
  const fmtComp = (c: string) => { const [a,m]=c.split("-"); return `${MESES_CURTOS[parseInt(m)-1]}/${a}`; };
  const recHistorico = filtroTipo==="todos" ? recFiltrados : recFiltrados.filter(r=>tipoEfetivoRec(r)===filtroTipo);
  const porCompetenciaHistorico: Record<string, Recebimento[]> = {};
  recHistorico.forEach(r=>{
    if (!porCompetenciaHistorico[r.competencia]) porCompetenciaHistorico[r.competencia]=[];
    porCompetenciaHistorico[r.competencia].push(r);
  });
  const competenciasHistorico = Object.keys(porCompetenciaHistorico).sort();
  const ehExtra = !infoTipo(form.tipo).recorrente;

  return (
    <div className="space-y-4 pb-6">
      <Btn onClick={()=>abrirNovoForm("pagamento")} cls="w-full" sz="lg">
        <Ic n="plus" size={16}/>Nova Receita
      </Btn>
      <div className={`flex gap-1 p-1 rounded-xl ${dark?"bg-slate-800/50":"bg-slate-100"}`}>
        {abas.map(a=>(
          <button key={a} onClick={()=>setAba(a)}
            className={`flex-1 py-2 text-xs font-medium rounded-lg capitalize transition-all duration-200
              ${aba===a?"bg-blue-600 text-white shadow":dark?"text-slate-400 hover:text-white":"text-slate-500 hover:text-slate-800"}`}>
            {a==="gráficos"?"Gráficos":a.charAt(0).toUpperCase()+a.slice(1)}
          </button>
        ))}
      </div>

      {aba!=="tabelas" && (
        <Card cls={`p-3 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <div className="grid grid-cols-2 gap-3">
            <Inp label="Data inicial" type="date" value={filtroInicio} onChange={setFiltroInicio}/>
            <Inp label="Data final" type="date" value={filtroFim} onChange={setFiltroFim}/>
          </div>
          {(filtroInicio || filtroFim) && (
            <button onClick={()=>{setFiltroInicio("");setFiltroFim("");}} className="mt-2 text-xs text-blue-400 hover:text-blue-300 font-semibold">
              Limpar filtro
            </button>
          )}
        </Card>
      )}

      {aba==="resumo" && (
        <div className="space-y-4">
          <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <h3 className={`font-semibold mb-4 ${dark?"text-white":"text-slate-800"}`}>Simulação Salarial</h3>
            {(() => {
              const linhas = [
                {label:"Salário Bruto",value:bruto,neg:false,color:"text-white"},
                {label:"INSS",value:inss,neg:true,color:"text-red-400"},
                {label:"IRRF",value:irrf,neg:true,color:"text-red-400"},
                ...(Number(config.descontoVT)>0?[{label:"Vale Transporte",value:Number(config.descontoVT),neg:true,color:"text-orange-400"}]:[]),
                ...(Number(config.descontoVA)>0?[{label:"Vale Alimentação",value:Number(config.descontoVA),neg:true,color:"text-orange-400"}]:[]),
                ...(Number(config.descontoVR)>0?[{label:"Vale Refeição",value:Number(config.descontoVR),neg:true,color:"text-orange-400"}]:[]),
                ...(Number(config.descontoPlanoSaude)>0?[{label:"Plano de Saúde",value:Number(config.descontoPlanoSaude),neg:true,color:"text-purple-400"}]:[]),
                ...(Number(config.descontoPlanoOdonto)>0?[{label:"Plano Odontológico",value:Number(config.descontoPlanoOdonto),neg:true,color:"text-purple-400"}]:[]),
                ...(Number(config.descontoOutros)>0?[{label:config.descontoOutrosObs||"Outros descontos",value:Number(config.descontoOutros),neg:true,color:"text-slate-400"}]:[]),
              ];
              return linhas.map((item,i)=>(
                <div key={i} className={`flex justify-between py-2 ${i<linhas.length-1?(dark?"border-b border-slate-700/50":"border-b border-slate-200"):""}`}>
                  <span className="text-sm text-slate-400">{item.label}</span>
                  <span className={`font-mono font-bold ${item.color}`}>{item.neg?"-":""}{fmtBRL(item.value)}</span>
                </div>
              ));
            })()}
            <div className="flex justify-between py-3 px-3 mt-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <span className="font-semibold text-emerald-300">Salário Líquido Estimado</span>
              <span className="font-mono font-bold text-emerald-400 text-lg">{fmtBRL(liquido)}</span>
            </div>
          </Card>
          {competencias.length>0 && (
            <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
              <h3 className={`font-semibold mb-2 ${dark?"text-white":"text-slate-800"}`}>Média Mensal Recorrente</h3>
              <p className="text-3xl font-bold text-emerald-400 font-mono">{fmtBRL(mediaRecorrente)}</p>
              <p className="text-xs text-slate-400 mt-1">
                Salário + adiantamento em {competenciasMedia.length} mês(es) fechado(s). 13º, PLR e outros extras ficam fora; mês atual sem pagamento também.
              </p>
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  <p className="text-xs text-slate-400">Extras no período</p>
                  <p className="font-mono font-bold text-yellow-300">{fmtBRL(extrasPeriodo)}</p>
                </div>
                <div className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  <p className="text-xs text-slate-400">Média com extras</p>
                  <p className="font-mono font-bold text-blue-300">{fmtBRL(mediaComExtras)}</p>
                </div>
                <div className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  <p className="text-xs text-slate-400">Extras em {anoAtual}</p>
                  <p className="font-mono font-bold text-yellow-300">{fmtBRL(extrasAno)}</p>
                </div>
                <div className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  <p className="text-xs text-slate-400">Recebido em {anoAtual}</p>
                  <p className="font-mono font-bold text-emerald-400">{fmtBRL(recebidoAno)}</p>
                </div>
              </div>
            </Card>
          )}
          <Card cls={`p-5 border-blue-500/20 ${dark?"bg-blue-900/20":"bg-blue-50 border-blue-200"}`}>
            <h3 className={`font-semibold mb-3 ${dark?"text-white":"text-slate-800"}`}>Horas Extras do Período</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-slate-400">Horas consideradas</p>
                <p className="font-mono font-bold text-blue-300">{minToHHMM(heFinanceiroMin)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Valor estimado</p>
                <p className="font-mono font-bold text-emerald-400">{fmtBRL(heFinanceiroValor)}</p>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-2">Quando houver Hora Extra RH em período fechado, ela tem prioridade sobre o cálculo automático.</p>
          </Card>
        </div>
      )}

      {aba==="gráficos" && (
        <div className="space-y-4">
          {dadosGrafico.length>0 && (
            <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
              <h3 className={`font-semibold mb-1 ${dark?"text-white":"text-slate-800"}`}>Evolução do Líquido Mensal</h3>
              <p className="text-xs text-slate-500 mb-3">Verde: recorrente · Amarelo: extras (13º, PLR etc.)</p>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={dadosGrafico}>
                  <XAxis dataKey="mes" stroke="#64748b" fontSize={10} interval={0} angle={-35} textAnchor="end" height={42}/>
                  <YAxis stroke="#64748b" fontSize={10} tickFormatter={(v:unknown)=>`R$${(Number(v)/1000).toLocaleString("pt-BR",{maximumFractionDigits:1})}k`}/>
                  <Tooltip formatter={(v:unknown,name:unknown)=>[fmtBRL(Number(v)), name==="recorrente"?"Recorrente":"Extras"]} contentStyle={{background:"#1e293b",border:"1px solid #334155",borderRadius:12}}/>
                  <Legend formatter={(v:string)=>v==="recorrente"?"Recorrente":"Extras"}/>
                  <Bar dataKey="recorrente" stackId="total" fill="#10b981" radius={[0,0,0,0]}/>
                  <Bar dataKey="extras" stackId="total" fill="#f59e0b" radius={[4,4,0,0]}/>
                  {mediaRecorrente>0 && <ReferenceLine y={mediaRecorrente} stroke="#38bdf8" strokeDasharray="4 4"/>}
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}
          <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <h3 className={`font-semibold mb-4 ${dark?"text-white":"text-slate-800"}`}>Composição Salarial Estimada</h3>
            <div className="flex items-center gap-4">
              <ResponsiveContainer width={140} height={140}>
                <PieChart>
                  <Pie data={dadosPizza} cx={65} cy={65} innerRadius={40} outerRadius={65} dataKey="value">
                    {dadosPizza.map((_,i)=><Cell key={i} fill={CORES[i]}/>)}
                  </Pie>
                  <Tooltip formatter={(v:unknown)=>fmtBRL(Number(v))} contentStyle={{background:"#1e293b",border:"1px solid #334155",borderRadius:12}}/>
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-2 flex-1">
                {dadosPizza.map((d,i)=>(
                  <div key={i} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{background:CORES[i]}}/>
                    <span className="text-xs text-slate-400">{d.name}</span>
                    <span className="text-xs font-mono text-slate-300 ml-auto">{fmtBRL(d.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
          <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <h3 className={`font-semibold mb-4 ${dark?"text-white":"text-slate-800"}`}>Banco de Horas (últimos 6 meses)</h3>
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={dadosBH}>
                <XAxis dataKey="mes" stroke="#64748b" fontSize={10}/>
                <YAxis stroke="#64748b" fontSize={10} tickFormatter={(v:unknown)=>`${Number(v).toLocaleString("pt-BR")}h`}/>
                <Tooltip formatter={(v:unknown)=>`${Number(v).toLocaleString("pt-BR")}h`} contentStyle={{background:"#1e293b",border:"1px solid #334155",borderRadius:12}}/>
                <Bar dataKey="saldo" radius={[4,4,0,0]}>
                  {dadosBH.map((d,i)=><Cell key={i} fill={d.saldo>=0?"#10b981":"#ef4444"}/>)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      {aba==="tabelas" && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">Tabelas oficiais mais recentes cadastradas no app (base 2025). Atualize os valores quando a tabela do ano vigente for publicada.</p>
          <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <h3 className={`font-semibold mb-3 ${dark?"text-white":"text-slate-800"}`}>Tabela INSS (base 2025)</h3>
            <p className="text-xs text-slate-400 mb-3">Desconto progressivo por faixa de salário.</p>
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-700">
                <th className="text-left py-2">Faixa</th><th className="text-right py-2">Alíq.</th><th className="text-right py-2">Você</th>
              </tr></thead>
              <tbody>
                {INSS_2025.map((f,i)=>{
                  const ant=i>0?INSS_2025[i-1].ate:0;
                  const nf=bruto>=ant&&bruto<=f.ate;
                  return <tr key={i} className={`border-b border-slate-700/30 ${nf?"bg-blue-500/10":""}`}>
                    <td className={`py-2 text-left text-xs ${nf?"text-blue-300 font-semibold":"text-slate-400"}`}>{nf?"◀ ":""}Até {fmtBRL(f.ate)}</td>
                    <td className={`py-2 text-right text-xs ${nf?"text-blue-300":"text-slate-400"}`}>{fmtPct(f.aliquota)}</td>
                    <td className={`py-2 text-right font-mono text-xs ${nf?"text-blue-300 font-semibold":"text-slate-500"}`}>{nf?fmtBRL(inss):"—"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </Card>
          <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <h3 className={`font-semibold mb-3 ${dark?"text-white":"text-slate-800"}`}>Tabela IRRF (base 2025)</h3>
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-slate-500 border-b border-slate-700">
                <th className="text-left py-2">Base</th><th className="text-right py-2">Alíq.</th><th className="text-right py-2">Dedução</th>
              </tr></thead>
              <tbody>
                {IRRF_2025.map((f,i)=>{
                  const base=bruto-inss;
                  const nf=base<=f.ate&&(i===0||base>IRRF_2025[i-1].ate);
                  return <tr key={i} className={`border-b border-slate-700/30 ${nf?"bg-yellow-500/10":""}`}>
                    <td className={`py-2 text-left text-xs ${nf?"text-yellow-300 font-semibold":"text-slate-400"}`}>{nf?"◀ ":""}{f.ate===Infinity?"Acima de R$ 4.664,68":`Até ${fmtBRL(f.ate)}`}</td>
                    <td className={`py-2 text-right text-xs ${nf?"text-yellow-300":"text-slate-400"}`}>{fmtPct(f.aliquota)}</td>
                    <td className="py-2 text-right font-mono text-xs text-slate-500">{f.deducao>0?fmtBRL(f.deducao):"—"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {aba==="histórico" && (
        <div className="space-y-3">
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button onClick={()=>setFiltroTipo("todos")}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${filtroTipo==="todos"?"bg-blue-600 text-white border-blue-500":"border-slate-600 text-slate-400"}`}>
              Todos
            </button>
            {TIPOS_RECEITA.map(t=>(
              <button key={t.value} onClick={()=>setFiltroTipo(t.value)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${filtroTipo===t.value?"bg-blue-600 text-white border-blue-500":"border-slate-600 text-slate-400"}`}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
          {competenciasHistorico.length===0 ? (
            <div className="text-center py-10 text-slate-400">
              <Ic n="dollar" size={32} cls="mx-auto mb-3 opacity-30"/>
              <p className="text-sm">Nenhum recebimento registrado</p>
              <Btn onClick={()=>abrirNovoForm("pagamento")} cls="mt-4" sz="sm">Nova Receita</Btn>
            </div>
          ) : competenciasHistorico.slice().reverse().map(comp=>{
            const recsComp = porCompetenciaHistorico[comp];
            const totais = calcTotaisMes(recHistorico, comp);
            const tiposPresentes = Array.from(new Set(recsComp.map(r=>tipoEfetivoRec(r))));
            return (
              <Card key={comp} cls={`border-slate-700/50 overflow-hidden ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
                <div className={`px-4 py-3 border-b flex justify-between items-start gap-3 ${dark?"border-slate-700/50":"border-slate-200"}`}>
                  <div>
                    <p className={`font-semibold ${dark?"text-white":"text-slate-800"}`}>{fmtComp(comp)}{comp===competenciaAtual?" · mês atual":""}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {tiposPresentes.map(t=><Badge key={t} color={infoTipo(t).color}>{infoTipo(t).label}</Badge>)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-bold text-emerald-400">{fmtBRL(totais.total)}</p>
                    <p className="text-xs text-slate-500">recorrente {fmtBRL(totais.recorrente)}</p>
                    {totais.extra!==0 && <p className="text-xs text-yellow-300">extras {fmtBRL(totais.extra)}</p>}
                  </div>
                </div>
                {recsComp.map(r=>{
                  const c = classificarRec(r);
                  const info = infoTipo(c.tipo);
                  return (
                    <button key={r.id} onClick={()=>setViewRec(r)}
                      className={`w-full flex items-center justify-between px-4 py-3 transition-all text-left
                        ${dark?"border-b border-slate-700/20 last:border-0 hover:bg-slate-700/30":"border-b border-slate-100 last:border-0 hover:bg-slate-50"}`}>
                      <div>
                        <p className={`text-sm font-medium ${dark?"text-slate-300":"text-slate-600"}`}>{info.icon} {info.label}</p>
                        <p className="text-xs text-slate-500">{formatarData(r.dataRecebimento)}{textoObsRec(r)?` · ${textoObsRec(r)}`:""}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono text-sm font-bold ${c.liquido>=0?"text-emerald-400":"text-red-400"}`}>{fmtBRL(c.liquido)}</span>
                        <Ic n="chevRight" size={14} cls="text-slate-500"/>
                      </div>
                    </button>
                  );
                })}
              </Card>
            );
          })}
        </div>
      )}

      {viewRec && (()=>{ const info=infoTipo(tipoEfetivoRec(viewRec)); return (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center sm:items-center p-0 sm:p-4">
          <div className={`w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <div className="flex justify-between items-start">
              <div>
                <h3 className={`font-bold text-lg ${dark?"text-white":"text-slate-800"}`}>{info.icon} {info.label}</h3>
                <p className="text-xs text-slate-400">{formatarData(viewRec.dataRecebimento)} · competência {fmtComp(viewRec.competencia)}</p>
                {textoObsRec(viewRec) && <p className="text-xs text-slate-500 italic mt-1">"{textoObsRec(viewRec)}"</p>}
              </div>
              <button onClick={()=>setViewRec(null)} className="text-slate-400 hover:text-white p-1"><Ic n="x" size={18}/></button>
            </div>
            <div className="space-y-2">
              {[
                {l:"Valor bruto", v:viewRec.salario, pos:true},
                {l:"Hora Extra", v:viewRec.horaExtra||"0", pos:true},
                {l:"Outros acréscimos", v:viewRec.acrescimos, pos:true},
                {l:"INSS", v:viewRec.inss, pos:false},
                {l:"IRRF", v:viewRec.irrf, pos:false},
                {l:"Vale Transporte", v:viewRec.vt, pos:false},
                {l:"Vale Alimentação", v:viewRec.va||"0", pos:false},
                {l:"Vale Refeição", v:viewRec.vr, pos:false},
                {l:"Plano de Saúde", v:viewRec.planoSaude||"0", pos:false},
                {l:"Plano Odontológico", v:viewRec.planoOdonto||"0", pos:false},
                {l:"Adiantamento descontado", v:viewRec.adiantamento, pos:false},
                {l:"Outros descontos", v:viewRec.outros, pos:false},
              ].filter(i=>parseValor(i.v)>0).map((item,i)=>(
                <div key={i} className="flex justify-between items-center py-1.5">
                  <span className="text-sm text-slate-400">{item.l}</span>
                  <span className={`font-mono text-sm font-semibold ${item.pos?"text-emerald-400":"text-red-400"}`}>
                    {item.pos?"+ ":"- "}{fmtBRL(parseValor(item.v))}
                  </span>
                </div>
              ))}
              <div className={`flex justify-between py-3 px-3 rounded-xl mt-2 ${dark?"bg-slate-700/50":"bg-slate-100"}`}>
                <span className={`font-semibold ${dark?"text-white":"text-slate-800"}`}>Líquido</span>
                <span className="font-mono font-bold text-emerald-400 text-lg">{fmtBRL(calcLiquidoRec(viewRec))}</span>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <Btn onClick={()=>abrirEditar(viewRec)} cls="flex-1" v="secondary" sz="sm"><Ic n="edit" size={14}/> Editar</Btn>
              <Btn onClick={()=>excluir(viewRec.id)} cls="flex-1" v="danger" sz="sm"><Ic n="trash" size={14}/> Excluir</Btn>
            </div>
          </div>
        </div>
      );})()}

      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center sm:items-center p-0 sm:p-4 overflow-y-auto">
          <div className={`w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <div className="flex justify-between items-center">
              <h3 className={`font-bold text-lg ${dark?"text-white":"text-slate-800"}`}>{editId?"Editar Receita":"Nova Receita"}</h3>
              <button onClick={fecharForm} className="text-slate-400 hover:text-white p-1"><Ic n="x" size={18}/></button>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wide block mb-2">Tipo de receita</label>
              <div className="flex flex-wrap gap-2">
                {TIPOS_RECEITA.map(t=>(
                  <button key={t.value} onClick={()=>trocarTipo(t.value)}
                    className={`px-3 py-2 rounded-full text-xs font-semibold border transition-all
                      ${form.tipo===t.value?"bg-blue-600 text-white border-blue-500":"border-slate-600 text-slate-400 hover:border-blue-500"}`}>
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                {ehExtra ? "Extra: entra no total recebido, mas fica fora da média mensal recorrente." : "Recorrente: entra na média mensal."}
              </p>
            </div>

            {form.tipo==="decimo_terceiro" && (
              <div className="flex gap-2">
                {(["1a","2a"] as const).map(parcela=>(
                  <button key={parcela} onClick={()=>setForm(p=>({...p,parcelaDecimo:parcela,obs:`Décimo terceiro ${parcela==="1a"?"1/2":"2/2"}`}))}
                    className={`flex-1 py-2 rounded-xl text-sm font-semibold border ${form.parcelaDecimo===parcela?"bg-yellow-600 text-white border-yellow-500":"border-slate-600 text-slate-400"}`}>
                    {parcela==="1a"?"1ª parcela":"2ª parcela"}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Inp label="Data recebimento" type="date" value={form.dataRecebimento} onChange={v=>setForm(p=>({...p,dataRecebimento:v}))}/>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">Competência</label>
                <input type="month" value={form.competencia} onChange={e=>setForm(p=>({...p,competencia:e.target.value}))}
                  className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"/>
              </div>
            </div>

            <div className={`p-3 rounded-xl space-y-3 ${dark?"bg-emerald-900/20 border border-emerald-500/20":"bg-emerald-50"}`}>
              <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wide">+ Entradas</p>
              <MoneyInp label={form.tipo==="adiantamento"?"Valor do adiantamento (R$)":ehExtra?"Valor bruto (R$)":"Salário bruto (R$)"}
                value={form.salario} onChange={v=>setForm(p=>({...p,salario:v}))}
                hint={form.tipo==="adiantamento" && !ultimoAdiantamento() && !(Number(config.adiantamentoPercentual)>0) ? "Sem adiantamento anterior: informe o valor (ex.: percentual do salário)." : ""}/>
              {!ehExtra && form.tipo!=="adiantamento" && (
                <MoneyInp label="Hora Extra (R$)" value={form.horaExtra||""} onChange={v=>setForm(p=>({...p,horaExtra:v}))}/>
              )}
              <MoneyInp label="Outros acréscimos (R$)" value={form.acrescimos} onChange={v=>setForm(p=>({...p,acrescimos:v}))}/>
            </div>

            <div className={`p-3 rounded-xl space-y-3 ${dark?"bg-red-900/20 border border-red-500/20":"bg-red-50"}`}>
              <p className="text-xs font-semibold text-red-400 uppercase tracking-wide">- Descontos</p>
              {ehExtra && ![form.vt,form.va,form.vr,form.planoSaude,form.planoOdonto].some(v=>parseValor(v)>0) ? (
                <div className="grid grid-cols-2 gap-3">
                  <MoneyInp label="INSS (R$)" value={form.inss} onChange={v=>setForm(p=>({...p,inss:v}))}/>
                  <MoneyInp label="IRRF (R$)" value={form.irrf} onChange={v=>setForm(p=>({...p,irrf:v}))}/>
                </div>
              ) : form.tipo==="pagamento" || [form.inss,form.irrf,form.vt,form.va,form.vr,form.planoSaude,form.planoOdonto].some(v=>parseValor(v)>0) ? (
                <div className="grid grid-cols-2 gap-3">
                  <MoneyInp label="INSS (R$)" value={form.inss} onChange={v=>setForm(p=>({...p,inss:v}))}/>
                  <MoneyInp label="IRRF (R$)" value={form.irrf} onChange={v=>setForm(p=>({...p,irrf:v}))}/>
                  <MoneyInp label="Vale Transp. (R$)" value={form.vt} onChange={v=>setForm(p=>({...p,vt:v}))}/>
                  <MoneyInp label="Vale Alim. (R$)" value={form.va||""} onChange={v=>setForm(p=>({...p,va:v}))}/>
                  <MoneyInp label="Vale Refei. (R$)" value={form.vr} onChange={v=>setForm(p=>({...p,vr:v}))}/>
                  <MoneyInp label="Plano Saúde (R$)" value={form.planoSaude||""} onChange={v=>setForm(p=>({...p,planoSaude:v}))}/>
                  <MoneyInp label="Plano Odonto (R$)" value={form.planoOdonto||""} onChange={v=>setForm(p=>({...p,planoOdonto:v}))}/>
                </div>
              ) : null}
              <MoneyInp label="Outros descontos (R$)" value={form.outros} onChange={v=>setForm(p=>({...p,outros:v}))}/>
              {form.tipo==="pagamento" && (
                <div>
                  <MoneyInp label="Adiantamento recebido (R$)" value={form.adiantamento}
                    onChange={v=>setForm(p=>({...p,adiantamento:v}))}
                    hint={adiantHint ? `Preenchido com o adiantamento da competência (${fmtBRL(parseValor(adiantHint))}). Ajuste ou apague se necessário.` : ""}/>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">Observação</label>
              <textarea value={form.obs||""} onChange={e=>setForm(p=>({...p,obs:e.target.value}))}
                placeholder="Ex.: PLR 2026, bônus trimestral..." rows={2}
                className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none transition-all"/>
            </div>

            {duplicado && (
              <p className="text-xs text-yellow-300 bg-yellow-500/10 border border-yellow-500/30 rounded-xl px-3 py-2">
                ⚠️ Já existe um lançamento de {infoTipo(form.tipo).label} nesta competência. Confira se não é duplicidade.
              </p>
            )}
            {!formValido && parseValor(form.salario)>0 && liquidoForm<0 && (
              <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">Os descontos passam do valor bruto.</p>
            )}

            <div className={`flex justify-between py-3 px-4 rounded-xl ${dark?"bg-slate-700/50":"bg-slate-100"}`}>
              <span className={`font-semibold text-sm ${dark?"text-white":"text-slate-700"}`}>Líquido calculado</span>
              <span className={`font-mono font-bold ${liquidoForm>=0?"text-emerald-400":"text-red-400"}`}>{fmtBRL(liquidoForm)}</span>
            </div>

            <div className="flex gap-3 pt-2">
              <Btn onClick={salvar} disabled={!formValido} cls="flex-1" v="success">
                <Ic n="check" size={15}/>{editId?"Atualizar":"Salvar"}
              </Btn>
              <Btn v="secondary" onClick={fecharForm} cls="flex-1">Cancelar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


// ============================================================
// TELA: RELATÓRIO / HISTÓRICO
// ============================================================
function TelaRelatorio({ config, registros, setRegistros, periodos, setPeriodos, financeiro, dark, filtroInicial }: {
  config: Config; registros: Record<string,RegistroDia>; setRegistros: React.Dispatch<React.SetStateAction<Record<string,RegistroDia>>>;
  periodos: Periodo[]; setPeriodos: React.Dispatch<React.SetStateAction<Periodo[]>>;
  financeiro: {recebimentos: Recebimento[]}; dark: boolean; filtroInicial: {inicio:string; fim:string} | null;
}) {
  const [showFechar, setShowFechar] = useState(false);
  const [fInicio, setFInicio] = useState("");
  const [fFim, setFFim] = useState("");
  const [expandido, setExpandido] = useState<string|null>(null);
  const [rhPeriodoId, setRhPeriodoId] = useState<string|null>(null);
  const [rhDia, setRhDia] = useState<string|null>(null);
  const [rhVals, setRhVals] = useState<(string|null)[]>([null,null,null,null]);
  const [rhHoraExtraAntes, setRhHoraExtraAntes] = useState("");
  const [rhHoraExtraDepois, setRhHoraExtraDepois] = useState("");
  const [filtroInicio, setFiltroInicio] = useState(filtroInicial?.inicio || "");
  const [filtroFim, setFiltroFim] = useState(filtroInicial?.fim || "");

  useEffect(()=>{
    if(filtroInicial) {
      setFiltroInicio(filtroInicial.inicio);
      setFiltroFim(filtroInicial.fim);
      setExpandido("aberto");
    }
  },[filtroInicial]);

  const periodoAberto = periodos.find(p=>!p.fechado)||null;

  // Dias do período aberto com marcações
  const diasAbertos = periodoAberto ? (() => {
    const dias: string[] = [];
    let d = periodoAberto.inicio;
    while(d <= (periodoAberto.fim||hojeStr())) {
      if(registros[d] && entreDatas(d, filtroInicio, filtroFim)) dias.push(d);
      d = addDiasStr(d,1);
      if(d > hojeStr()) break;
    }
    return dias;
  })() : Object.keys(registros).filter(d=>{
    return !periodos.some(p=>p.fechado&&d>=p.inicio&&d<=p.fim) && entreDatas(d, filtroInicio, filtroFim);
  }).sort();

  const renderResumoPeriodo = (dias: string[], periodo?: Periodo) => {
    const resumo = resumoRegistros(dias, registros, config);
    const temRHOverride = !!(periodo?.horaExtraAntesRH || periodo?.horaExtraDepoisRH || periodo?.horaExtraRH);
    const heAntesMin = periodo?.horaExtraAntesRH ? Math.round(Number(periodo.horaExtraAntesRH)*60) : (periodo?.horaExtraRH ? 0 : resumo.extrasAntes);
    const heDepoisMin = periodo?.horaExtraDepoisRH ? Math.round(Number(periodo.horaExtraDepoisRH)*60) : (periodo?.horaExtraRH ? Math.round(Number(periodo.horaExtraRH)*60) : resumo.extrasDepois);
    const heMin = heAntesMin + heDepoisMin;
    const inicioResumo = dias[0] || periodo?.inicio || "";
    const fimResumo = dias[dias.length-1] || periodo?.fim || "";
    const bruto = financeiro.recebimentos
      .filter(r=>inicioResumo && fimResumo && entreDatas(r.dataRecebimento || `${r.competencia}-01`, inicioResumo, fimResumo))
      .reduce((acc,r)=>acc+calcLiquidoRec(r),0);
    return (
      <div className="grid grid-cols-2 gap-2 p-3">
        {[
          {l:"Saldo período",v:minToHHMM(resumo.considerado),c:resumo.considerado>=0?"text-emerald-400":"text-red-400"},
          {l:"Horas extras",v:minToHHMM(heMin),c:"text-emerald-400"},
          {l:"Valor HE estimado",v:`R$ ${valorHoraExtra(heMin,config).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`,c:"text-blue-300"},
          {l:"Financeiro",v:`R$ ${bruto.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`,c:"text-emerald-400"},
          {l:"Diferença tolerância",v:minToHHMM(resumo.considerado-resumo.bruto),c:"text-yellow-300"},
          {l:"Dias com ponto",v:String(resumo.diasComPonto),c:dark?"text-white":"text-slate-800"},
        ].map((item,i)=>(
          <div key={i} className={`p-3 rounded-xl ${dark?"bg-slate-700/30":"bg-slate-100"}`}>
            <p className="text-xs text-slate-400">{item.l}</p>
            <p className={`font-mono font-bold text-sm ${item.c}`}>{item.v}</p>
          </div>
        ))}
        {temRHOverride && <div className="col-span-2"><Badge color="yellow">Hora Extra RH aplicada</Badge></div>}
      </div>
    );
  };

  function fecharPeriodo() {
    if(!fInicio||!fFim) return;
    // Verifica dias incompletos
    const incompletos: string[] = [];
    let d = fInicio;
    while(d<=fFim) {
      const r=registros[d];
      if(r && r.batidas.some(b=>b) && r.batidas.some(b=>!b) && !r.ausencia) incompletos.push(d);
      d=addDiasStr(d,1);
    }
    if(incompletos.length>0) {
      const ok=window.confirm(`⚠️ ${incompletos.length} dia(s) com marcações incompletas:\n${incompletos.map(formatarData).join(", ")}\n\nDeseja fechar mesmo assim?`);
      if(!ok) return;
    }
    // Resumo
    let totalMin=0, faltas=0, atestados=0;
    d=fInicio;
    while(d<=fFim){
      const r=registros[d];
      if(r){
        const s=calcSaldo(batidasEfetivas(r), config, d);
        if(s!==null) totalMin+=s;
        if(r.ausencia==="falta") faltas++;
        if(r.ausencia==="atestado") atestados++;
      }
      d=addDiasStr(d,1);
    }
    const msg=`📊 Resumo do período ${formatarData(fInicio)} a ${formatarData(fFim)}:\n\nSaldo banco de horas: ${minToHHMM(totalMin)}\nFaltas: ${faltas}\nAtestados: ${atestados}\n\nConfirmar fechamento?`;
    if(!window.confirm(msg)) return;

    const novo: Periodo = {id: Date.now().toString(), inicio:fInicio, fim:fFim, fechado:true};
    setPeriodos(prev=>{
      const sem=prev.filter(p=>!(!p.fechado));
      return [...sem, novo];
    });
    setShowFechar(false);
    setFInicio(""); setFFim("");
  }

  function salvarRH() {
    if(!rhDia) return;
    const r=registros[rhDia]||{batidas:[null,null,null,null],editado:[false,false,false,false],ausencia:"",observacao:""};
    setRegistros(prev=>({...prev,[rhDia]:{...r,rhDivergencias:rhVals}}));
    if(rhPeriodoId) {
      setPeriodos(prev=>prev.map(p=>p.id===rhPeriodoId?{...p,horaExtraAntesRH:rhHoraExtraAntes,horaExtraDepoisRH:rhHoraExtraDepois}:p));
    }
    setRhDia(null); setRhVals([null,null,null,null]);
  }

  function reabrirPeriodo(id: string) {
    if(!window.confirm("Reabrir este período para correções? Os cálculos serão atualizados automaticamente.")) return;
    setPeriodos(prev=>prev.map(p=>p.id===id?{...p,fechado:false}:p));
    setExpandido("aberto");
  }

  async function gerarPDF(dias: string[], titulo: string) {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation:"landscape", unit:"mm", format:"a4" });
    const W = 297, M = 12;
    let y = 16;

    doc.setFillColor(30,64,175);
    doc.rect(0,0,W,24,"F");
    doc.setTextColor(255,255,255);
    doc.setFontSize(15); doc.setFont("helvetica","bold");
    doc.text("MeuPonto · Espelho de Ponto", M, 10);
    doc.setFontSize(8.5); doc.setFont("helvetica","normal");
    doc.text(`${config.nome || "Funcionário"} · ${config.empresa || "Empresa"} · ${config.cargo || ""}`, M, 16);
    doc.text(`Gerado em ${new Date().toLocaleDateString("pt-BR")}   Período: ${titulo}`, M, 21);
    y = 31;

    doc.setTextColor(30,30,30);
    const cols = [M, M+16, M+25, M+38, M+53, M+68, M+81, M+97, M+113, M+127];
    const headers = ["Data","Dia","Entrada","S.Almoço","V.Almoço","Saída","Extra Antes","Extra Depois","Extra Total","Obs"];
    doc.setFillColor(241,245,249);
    doc.rect(M-2, y-4, W-M*2+4, 7, "F");
    doc.setFontSize(7.5); doc.setFont("helvetica","bold"); doc.setTextColor(80,80,80);
    headers.forEach((h,i) => doc.text(h, cols[i], y));
    y += 5.5;

    let totalAntes = 0, totalDepois = 0, totalNeg = 0, diasComPonto = 0, faltas = 0;
    const diasSemana = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
    dias.forEach((dia, idx) => {
      const r = registros[dia];
      if (!r) return;
      const efetivas = batidasEfetivas(r);
      const [b0,b1,b2,b3] = efetivas;
      const ex = calcExtrasDia(efetivas, config, dia);
      if (ex !== null) { diasComPonto++; totalAntes+=ex.extraAntes; totalDepois+=ex.extraDepois; totalNeg+=ex.negativo; }
      if (r.ausencia==="falta") faltas++;
      const dObj = strParaData(dia);
      const dSemana = diasSemana[dObj.getDay()];
      const dataFmt = dia.split("-").slice(1).reverse().join("/") + `/${dia.slice(2,4)}`;

      if (idx % 2 === 0) {
        doc.setFillColor(249,250,251);
        doc.rect(M-2, y-3.5, W-M*2+4, 6, "F");
      }
      doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(30,30,30);
      doc.text(dataFmt, cols[0], y);
      doc.text(dSemana, cols[1], y);
      doc.text(b0||"—", cols[2], y);
      doc.text(b1||"—", cols[3], y);
      doc.text(b2||"—", cols[4], y);
      doc.text(b3||"—", cols[5], y);
      doc.setTextColor(22,163,74);
      doc.text(ex ? minToHHMM(ex.extraAntes).replace("+","") : "—", cols[6], y);
      doc.text(ex ? minToHHMM(ex.extraDepois).replace("+","") : "—", cols[7], y);
      doc.setFont("helvetica","bold");
      doc.text(ex ? minToHHMM(ex.extraTotal).replace("+","") : "—", cols[8], y);
      doc.setFont("helvetica","normal"); doc.setTextColor(30,30,30);
      const adicionais = efetivas.slice(4).filter(Boolean).join(" · ");
      const obs = [adicionais, r.observacao].filter(Boolean).join(" | ");
      if (obs) doc.text(obs, cols[9], y, { maxWidth: W - cols[9] - M });
      y += 6;
      if (y > 190) { doc.addPage(); y = 18; }
    });

    y += 4;
    doc.setFillColor(30,64,175);
    doc.rect(M-2, y-4, W-M*2+4, 7, "F");
    doc.setTextColor(255,255,255); doc.setFont("helvetica","bold"); doc.setFontSize(8);
    doc.text(`Dias com ponto: ${diasComPonto}   Faltas: ${faltas}   Extra antes: ${minToHHMM(totalAntes)}   Extra depois: ${minToHHMM(totalDepois)}   Extra total: ${minToHHMM(totalAntes+totalDepois)}   Negativo (tolerância do dia): ${minToHHMM(totalNeg)}`, M, y);

    doc.save(`espelho-ponto-${titulo.replace(/\s+/g,"-")}.pdf`);
  }

  async function gerarExcel(dias: string[], titulo: string) {
    const XLSX = await import("xlsx");
    const diasSemana = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
    const linhas: (string|number)[][] = [
      ["MeuPonto · Espelho de Ponto"],
      [`${config.nome || "Funcionário"} · ${config.empresa || "Empresa"} · ${config.cargo || ""}`],
      [`Gerado em ${new Date().toLocaleDateString("pt-BR")}   Período: ${titulo}`],
      [],
      ["Data","Dia da Semana","Entrada","Saída Almoço","Retorno Almoço","Saída","Extra Antes da Entrada","Extra Após Saída","Extra Total no Dia","Marcações adicionais","Obs"],
    ];
    let totalAntes = 0, totalDepois = 0, totalNeg = 0, diasComPonto = 0, faltas = 0;
    dias.forEach(dia => {
      const r = registros[dia];
      if (!r) return;
      const efetivas = batidasEfetivas(r);
      const [b0,b1,b2,b3] = efetivas;
      const ex = calcExtrasDia(efetivas, config, dia);
      if (ex !== null) { diasComPonto++; totalAntes+=ex.extraAntes; totalDepois+=ex.extraDepois; totalNeg+=ex.negativo; }
      if (r.ausencia==="falta") faltas++;
      const dObj = strParaData(dia);
      const dataFmt = dia.split("-").slice(1).reverse().join("/") + `/${dia.slice(2,4)}`;
      linhas.push([
        dataFmt, diasSemana[dObj.getDay()], b0||"—", b1||"—", b2||"—", b3||"—",
        ex ? minToHHMM(ex.extraAntes) : "—", ex ? minToHHMM(ex.extraDepois) : "—", ex ? minToHHMM(ex.extraTotal) : "—",
        batidasEfetivas(r).slice(4).filter(Boolean).join(" · "), r.observacao||""
      ]);
    });
    linhas.push([]);
    linhas.push(["Dias com ponto", diasComPonto, "Faltas", faltas, "Extra antes", minToHHMM(totalAntes), "Extra depois", minToHHMM(totalDepois), "Extra total", minToHHMM(totalAntes+totalDepois), "Negativo (tolerância do dia)", minToHHMM(totalNeg)] as unknown as (string|number)[]);

    const ws = XLSX.utils.aoa_to_sheet(linhas);
    ws["!cols"] = [{wch:10},{wch:8},{wch:9},{wch:11},{wch:12},{wch:9},{wch:15},{wch:14},{wch:14},{wch:22},{wch:24}];
    ws["!pageSetup"] = { orientation: "landscape", fitToWidth: 1 } as unknown as never;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Espelho de Ponto");
    XLSX.writeFile(wb, `espelho-ponto-${titulo.replace(/\s+/g,"-")}.xlsx`);
  }


  return (
    <div className="space-y-4 pb-6">
      <div className="flex justify-between items-center">
        <h2 className={`text-xl font-bold ${dark?"text-white":"text-slate-800"}`}>Relatório</h2>
        <div className="flex gap-2">
          <Btn onClick={()=>{ const t=diasAbertos[0]&&diasAbertos[diasAbertos.length-1]?`${diasAbertos[0]}-a-${diasAbertos[diasAbertos.length-1]}`:"atual"; gerarPDF(diasAbertos, t); }} v="ghost" sz="sm"><Ic n="download" size={14}/>PDF</Btn>
          <Btn onClick={()=>{ const t=diasAbertos[0]&&diasAbertos[diasAbertos.length-1]?`${diasAbertos[0]}-a-${diasAbertos[diasAbertos.length-1]}`:"atual"; gerarExcel(diasAbertos, t); }} v="ghost" sz="sm"><Ic n="download" size={14}/>Excel</Btn>
          <Btn onClick={()=>setShowFechar(true)} v="warning" sz="sm"><Ic n="lock" size={14}/>Fechar Período</Btn>
        </div>
      </div>

      <Card cls={`p-3 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <div className="grid grid-cols-2 gap-3">
          <Inp label="Data inicial" type="date" value={filtroInicio} onChange={setFiltroInicio}/>
          <Inp label="Data final" type="date" value={filtroFim} onChange={setFiltroFim}/>
        </div>
        {(filtroInicio || filtroFim) && (
          <button onClick={()=>{setFiltroInicio("");setFiltroFim("");}} className="mt-2 text-xs text-blue-400 hover:text-blue-300 font-semibold">
            Limpar filtro
          </button>
        )}
      </Card>

      {/* Período Aberto */}
      <Card cls={`border-slate-700/50 overflow-hidden ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <button onClick={()=>setExpandido(expandido==="aberto"?null:"aberto")}
          className={`w-full flex items-center justify-between p-4 ${dark?"border-b border-slate-700/50":"border-b border-slate-200"}`}>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"/>
            <span className={`font-semibold ${dark?"text-white":"text-slate-800"}`}>Período Aberto</span>
            <Badge color="green">{diasAbertos.length} dias</Badge>
          </div>
          <Ic n={expandido==="aberto"?"chevUp":"chevDown"} size={16} cls="text-slate-400"/>
        </button>
        {expandido==="aberto" && (
          <div className="divide-y divide-slate-700/30">
            {diasAbertos.length>0 && renderResumoPeriodo(diasAbertos)}
            {diasAbertos.length===0 ? (
              <p className="text-slate-400 text-sm text-center py-6">Nenhuma marcação no período aberto.</p>
            ) : diasAbertos.map(dia=>{
              const r=registros[dia];
              const s=calcSaldo(batidasEfetivas(r), config, dia);
              return (
                <div key={dia} className="p-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>{formatarData(dia)} · {DIAS_SEMANA[strParaData(dia).getDay()]}</p>
                      <div className="flex gap-2 mt-1 flex-wrap">
                        {r.batidas.map((b,i)=>(
                          <span key={i} className={`text-xs font-mono ${b?(dark?"text-blue-300":"text-blue-600"):"text-slate-500"}`}>
                            {nomeBatida(i, r.batidas.length > 4).slice(0,3)}: {b||"--:--"}
                          </span>
                        ))}
                      </div>
                    </div>
                    {s!==null && <span className={`font-mono text-sm font-bold ${s>=0?"text-emerald-400":"text-red-400"}`}>{minToHHMM(s)}</span>}
                  </div>
                  {r.observacao && <p className="text-xs text-slate-400 mt-1 italic">"{r.observacao}"</p>}
                  {r.ausencia && <Badge color={r.ausencia==="falta"?"red":r.ausencia==="atestado"?"yellow":"blue"}>{r.ausencia}</Badge>}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Períodos Fechados */}
      {periodos.filter(p=>p.fechado && (!filtroInicio || p.fim >= filtroInicio) && (!filtroFim || p.inicio <= filtroFim)).slice().reverse().map(periodo=>{
        const diasPeriodo: string[] = [];
        let d=periodo.inicio;
        while(d<=periodo.fim){
          if(registros[d] && entreDatas(d, filtroInicio, filtroFim)) diasPeriodo.push(d);
          d=addDiasStr(d,1);
        }
        const saldoTotal=diasPeriodo.reduce((acc,dia)=>acc+(calcSaldo(registros[dia].batidas, config, dia)||0),0);
        const isExp=expandido===periodo.id;

        return (
          <Card key={periodo.id} cls={`border-slate-700/50 overflow-hidden ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <button onClick={()=>setExpandido(isExp?null:periodo.id)}
              className={`w-full flex items-center justify-between p-4 ${dark?"border-b border-slate-700/50":"border-b border-slate-200"} ${!isExp?"border-b-0":""}`}>
              <div className="flex items-center gap-2">
                <Ic n="lock" size={14} cls="text-slate-500"/>
                <div className="text-left">
                  <p className={`text-sm font-semibold ${dark?"text-white":"text-slate-800"}`}>{formatarData(periodo.inicio)} → {formatarData(periodo.fim)}</p>
                  <p className="text-xs text-slate-400">{diasPeriodo.length} dias · Saldo: <span className={saldoTotal>=0?"text-emerald-400":"text-red-400"}>{minToHHMM(saldoTotal)}</span></p>
                </div>
              </div>
              <Ic n={isExp?"chevUp":"chevDown"} size={16} cls="text-slate-400"/>
            </button>

            {isExp && (
              <div className="p-4 space-y-3">
                {renderResumoPeriodo(diasPeriodo, periodo)}
                <div className="flex gap-2">
                  <Inp label="Extra Entrada RH (h)" type="number" value={periodo.horaExtraAntesRH||""} onChange={v=>setPeriodos(prev=>prev.map(p=>p.id===periodo.id?{...p,horaExtraAntesRH:v}:p))} hint="Horas extras antes, oficiais do RH"/>
                  <Inp label="Extra Saída RH (h)" type="number" value={periodo.horaExtraDepoisRH||""} onChange={v=>setPeriodos(prev=>prev.map(p=>p.id===periodo.id?{...p,horaExtraDepoisRH:v}:p))} hint="Horas extras depois, oficiais do RH"/>
                </div>
                <div className="flex gap-2">
                  <Btn onClick={()=>reabrirPeriodo(periodo.id)} v="secondary" sz="sm" cls="self-end mb-1">Reabrir</Btn>
                  <Btn onClick={()=>gerarPDF(diasPeriodo, `${periodo.inicio}-a-${periodo.fim}`)} v="ghost" sz="sm" cls="self-end mb-1"><Ic n="download" size={13}/>PDF</Btn>
                  <Btn onClick={()=>gerarExcel(diasPeriodo, `${periodo.inicio}-a-${periodo.fim}`)} v="ghost" sz="sm" cls="self-end mb-1"><Ic n="download" size={13}/>Excel</Btn>
                </div>
                {diasPeriodo.map(dia=>{
                  const r=registros[dia];
                  const s=calcSaldo(batidasEfetivas(r), config, dia);
                  const temRH=r.rhDivergencias?.some(v=>v);
                  return (
                    <div key={dia} className={`p-3 rounded-xl ${dark?"bg-slate-700/30":"bg-slate-100"}`}>
                      <div className="flex justify-between items-start mb-2">
                        <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>{formatarData(dia)}</p>
                        <div className="flex items-center gap-2">
                          {s!==null && <span className={`font-mono text-xs font-bold ${s>=0?"text-emerald-400":"text-red-400"}`}>{minToHHMM(s)}</span>}
                          <button onClick={()=>{setRhDia(dia);setRhPeriodoId(periodo.id);setRhHoraExtraAntes(periodo.horaExtraAntesRH||"");setRhHoraExtraDepois(periodo.horaExtraDepoisRH||"");setRhVals(r.rhDivergencias||[null,null,null,null]);}}
                            className={`text-xs px-2 py-1 rounded-lg border transition-all ${temRH?"border-yellow-500/30 text-yellow-400":"border-slate-600 text-slate-400 hover:text-white"}`}>
                            {temRH?"⚠️ RH":"+ RH"}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                        {r.batidas.map((_,i)=>{
                          const nome = nomeBatida(i, r.batidas.length > 4);
                          const meu=r.batidas[i];
                          const rh=r.rhDivergencias?.[i];
                          const diverge=rh&&rh!==meu;
                          return (
                            <div key={i} className={`text-center p-1.5 rounded-lg ${diverge?"bg-yellow-500/10 border border-yellow-500/20":dark?"bg-slate-700/50":"bg-white"}`}>
                              <p className="text-xs text-slate-500 mb-0.5">{nome.slice(0,3)}</p>
                              <p className={`font-mono text-xs font-bold ${meu?(dark?"text-blue-300":"text-blue-600"):"text-slate-600"}`}>{meu||"--:--"}</p>
                              {diverge && <p className="text-xs text-yellow-400 font-mono">{rh}</p>}
                            </div>
                          );
                        })}
                      </div>
                      {r.observacao && <p className="text-xs text-slate-400 mt-2 italic">"{r.observacao}"</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}

      {/* Modal fechar período */}
      {showFechar && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <h3 className={`font-bold text-lg ${dark?"text-white":"text-slate-800"}`}>Fechar Período</h3>
            <Inp label="Data de Início" type="date" value={fInicio} onChange={setFInicio}/>
            <Inp label="Data de Fim" type="date" value={fFim} onChange={setFFim}/>
            <div className="flex gap-3 pt-2">
              <Btn onClick={fecharPeriodo} cls="flex-1" v="warning">Fechar</Btn>
              <Btn v="secondary" onClick={()=>setShowFechar(false)} cls="flex-1">Cancelar</Btn>
            </div>
          </div>
        </div>
      )}

      {/* Modal RH */}
      {rhDia && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <div className="flex justify-between items-center">
              <h3 className={`font-bold ${dark?"text-white":"text-slate-800"}`}>Conferência RH · {formatarData(rhDia)}</h3>
              <button onClick={()=>setRhDia(null)} className="text-slate-400 hover:text-white"><Ic n="x" size={18}/></button>
            </div>
            <p className="text-xs text-slate-400">Insira apenas as marcações que divergem da folha do RH. Deixe em branco o que estiver correto.</p>
            <p className="text-xs text-slate-400">Insira apenas as marcações que divergem da folha do RH. Deixe em branco o que estiver correto. As horas extras do dia são recalculadas automaticamente com base nesses horários.</p>
            <div className="flex gap-2">
              <Inp label="Extra Entrada RH (h)" type="number" value={rhHoraExtraAntes} onChange={setRhHoraExtraAntes} hint="Oficial do período (opcional)"/>
              <Inp label="Extra Saída RH (h)" type="number" value={rhHoraExtraDepois} onChange={setRhHoraExtraDepois} hint="Oficial do período (opcional)"/>
            </div>
            <div className="space-y-3">
              {(() => {
                const base = registros[rhDia]?.batidas || [null,null,null,null];
                const efetivas = base.map((b,i)=>rhVals[i] ?? b);
                const ex = calcExtrasDia(efetivas, config, rhDia);
                return ex ? (
                  <div className={`p-2 rounded-lg text-xs font-mono ${dark?"bg-slate-700/40 text-emerald-300":"bg-slate-100 text-emerald-700"}`}>
                    Extra antes: {minToHHMM(ex.extraAntes)} · Extra depois: {minToHHMM(ex.extraDepois)} · Total: {minToHHMM(ex.extraTotal)}
                  </div>
                ) : null;
              })()}
              {(registros[rhDia]?.batidas || [null,null,null,null]).map((_,i)=>{
                const nome = nomeBatida(i, (registros[rhDia]?.batidas.length||0) > 4);
                const meu=registros[rhDia]?.batidas[i];
                return (
                  <div key={i} className="flex items-center gap-3">
                    <div className="flex-1">
                      <p className="text-xs text-slate-400 mb-1">{nome}</p>
                      <p className={`font-mono text-sm ${dark?"text-blue-300":"text-blue-600"}`}>Meu: {meu||"--:--"}</p>
                    </div>
                    <div className="flex-1">
                      <p className="text-xs text-yellow-400 mb-1">RH (se divergir)</p>
                      <input type="time" value={rhVals[i]||""} onChange={e=>{const v=[...rhVals];v[i]=e.target.value||null;setRhVals(v);}}
                        className="w-full bg-slate-700 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-yellow-500"/>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-3 pt-2">
              <Btn onClick={salvarRH} cls="flex-1" v="warning">Salvar</Btn>
              <Btn v="secondary" onClick={()=>setRhDia(null)} cls="flex-1">Cancelar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// TELA: FÉRIAS
// ============================================================

// ============================================================
// TELA 13º SALÁRIO
// ============================================================
function TelaDecimoTerceiro({ config, financeiro, setFinanceiro, dark }: { config: Config; financeiro: {recebimentos:Recebimento[]}; setFinanceiro: React.Dispatch<React.SetStateAction<{recebimentos:Recebimento[]}>>; dark: boolean }) {
  const LS_KEY = "meu_ponto_decimo";
  const [pagamentos, setPagamentos] = useState<DecimoTerceiroPagamento[]>(() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY)||"[]"); } catch { return []; }
  });
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Omit<DecimoTerceiroPagamento,"id">>({data:"",parcela:"1a",valor:"",obs:""});

  useEffect(()=>{ localStorage.setItem(LS_KEY, JSON.stringify(pagamentos)); },[pagamentos]);

  const anoAtual = new Date().getFullYear();
  const mesAtual = new Date().getMonth(); // 0-based

  // Meses trabalhados no ano (1 a 12, conta mês completo se ≥ 15 dias)
  const admissao = config.admissao;
  function mesesTrabalhados(ano: number): number {
    if (!admissao) return mesAtual + 1;
    const adm = new Date(admissao + "T00:00:00");
    const admAno = adm.getFullYear();
    const admMes = adm.getMonth();
    if (admAno > ano) return 0;
    const inicio = admAno === ano ? admMes : 0;
    const fim = mesAtual; // até o mês atual
    let total = 0;
    for (let m = inicio; m <= fim; m++) {
      if (admAno === ano && m === admMes) {
        // conta se ingressou até dia 15
        if (adm.getDate() <= 15) total++;
      } else {
        total++;
      }
    }
    return Math.min(total, 12);
  }

  const meses = mesesTrabalhados(anoAtual);
  const bruto = salarioBrutoNaData(config, hojeStr());
  const decimoBruto = bruto * meses / 12;
  const decimoInss = calcINSS(decimoBruto);
  const decimoIrrf = calcIRRF(decimoBruto, decimoInss);
  const decimoLiquido = decimoBruto - decimoInss - decimoIrrf;
  const provisaoMensal = bruto / 12;

  // Pagamentos do ano atual: registro local antigo + receitas tipadas/migradas do Financeiro.
  type PgtoUnificado = DecimoTerceiroPagamento & {fonte: "local"|"financeiro"};
  const doFinanceiro: PgtoUnificado[] = (financeiro.recebimentos||[])
    .filter(r=>tipoEfetivoRec(r)==="decimo_terceiro")
    .map(r=>{
      const obs = textoObsRec(r).toLowerCase();
      const parcela: "1a"|"2a" = r.parcelaDecimo || (/2\s*\/\s*2|segunda|2a|2ª/.test(obs) ? "2a" : /1\s*\/\s*2|primeira|1a|1ª/.test(obs) ? "1a" : (Number((r.dataRecebimento||"").slice(5,7))>=12 ? "2a" : "1a"));
      const valorExtra = classificarRec(r).extra;
      return {id:r.id, data:r.dataRecebimento||`${r.competencia}-01`, parcela, valor:String(valorExtra||calcLiquidoRec(r)), obs:textoObsRec(r), fonte:"financeiro" as const};
    });
  const locais: PgtoUnificado[] = pagamentos.map(p=>({...p, fonte:"local" as const}));
  const todosPagamentos: PgtoUnificado[] = [...locais];
  doFinanceiro.forEach(f=>{
    const duplicado = locais.some(l=>l.parcela===f.parcela && l.data===f.data && Math.abs(parseValor(l.valor)-parseValor(f.valor))<0.01);
    if (!duplicado) todosPagamentos.push(f);
  });
  const pgsAno = todosPagamentos.filter(p => p.data.startsWith(String(anoAtual)));
  const pago1a = pgsAno.find(p=>p.parcela==="1a");
  const pago2a = pgsAno.find(p=>p.parcela==="2a");
  const totalPago = pgsAno.reduce((acc,p)=>acc+parseValor(p.valor),0);

  function salvarPgto() {
    if (!form.data || parseValor(form.valor)<=0) return;
    const id = Date.now();
    setPagamentos(prev=>[...prev,{...form,id}]);
    // Espelha no Financeiro como receita tipada, sem entrar na média recorrente.
    setFinanceiro(prev=>{
      const jaExiste = (prev.recebimentos||[]).some(r=>tipoEfetivoRec(r)==="decimo_terceiro" && r.dataRecebimento===form.data && Math.abs(classificarRec(r).extra-parseValor(form.valor))<0.01);
      if (jaExiste) return prev;
      const novo: Recebimento = {...FORM_VAZIO, id:id+1, tipo:"decimo_terceiro", parcelaDecimo:form.parcela,
        dataRecebimento:form.data, competencia:form.data.slice(0,7), salario:parseValor(form.valor).toFixed(2),
        obs:form.obs || `Décimo terceiro ${form.parcela==="1a"?"1/2":"2/2"}`};
      return {...prev, recebimentos:[...(prev.recebimentos||[]), novo]};
    });
    setForm({data:"",parcela:"1a",valor:"",obs:""}); setShowForm(false);
  }

  function remover(id: number) { setPagamentos(prev=>prev.filter(p=>p.id!==id)); }

  const progresso = Math.min(100, (meses/12)*100);

  return (
    <div className="space-y-4 pb-6">
      <Card cls={`p-5 border-yellow-500/20 ${dark?"bg-gradient-to-br from-yellow-900/30 to-slate-900/60":"bg-gradient-to-br from-yellow-50 to-white"}`}>
        <div className="flex items-center gap-3 mb-4">
          <span className="text-2xl">🎁</span>
          <div>
            <h2 className={`text-lg font-bold ${dark?"text-white":"text-slate-800"}`}>13º Salário {anoAtual}</h2>
            <p className="text-xs text-slate-400">Provisão e acompanhamento</p>
          </div>
        </div>
        {/* Barra de progresso */}
        <div className="mb-3">
          <div className="flex justify-between text-xs text-slate-400 mb-1">
            <span>{meses} {meses===1?"mês":"meses"} trabalhados</span>
            <span>{Math.round(progresso)}%</span>
          </div>
          <div className={`w-full h-2.5 rounded-full ${dark?"bg-slate-700":"bg-slate-200"}`}>
            <div className="h-2.5 rounded-full bg-gradient-to-r from-yellow-500 to-orange-400 transition-all duration-500"
              style={{width:`${progresso}%`}}/>
          </div>
          <div className="flex justify-between text-xs text-slate-500 mt-1">
            <span>Jan</span><span>Dez</span>
          </div>
        </div>
        {/* Valores */}
        <div className="grid grid-cols-2 gap-2 mt-4">
          {[
            {l:"Bruto proporcional", v:`R$ ${decimoBruto.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`, c:"text-yellow-400"},
            {l:"Líquido estimado", v:`R$ ${decimoLiquido.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`, c:"text-emerald-400"},
            {l:"Provisão/mês", v:bruto?`R$ ${provisaoMensal.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"—", c:"text-blue-400"},
            {l:"Total pago em "+anoAtual, v:totalPago>0?`R$ ${totalPago.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"Nenhum", c:totalPago>0?"text-emerald-400":"text-slate-500"},
          ].map((item,i)=>(
            <div key={i} className={`rounded-xl p-3 ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
              <p className="text-xs text-slate-400 mb-1">{item.l}</p>
              <p className={`font-bold font-mono text-sm ${item.c}`}>{item.v}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Parcelas */}
      <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <div className="flex justify-between items-center mb-3">
          <h3 className={`font-semibold ${dark?"text-white":"text-slate-800"}`}>Parcelas {anoAtual}</h3>
          <button onClick={()=>setShowForm(true)}
            className="text-xs px-3 py-1.5 rounded-xl bg-yellow-600 text-white font-medium hover:bg-yellow-500 transition-all">
            + Registrar
          </button>
        </div>
        <div className="space-y-2">
          {[
            {parcela:"1a" as const, label:"1ª Parcela", prazo:"30/11", pago:pago1a},
            {parcela:"2a" as const, label:"2ª Parcela", prazo:"20/12", pago:pago2a},
          ].map(item=>(
            <div key={item.parcela} className={`flex justify-between items-center p-3 rounded-xl ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
              <div>
                <p className={`text-sm font-medium ${dark?"text-white":"text-slate-800"}`}>{item.label}</p>
                <p className="text-xs text-slate-500">Prazo: {item.prazo}/{anoAtual}</p>
              </div>
              {item.pago ? (
                <div className="text-right">
                  <p className="text-sm font-bold text-emerald-400 font-mono">R$ {Number(item.pago.valor).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</p>
                  <p className="text-xs text-slate-500">{item.pago.data.split("-").reverse().join("/")}</p>
                </div>
              ) : (
                <span className={`text-xs px-2 py-1 rounded-full ${dark?"bg-slate-600 text-slate-300":"bg-slate-200 text-slate-500"}`}>Pendente</span>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Histórico de pagamentos */}
      {todosPagamentos.length > 0 && (
        <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <h3 className={`font-semibold mb-3 ${dark?"text-white":"text-slate-800"}`}>Histórico</h3>
          <div className="space-y-2">
            {todosPagamentos.slice().sort((a,b)=>b.data.localeCompare(a.data)).map(p=>(
              <div key={p.id} className={`flex justify-between items-start p-3 rounded-xl ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                <div>
                  <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>
                    {p.parcela==="1a"?"1ª Parcela":"2ª Parcela"} · {p.data.slice(0,4)}
                  </p>
                  {p.obs && <p className="text-xs text-slate-500 mt-0.5">{p.obs}</p>}
                  <p className="text-xs text-slate-500">{p.data.split("-").reverse().join("/")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-400 text-sm">R$ {Number(p.valor).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
                  {p.fonte==="local" ? (
                    <button onClick={()=>remover(p.id)} className="text-slate-500 hover:text-red-400 transition-colors">
                      <Ic n="x" size={14}/>
                    </button>
                  ) : <Badge color="yellow">Financeiro</Badge>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Formulário de registro */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm" onClick={e=>{if(e.target===e.currentTarget)setShowForm(false)}}>
          <div className={`w-full max-w-md rounded-t-3xl p-6 space-y-4 ${dark?"bg-slate-900":"bg-white"}`}>
            <div className="flex justify-between items-center">
              <h3 className={`font-bold text-lg ${dark?"text-white":"text-slate-800"}`}>Registrar 13º Recebido</h3>
              <button onClick={()=>setShowForm(false)} className="text-slate-400 hover:text-white"><Ic n="x" size={20}/></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Inp label="Data" type="date" value={form.data} onChange={v=>setForm(p=>({...p,data:v}))}/>
              <MoneyInp label="Valor (R$)" value={form.valor} onChange={v=>setForm(p=>({...p,valor:v}))}/>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wide block mb-1">Parcela</label>
              <div className="flex gap-2">
                {(["1a","2a"] as const).map(p=>(
                  <button key={p} onClick={()=>setForm(prev=>({...prev,parcela:p}))}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-all ${form.parcela===p?"bg-yellow-600 border-yellow-500 text-white":dark?"border-slate-700 text-slate-400 hover:border-slate-600":"border-slate-200 text-slate-500"}`}>
                    {p==="1a"?"1ª Parcela":"2ª Parcela"}
                  </button>
                ))}
              </div>
            </div>
            <Inp label="Observação (opcional)" value={form.obs} onChange={v=>setForm(p=>({...p,obs:v}))}/>
            <button onClick={salvarPgto} disabled={!form.data||parseValor(form.valor)<=0}
              className="w-full py-3 rounded-2xl bg-yellow-600 text-white font-bold disabled:opacity-40 hover:bg-yellow-500 transition-all">
              Salvar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TelaFerias({ config, ferias, setFerias, financeiro, dark }: {
  config: Config; ferias: {historico:FeriasRegistro[]};
  setFerias: React.Dispatch<React.SetStateAction<{historico:FeriasRegistro[]}>>;
  financeiro: {recebimentos:Recebimento[]}; dark: boolean;
}) {
  const [form, setForm] = useState({inicio:"",fim:"",obs:"",valorRecebido:"",naoDescontarSaldo:false});
  const [show, setShow] = useState(false);
  const [editandoId, setEditandoId] = useState<number|null>(null);
  const admissao=config.admissao?new Date(config.admissao):null;
  const hoje=new Date();
  let diasAdq=0, prog=0, iniP: Date|null=null, fimP: Date|null=null;
  if(admissao){
    const meses=(hoje.getTime()-admissao.getTime())/(1000*60*60*24*30.44);
    const periodos=Math.floor(meses/12);
    diasAdq=periodos*30;
    prog=Math.min(100,(meses%12/12)*100);
    iniP=new Date(admissao); iniP.setFullYear(admissao.getFullYear()+periodos);
    fimP=new Date(iniP); fimP.setFullYear(iniP.getFullYear()+1);
  }
  const diasTirados=(ferias.historico||[]).filter(f=>!f.naoDescontarSaldo).reduce((a,f)=>a+Math.round((new Date(f.fim).getTime()-new Date(f.inicio).getTime())/(1000*60*60*24))+1,0);
  const diasDisp=Math.max(0,diasAdq-diasTirados);
  const bruto=salarioBrutoNaData(config, hojeStr());
  const inss=calcINSS(bruto), irrf=calcIRRF(bruto,inss), liq=salarioLiquido(config);
  const valorFerias=liq+(liq/3);
  const recebidoHistorico=(ferias.historico||[]).filter(f=>!f.naoDescontarSaldo).reduce((acc,f)=>acc+parseValor(f.valorRecebido),0);
  const recebidoFinanceiro=(financeiro.recebimentos||[])
    .filter(r=>tipoEfetivoRec(r)==="ferias")
    .filter(r=>!(ferias.historico||[]).some(f=>f.valorRecebido && Math.abs(parseValor(f.valorRecebido)-classificarRec(r).extra)<0.01 && (r.competencia===(f.inicio||"").slice(0,7) || r.dataRecebimento>=(f.inicio||"") && r.dataRecebimento<=(f.fim||"9999-12-31"))))
    .reduce((acc,r)=>acc+classificarRec(r).extra,0);
  const valorRecebido=recebidoHistorico+recebidoFinanceiro;
  const valorRestante=Math.max(0,valorFerias-valorRecebido);

  function abrirNovo() {
    setForm({inicio:"",fim:"",obs:"",valorRecebido:"",naoDescontarSaldo:false});
    setEditandoId(null);
    setShow(true);
  }

  function abrirEdicao(f: FeriasRegistro) {
    setForm({inicio:f.inicio,fim:f.fim,obs:f.obs||"",valorRecebido:f.valorRecebido||"",naoDescontarSaldo:!!f.naoDescontarSaldo});
    setEditandoId(f.id);
    setShow(true);
  }

  function salvarFerias() {
    if (!form.inicio || !form.fim) return;
    setFerias(p=>{
      const registro = {...form,id:editandoId ?? Date.now()};
      return {
        ...p,
        historico: editandoId
          ? p.historico.map(f=>f.id===editandoId?registro:f)
          : [...p.historico,registro],
      };
    });
    setShow(false);
    setEditandoId(null);
    setForm({inicio:"",fim:"",obs:"",valorRecebido:"",naoDescontarSaldo:false});
  }

  return (
    <div className="space-y-4 pb-6">
      <h2 className={`text-xl font-bold ${dark?"text-white":"text-slate-800"}`}>Férias</h2>
      <Card cls={`p-5 border-slate-700/50 ${dark?"bg-gradient-to-br from-sky-900/30 to-slate-800/50":"bg-sky-50 border-sky-200"}`}>
        {admissao?(
          <>
            <div className="grid grid-cols-3 gap-3 mb-4">
              {[{l:"Adquiridos",v:diasAdq},{l:"Tirados",v:diasTirados},{l:"Disponíveis",v:diasDisp,em:true}].map((item,i)=>(
                <div key={i} className={`text-center p-3 rounded-xl ${dark?"bg-slate-700/50":"bg-white"}`}>
                  <p className={`text-2xl font-bold ${item.em?"text-emerald-400":dark?"text-white":"text-slate-800"}`}>{item.v}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{item.l}</p>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-slate-400 mb-1">
              <span>Período aquisitivo</span><span>{Math.round(prog)}%</span>
            </div>
            <div className="h-2.5 bg-slate-700 rounded-full overflow-hidden">
              <div className="h-full bg-gradient-to-r from-sky-500 to-blue-600 rounded-full transition-all duration-1000" style={{width:`${prog}%`}}/>
            </div>
            {iniP&&fimP&&<p className="text-xs text-slate-400 mt-1">{formatarData(iniP.toISOString().slice(0,10))} → {formatarData(fimP.toISOString().slice(0,10))}</p>}
          </>
        ):<p className="text-slate-400 text-sm">Configure a data de admissão nas configurações.</p>}
      </Card>
      <Card cls={`p-5 border-emerald-500/20 ${dark?"bg-emerald-900/20":"bg-emerald-50 border-emerald-200"}`}>
        <h3 className="font-semibold text-emerald-300 mb-3">Valor Estimado de Férias</h3>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-slate-400">Salário líquido</span><span className="font-mono text-white">R$ {liq.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">+ 1/3 constitucional</span><span className="font-mono text-emerald-400">R$ {(liq/3).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span></div>
          <div className="flex justify-between"><span className="text-slate-400">Recebido registrado</span><span className="font-mono text-blue-300">R$ {valorRecebido.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span></div>
          <div className="flex justify-between pt-2 border-t border-emerald-500/20">
            <span className="font-semibold text-emerald-300">Total estimado</span>
            <span className="font-mono font-bold text-emerald-400 text-lg">R$ {valorFerias.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-semibold text-slate-300">Restante</span>
            <span className="font-mono font-bold text-yellow-300">R$ {valorRestante.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
          </div>
        </div>
      </Card>
      <Btn onClick={abrirNovo} cls="w-full" sz="lg"><Ic n="plus" size={16}/>Registrar Férias</Btn>
      {(ferias.historico||[]).map(f=>{
        const dias=Math.round((new Date(f.fim).getTime()-new Date(f.inicio).getTime())/(1000*60*60*24))+1;
        return (
          <Card key={f.id} cls={`p-4 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
            <div className="flex justify-between items-start gap-3">
              <div><p className={`font-medium ${dark?"text-white":"text-slate-700"}`}>{formatarData(f.inicio)} → {formatarData(f.fim)}</p>
              {f.valorRecebido&&<p className="text-xs text-emerald-400 mt-0.5">Recebido: R$ {Number(f.valorRecebido).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</p>}
              {f.obs&&<p className="text-xs text-slate-400 mt-0.5">{f.obs}</p>}
              {f.naoDescontarSaldo&&<p className="mt-1"><Badge color="gray">não desconta do saldo</Badge></p>}</div>
              <div className="flex items-center gap-2">
                <Badge color="blue">{dias} dias</Badge>
                <button onClick={()=>abrirEdicao(f)} className="text-slate-500 hover:text-blue-400 transition-colors p-1">
                  <Ic n="edit" size={14}/>
                </button>
              </div>
            </div>
          </Card>
        );
      })}
      {show&&(
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
            <h3 className={`font-bold ${dark?"text-white":"text-slate-800"}`}>{editandoId?"Editar Férias":"Registrar Férias"}</h3>
            <Inp label="Início" type="date" value={form.inicio} onChange={v=>setForm(p=>({...p,inicio:v}))}/>
            <Inp label="Fim" type="date" value={form.fim} onChange={v=>setForm(p=>({...p,fim:v}))}/>
            <MoneyInp label="Valor recebido (R$)" value={form.valorRecebido} onChange={v=>setForm(p=>({...p,valorRecebido:v}))}/>
            <Inp label="Observação" value={form.obs} onChange={v=>setForm(p=>({...p,obs:v}))}/>
            <label className={`flex items-start gap-2.5 cursor-pointer rounded-xl border p-3 ${dark?"border-slate-700 bg-slate-700/30":"border-slate-200 bg-slate-50"}`}>
              <input type="checkbox" checked={form.naoDescontarSaldo} onChange={e=>setForm(p=>({...p,naoDescontarSaldo:e.target.checked}))} className="mt-0.5 h-4 w-4 accent-sky-500"/>
              <span>
                <span className={`block text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>Não descontar do saldo (coletivas/zeradas)</span>
                <span className="block text-xs text-slate-400 mt-0.5">Os dias e o valor recebido ficam no histórico, sem abater dos dias disponíveis nem da estimativa.</span>
              </span>
            </label>
            <div className="flex gap-3">
              <Btn onClick={salvarFerias} cls="flex-1" v="success">Salvar</Btn>
              <Btn v="secondary" onClick={()=>{setShow(false);setEditandoId(null);}} cls="flex-1">Cancelar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// TELA: CONFIGURAÇÕES
// ============================================================
function TelaConfig({ config, setConfig, dark, setDark }: {
  config: Config; setConfig: React.Dispatch<React.SetStateAction<Config>>; dark: boolean; setDark: (v:boolean)=>void;
}) {
  const [aba, setAba] = useState("perfil");
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState<Config>(config);
  const [novaNotif, setNovaNotif] = useState({label:"",horario:"",antecedencia:5,mensagem:""});
  const [showNovaNotif, setShowNovaNotif] = useState(false);
  const [pushStatus, setPushStatus] = useState("Verificando...");
  const [pushSubscription, setPushSubscription] = useState<PushSubscription|null>(null);
  const [showHistSalario, setShowHistSalario] = useState(false);
  const [formHist, setFormHist] = useState<Omit<SalarioHistorico,"id">>({dataInicio:"",valor:"",obs:""});

  function iniciarEdicao() {
    setRascunho({ ...config, escala: { ...config.escala, vigencia: addDiasStr(hojeStr(), 1) } });
    setEditando(true);
  }
  function salvar() {
    const camposRegra = (c: Config) => ({ dias:c.escala.dias, entrada:c.escala.entrada, saidaAlmoco:c.escala.saidaAlmoco,
      voltaAlmoco:c.escala.voltaAlmoco, saida:c.escala.saida, flexivel:c.escala.flexivel,
      entradaMin:c.escala.entradaMin, entradaMax:c.escala.entradaMax, saidaMin:c.escala.saidaMin,
      saidaMax:c.escala.saidaMax, jornadaMin:c.escala.jornadaMin, almocoDuracao:c.almocoDuracao });
    const mudou = JSON.stringify(camposRegra(config)) !== JSON.stringify(camposRegra(rascunho));
    if (!mudou) {
      setConfig({ ...rascunho, escala: { ...rascunho.escala, vigencia: config.escala.vigencia, historico: config.escala.historico } });
    } else {
      const inicioAnterior = config.escala.vigencia || "0001-01-01";
      const { historico: _historicoEscala, ...regraAnterior } = config.escala;
      const versaoAnterior: EscalaVersao = { ...regraAnterior, vigencia: inicioAnterior, almocoDuracao: config.almocoDuracao };
      const historicoAtual = [...(config.escala.historico || [])];
      // Migra a configuração flexível criada antes do histórico de vigências:
      // os campos fixos ainda guardam a escala anterior.
      if (!historicoAtual.length && config.escala.flexivel) {
        historicoAtual.push({ ...versaoAnterior, vigencia:"0001-01-01", flexivel:false,
          entradaMin:undefined, entradaMax:undefined, saidaMin:undefined, saidaMax:undefined, jornadaMin:undefined });
      }
      const historico = [...historicoAtual.filter(v=>v.vigencia!==inicioAnterior), versaoAnterior];
      const vigencia = (rascunho.escala.vigencia || "") > hojeStr() ? rascunho.escala.vigencia! : addDiasStr(hojeStr(),1);
      setConfig({ ...rascunho, escala: { ...rascunho.escala, vigencia, historico } });
    }
    setEditando(false);
  }
  function cancelar() { setRascunho(config); setEditando(false); }
  const upd = (k: keyof Config, v: unknown) => setRascunho(p=>({...p,[k]:v}));
  const notificacoesConfig = config.notificacoes?.length ? config.notificacoes : DEFAULT_CONFIG.notificacoes;
  const atualizarNotif = (id: number, patch: Partial<Notificacao>) => {
    setConfig(p => ({
      ...p,
      notificacoes: (p.notificacoes?.length ? p.notificacoes : DEFAULT_CONFIG.notificacoes).map(n =>
        n.id === id ? { ...n, ...patch } : n
      ),
    }));
  };

  useEffect(()=>{
    if (!("serviceWorker" in navigator) || !("Notification" in window)) {
      setPushStatus("Indisponível neste navegador");
      return;
    }
    setPushStatus(Notification.permission === "granted" ? "Permitido" : Notification.permission === "denied" ? "Bloqueado" : "Não ativado");
    navigator.serviceWorker.getRegistration("/push/").then(async reg=>{
      const sub = await reg?.pushManager.getSubscription();
      if (sub) setPushSubscription(sub);
    }).catch(()=>{});
  },[]);

  async function ativarPush() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setPushStatus("Indisponível neste navegador");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setPushStatus(permission === "denied" ? "Bloqueado" : "Não ativado");
      return;
    }
    const reg = await obterRegistroNotificacao();
    setPushStatus("Permitido");

    if (!("PushManager" in window) || !reg?.pushManager) return;

    const keyResponse = await fetch("/api/push/public-key");
    const { publicKey } = await keyResponse.json();
    if (!publicKey) return;
    const current = await reg.pushManager.getSubscription();
    const sub = current || await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToArrayBuffer(publicKey),
    });
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(sub),
    });
    setPushSubscription(sub);
    setPushStatus("Permitido");
  }

  async function testarPush() {
    if (!pushSubscription) {
      await ativarPush();
      await emitirNotificacaoLocal("MeuPonto", "Teste de notificaÃ§Ã£o do MeuPonto.", "meuponto-teste");
      return;
    }
    const res = await fetch("/api/push/test", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({ subscription: pushSubscription, body: "Teste de notificação do MeuPonto." }),
    });
    setPushStatus(res.ok ? "Teste enviado" : "Falha no teste");
  }

  // Componente de campo somente leitura
  function Campo({ label, value }: { label: string; value: string|number }) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</span>
        <span className={`text-sm font-medium ${dark?"text-slate-200":"text-slate-700"} ${!value?"text-slate-500 italic":""}`}>
          {value||"Não informado"}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex justify-between items-center">
        <h2 className={`text-xl font-bold ${dark?"text-white":"text-slate-800"}`}>Configurações</h2>
        {!editando ? (
          <Btn onClick={iniciarEdicao} v="secondary" sz="sm"><Ic n="edit" size={14}/>Editar</Btn>
        ) : (
          <div className="flex gap-2">
            <Btn onClick={cancelar} v="ghost" sz="sm">Cancelar</Btn>
            <Btn onClick={salvar} v="success" sz="sm"><Ic n="check" size={14}/>Salvar</Btn>
          </div>
        )}
      </div>

      <div className={`flex gap-1 p-1 rounded-xl ${dark?"bg-slate-800/50":"bg-slate-100"}`}>
        {["perfil","escala","descontos","notif"].map(a=>(
          <button key={a} onClick={()=>setAba(a)}
            className={`flex-1 py-1.5 text-xs font-medium rounded-lg capitalize transition-all duration-200
              ${aba===a?"bg-blue-600 text-white shadow":dark?"text-slate-400 hover:text-white":"text-slate-500"}`}>
            {a==="notif"?"Notif.":a==="descontos"?"Descontos":a.charAt(0).toUpperCase()+a.slice(1)}
          </button>
        ))}
      </div>

      {aba==="perfil" && (
        <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <h3 className={`font-semibold mb-4 ${dark?"text-white":"text-slate-800"}`}>Dados Pessoais</h3>
          {editando ? (
            <div className="space-y-4">
              <Inp label="Nome" value={rascunho.nome} onChange={v=>upd("nome",v)} placeholder="Seu nome"/>
              <Inp label="Empresa" value={rascunho.empresa} onChange={v=>upd("empresa",v)}/>
              <Inp label="Cargo" value={rascunho.cargo} onChange={v=>upd("cargo",v)}/>
              <Inp label="Data de admissão" type="date" value={rascunho.admissao} onChange={v=>upd("admissao",v)}/>
              <MoneyInp label="Salário bruto inicial (R$)" value={rascunho.salarioBruto} onChange={v=>upd("salarioBruto",v)} hint="Valor-base. Se já houver reajustes no histórico com data até hoje, eles prevalecem sobre este valor nos cálculos."/>
              <div className="grid grid-cols-2 gap-3">
                <Inp label="Dia pagamento" type="number" value={rascunho.pagamentoDia} onChange={v=>upd("pagamentoDia",Number(v))}/>
                <Inp label="Dia adiantamento" type="number" value={rascunho.adiantamentoDia} onChange={v=>upd("adiantamentoDia",Number(v))}/>
              </div>
              <Sel label="Adicional hora extra" value={rascunho.adicionalHE} onChange={v=>upd("adicionalHE",Number(v))}
                opts={[{value:50,label:"50% (padrão CLT)"},{value:100,label:"100% (feriado)"}]}/>
              <div className="grid grid-cols-2 gap-3">
                <Inp label="Tolerância entrada (min)" type="number" value={rascunho.toleranciaEntrada ?? 5} onChange={v=>upd("toleranciaEntrada",Number(v))} hint="Chegar antes disso gera hora extra"/>
                <Inp label="Tolerância saída (min)" type="number" value={rascunho.toleranciaSaida ?? 5} onChange={v=>upd("toleranciaSaida",Number(v))} hint="Sair depois disso gera hora extra"/>
                <Inp label="Tolerância almoço (min)" type="number" value={rascunho.toleranciaAlmoco ?? 5} onChange={v=>upd("toleranciaAlmoco",Number(v))} hint="Só perdoa atraso, não gera extra"/>
                <Inp label="Tolerância do dia (min)" type="number" value={rascunho.toleranciaDia ?? 10} onChange={v=>upd("toleranciaDia",Number(v))} hint="Soma de atrasos/saídas antecipadas p/ virar saldo negativo"/>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Campo label="Nome" value={config.nome}/>
                <Campo label="Empresa" value={config.empresa}/>
                <Campo label="Cargo" value={config.cargo}/>
                <Campo label="Admissão" value={formatarData(config.admissao)}/>
                <Campo label="Salário Bruto (vigente)" value={(()=>{const v=salarioBrutoNaData(config,hojeStr());return v?`R$ ${v.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"";})()}/>
                <Campo label="Dia Pagamento" value={config.pagamentoDia?`Dia ${config.pagamentoDia}`:""}/>
                <Campo label="Dia Adiantamento" value={config.adiantamentoDia?`Dia ${config.adiantamentoDia}`:""}/>
                <Campo label="Adicional HE" value={`${config.adicionalHE}%`}/>
                <Campo label="Tolerâncias" value={`Entrada ${getTolerancias(config).entrada}min · Almoço ${getTolerancias(config).almoco}min · Saída ${getTolerancias(config).saida}min · Dia ${getTolerancias(config).dia}min`}/>
              </div>
            </div>
          )}
        </Card>
      )}

      {aba==="perfil" && (
        <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <div className="flex justify-between items-center mb-3">
            <h3 className={`font-semibold ${dark?"text-white":"text-slate-800"}`}>📈 Histórico de Salários</h3>
            <button onClick={()=>setShowHistSalario(true)}
              className="text-xs px-3 py-1.5 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-500 transition-all">
              + Registrar reajuste
            </button>
          </div>
          {((config.salarioHistorico||[]).length === 0) ? (
            <p className="text-slate-500 text-sm italic">Nenhum reajuste registrado. O salário atual é o vigente desde sempre.</p>
          ) : (
            <div className="space-y-2">
              {(config.salarioHistorico||[]).slice().sort((a,b)=>b.dataInicio.localeCompare(a.dataInicio)).map(h=>(
                <div key={h.id} className={`flex justify-between items-start p-3 rounded-xl ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  <div>
                    <p className={`text-sm font-medium ${dark?"text-white":"text-slate-800"}`}>
                      R$ {Number(h.valor).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}
                    </p>
                    <p className="text-xs text-slate-500">A partir de {h.dataInicio.split("-").reverse().join("/")}</p>
                    {h.obs && <p className="text-xs text-slate-500">{h.obs}</p>}
                  </div>
                  <button onClick={()=>{
                    const novo = {...config, salarioHistorico:(config.salarioHistorico||[]).filter(x=>x.id!==h.id)};
                    setConfig(novo);
                  }} className="text-slate-500 hover:text-red-400 transition-colors mt-1"><Ic n="x" size={14}/></button>
                </div>
              ))}
            </div>
          )}
          {/* Form modal */}
          {showHistSalario && (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm" onClick={e=>{if(e.target===e.currentTarget)setShowHistSalario(false)}}>
              <div className={`w-full max-w-md rounded-t-3xl p-6 space-y-4 ${dark?"bg-slate-900":"bg-white"}`}>
                <div className="flex justify-between items-center">
                  <h3 className={`font-bold text-lg ${dark?"text-white":"text-slate-800"}`}>Registrar Reajuste</h3>
                  <button onClick={()=>setShowHistSalario(false)} className="text-slate-400 hover:text-white"><Ic n="x" size={20}/></button>
                </div>
                <p className="text-xs text-slate-400">Registre o novo salário e a data a partir da qual ele passa a valer. A partir dessa data, os cálculos e novos pagamentos usarão automaticamente esse valor.</p>
                <div className="grid grid-cols-2 gap-3">
                  <Inp label="Válido a partir de" type="date" value={formHist.dataInicio} onChange={v=>setFormHist(p=>({...p,dataInicio:v}))}/>
                  <MoneyInp label="Salário bruto (R$)" value={formHist.valor} onChange={v=>setFormHist(p=>({...p,valor:v}))}/>
                </div>
                <Inp label="Observação (opcional)" value={formHist.obs} onChange={v=>setFormHist(p=>({...p,obs:v}))} placeholder="Ex: Reajuste por mérito"/>
                <button
                  onClick={()=>{
                    if(!formHist.dataInicio||!formHist.valor) return;
                    const novo: SalarioHistorico = {...formHist, id:Date.now()};
                    setConfig(prev=>({...prev, salarioHistorico:[...(prev.salarioHistorico||[]),novo]}));
                    setFormHist({dataInicio:"",valor:"",obs:""});
                    setShowHistSalario(false);
                  }}
                  disabled={!formHist.dataInicio||!formHist.valor}
                  className="w-full py-3 rounded-2xl bg-blue-600 text-white font-bold disabled:opacity-40 hover:bg-blue-500 transition-all">
                  Salvar
                </button>
              </div>
            </div>
          )}
        </Card>
      )}

      {aba==="escala" && (
        <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <h3 className={`font-semibold mb-4 ${dark?"text-white":"text-slate-800"}`}>Escala de Trabalho</h3>
          {editando ? (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-2 block">Dias da Semana</label>
                <div className="flex gap-2 flex-wrap">
                  {DIAS_SEMANA.map((d,i)=>(
                    <button key={i} onClick={()=>{
                      const dias=rascunho.escala.dias.includes(i)?rascunho.escala.dias.filter(x=>x!==i):[...rascunho.escala.dias,i];
                      upd("escala",{...rascunho.escala,dias});
                    }} className={`px-3 py-1.5 rounded-xl text-sm font-medium transition-all ${rascunho.escala.dias.includes(i)?"bg-blue-600 text-white":dark?"bg-slate-700 text-slate-400":"bg-slate-200 text-slate-500"}`}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <Inp label="Alterações desta escala válidas a partir de" type="date" min={addDiasStr(hojeStr(),1)} value={rascunho.escala.vigencia||addDiasStr(hojeStr(),1)} onChange={v=>upd("escala",{...rascunho.escala,vigencia:v})} hint="A nova regra começa amanhã ou na data futura escolhida; dias anteriores mantêm a regra antiga."/>
              <div className="grid grid-cols-2 gap-3">
                <label className={`col-span-2 flex items-center justify-between rounded-xl p-3 ${dark?"bg-slate-700/50":"bg-slate-100"}`}>
                  <span className="text-sm font-medium">Escala flexível</span>
                  <input type="checkbox" checked={!!rascunho.escala.flexivel} onChange={e=>upd("escala",{...rascunho.escala,flexivel:e.target.checked,vigencia:rascunho.escala.vigencia||addDiasStr(hojeStr(),1),jornadaMin:504,entradaMin:"07:00",entradaMax:"08:00",saidaMin:"16:24",saidaMax:"17:24"})}/>
                </label>
                {rascunho.escala.flexivel ? <>
                  <p className="col-span-2 text-xs text-slate-400">O saldo considera a jornada diária configurada como tempo efetivamente trabalhado; o intervalo é somado à previsão de saída.</p>
                  <Inp label="Entrada a partir de" type="time" value={rascunho.escala.entradaMin||"07:00"} onChange={v=>upd("escala",{...rascunho.escala,entradaMin:v})}/>
                  <Inp label="Entrada até" type="time" value={rascunho.escala.entradaMax||"08:00"} onChange={v=>upd("escala",{...rascunho.escala,entradaMax:v})}/>
                  <Inp label="Saída a partir de" type="time" value={rascunho.escala.saidaMin||"16:24"} onChange={v=>upd("escala",{...rascunho.escala,saidaMin:v})}/>
                  <Inp label="Saída até" type="time" value={rascunho.escala.saidaMax||"17:24"} onChange={v=>upd("escala",{...rascunho.escala,saidaMax:v})}/>
                  <Inp label="Jornada diária (min)" type="number" value={rascunho.escala.jornadaMin||504} onChange={v=>upd("escala",{...rascunho.escala,jornadaMin:Number(v)})} hint="8h24 = 504 minutos; intervalo de almoço não entra na jornada"/>
                </> : <>
                <Inp label="Entrada" type="time" value={rascunho.escala.entrada} onChange={v=>upd("escala",{...rascunho.escala,entrada:v})}/>
                <Inp label="Horário de almoço" type="time" value={rascunho.escala.saidaAlmoco} onChange={v=>upd("escala",{...rascunho.escala,saidaAlmoco:v})}/>
                <Inp label="Tempo do intervalo (min)" type="number" value={rascunho.almocoDuracao} onChange={v=>upd("almocoDuracao",Number(v))}/>
                <Inp label="Saída" type="time" value={rascunho.escala.saida} onChange={v=>upd("escala",{...rascunho.escala,saida:v})}/>
                </>}
              </div>
              <Inp label="Dia de fechamento" type="number" value={rascunho.fechamentoDia} onChange={v=>upd("fechamentoDia",Number(v))} hint="Ex: 25"/>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wide mb-2">Dias trabalhados</p>
                <div className="flex gap-2 flex-wrap">
                  {DIAS_SEMANA.map((d,i)=>(
                    <span key={i} className={`px-3 py-1.5 rounded-xl text-xs font-medium
                      ${config.escala.dias.includes(i)?"bg-blue-600/30 text-blue-300 border border-blue-500/30":dark?"bg-slate-700/30 text-slate-600":"bg-slate-100 text-slate-400"}`}>
                      {d}
                    </span>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {config.escala.flexivel ? <>
                  <Campo label="Entrada permitida" value={`${config.escala.entradaMin||"07:00"}–${config.escala.entradaMax||"08:00"}`}/>
                  <Campo label="Saída permitida" value={`${config.escala.saidaMin||"16:24"}–${config.escala.saidaMax||"17:24"}`}/>
                  <Campo label="Jornada diária" value={`${Math.floor((config.escala.jornadaMin||504)/60)}h${String((config.escala.jornadaMin||504)%60).padStart(2,"0")}min`}/>
                  <Campo label="Vigência" value={formatarData(config.escala.vigencia||"")}/>
                </> : <>
                <Campo label="Entrada" value={config.escala.entrada}/>
                <Campo label="Horário de almoço" value={config.escala.saidaAlmoco}/>
                <Campo label="Tempo do intervalo" value={`${config.almocoDuracao} min`}/>
                <Campo label="Saída" value={config.escala.saida}/>
                </>}
                <Campo label="Fechamento" value={`Dia ${config.fechamentoDia}`}/>
              </div>
            </div>
          )}
        </Card>
      )}

      {aba==="notif" && (
        <div className="space-y-3">
          <Card cls={`p-4 border-blue-500/20 ${dark?"bg-blue-900/20":"bg-blue-50 border-blue-200"}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-sm font-semibold ${dark?"text-white":"text-slate-800"}`}>NotificaÃ§Ãµes</p>
                <p className="text-xs text-slate-400 mt-0.5">Status: {pushStatus}</p>
                <p className="text-xs text-slate-500 mt-1">Ative neste aparelho para receber os lembretes do almoço e da saída.</p>
              </div>
              <div className="flex flex-col gap-2">
                <Btn onClick={ativarPush} sz="sm" v="secondary"><Ic n="bell" size={13}/>Ativar</Btn>
                <Btn onClick={testarPush} sz="sm"><Ic n="check" size={13}/>Testar</Btn>
              </div>
            </div>
          </Card>
          {notificacoesConfig.map(n=>(
            <Card key={n.id} cls={`p-4 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1">
                  <p className={`text-sm font-medium ${dark?"text-white":"text-slate-700"}`}>{n.label}</p>
                  <p className="text-xs text-slate-400">{n.mensagem}</p>
                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-400">
                    <span>AntecedÃªncia</span>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={n.antecedencia}
                      onChange={e=>atualizarNotif(n.id, { antecedencia: Number(e.target.value) })}
                      className={`w-16 rounded-lg border px-2 py-1 font-mono text-sm outline-none transition-colors ${dark?"bg-slate-900/60 border-slate-700 text-white focus:border-blue-500":"bg-white border-slate-300 text-slate-800 focus:border-blue-500"}`}
                    />
                    <span>min</span>
                  </label>
                  <p className="text-xs text-blue-400 mt-0.5">⏰ {n.horario} · {n.antecedencia}min antes</p>
                </div>
                <div className="flex items-center gap-2">
                  <Toggle value={n.ativa} onChange={v=>atualizarNotif(n.id, { ativa: v })}/>
                  <button onClick={()=>setConfig(p=>({...p,notificacoes:(p.notificacoes?.length ? p.notificacoes : DEFAULT_CONFIG.notificacoes).filter(x=>x.id!==n.id)}))} className="text-slate-500 hover:text-red-400 p-1">
                    <Ic n="trash" size={14}/>
                  </button>
                </div>
              </div>
            </Card>
          ))}
          <Btn onClick={()=>setShowNovaNotif(true)} cls="w-full" v="secondary" sz="sm">
            <Ic n="plus" size={14}/> Adicionar Notificação
          </Btn>
          {showNovaNotif && (
            <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
              <div className={`w-full max-w-sm rounded-2xl p-6 space-y-4 ${dark?"bg-slate-800 border border-slate-700":"bg-white"}`}>
                <h3 className={`font-bold ${dark?"text-white":"text-slate-800"}`}>Nova Notificação</h3>
                <Inp label="Label" value={novaNotif.label} onChange={v=>setNovaNotif(p=>({...p,label:v}))} placeholder="Ex: Almoço"/>
                <Inp label="Horário" type="time" value={novaNotif.horario} onChange={v=>setNovaNotif(p=>({...p,horario:v}))}/>
                <Inp label="Antecedência (min)" type="number" value={novaNotif.antecedencia} onChange={v=>setNovaNotif(p=>({...p,antecedencia:Number(v)}))}/>
                <Inp label="Mensagem" value={novaNotif.mensagem} onChange={v=>setNovaNotif(p=>({...p,mensagem:v}))} placeholder="Ex: Hora do almoço!"/>
                <div className="flex gap-3">
                  <Btn onClick={()=>{
                    setConfig(p=>({...p,notificacoes:[...(p.notificacoes?.length ? p.notificacoes : DEFAULT_CONFIG.notificacoes),{...novaNotif,id:Date.now(),ativa:true}]}));
                    setShowNovaNotif(false);
                    setNovaNotif({label:"",horario:"",antecedencia:5,mensagem:""});
                  }} cls="flex-1" v="success">Salvar</Btn>
                  <Btn v="secondary" onClick={()=>setShowNovaNotif(false)} cls="flex-1">Cancelar</Btn>
                </div>
              </div>
            </div>
          )}
        </div>
      )}


      {aba==="descontos" && (
        <Card cls={`p-5 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
          <h3 className={`font-semibold mb-1 ${dark?"text-white":"text-slate-800"}`}>Descontos Fixos Mensais</h3>
          <p className="text-xs text-slate-400 mb-4">Esses valores serão descontados automaticamente na simulação salarial e pré-preenchidos ao registrar recebimentos.</p>
          {editando ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <MoneyInp label="Vale Transporte (R$)" value={rascunho.descontoVT} onChange={v=>upd("descontoVT",v)}/>
                <MoneyInp label="Vale Alimentação (R$)" value={rascunho.descontoVA} onChange={v=>upd("descontoVA",v)}/>
                <MoneyInp label="Vale Refeição (R$)" value={rascunho.descontoVR} onChange={v=>upd("descontoVR",v)}/>
                <MoneyInp label="Plano de Saúde (R$)" value={rascunho.descontoPlanoSaude} onChange={v=>upd("descontoPlanoSaude",v)}/>
                <MoneyInp label="Plano Odontológico (R$)" value={rascunho.descontoPlanoOdonto} onChange={v=>upd("descontoPlanoOdonto",v)}/>
                <MoneyInp label="Outros descontos (R$)" value={rascunho.descontoOutros} onChange={v=>upd("descontoOutros",v)}/>
              </div>
              <Inp label="Adiantamento (% do salário)" type="number" value={rascunho.adiantamentoPercentual ?? ""} onChange={v=>upd("adiantamentoPercentual",v===""?undefined:Number(v))} hint="Usado para pré-preencher novo adiantamento quando não houver um anterior."/>
              {(Number(rascunho.descontoOutros)>0) && (
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-400 uppercase tracking-wide">Descrição dos outros descontos</label>
                  <textarea value={rascunho.descontoOutrosObs} onChange={e=>upd("descontoOutrosObs",e.target.value)}
                    placeholder="Ex: Cooperativa, Empréstimo consignado..." rows={2}
                    className="bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none transition-all"/>
                </div>
              )}
              {(() => {
                const total = (Number(rascunho.descontoVT)||0)+(Number(rascunho.descontoVA)||0)+(Number(rascunho.descontoVR)||0)+(Number(rascunho.descontoPlanoSaude)||0)+(Number(rascunho.descontoPlanoOdonto)||0)+(Number(rascunho.descontoOutros)||0);
                if (!total) return null;
                return (
                  <div className="flex justify-between py-2 px-3 rounded-xl bg-red-500/10 border border-red-500/20 mt-2">
                    <span className="text-sm text-red-300 font-semibold">Total descontos fixos</span>
                    <span className="font-mono font-bold text-red-400">- R$ {total.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="space-y-2">
              {[
                {l:"Vale Transporte", v:config.descontoVT},
                {l:"Vale Alimentação", v:config.descontoVA},
                {l:"Vale Refeição", v:config.descontoVR},
                {l:"Plano de Saúde", v:config.descontoPlanoSaude},
                {l:"Plano Odontológico", v:config.descontoPlanoOdonto},
                {l:config.descontoOutrosObs||"Outros descontos", v:config.descontoOutros},
              ].filter(i=>Number(i.v)>0).length === 0 ? (
                <p className="text-slate-500 text-sm italic">Nenhum desconto fixo configurado.</p>
              ) : (
                <>
                  {[
                    {l:"Vale Transporte", v:config.descontoVT},
                    {l:"Vale Alimentação", v:config.descontoVA},
                    {l:"Vale Refeição", v:config.descontoVR},
                    {l:"Plano de Saúde", v:config.descontoPlanoSaude},
                    {l:"Plano Odontológico", v:config.descontoPlanoOdonto},
                    {l:config.descontoOutrosObs||"Outros descontos", v:config.descontoOutros},
                  ].filter(i=>Number(i.v)>0).map((item,i)=>(
                    <div key={i} className="flex justify-between py-2 border-b border-slate-700/30 last:border-0">
                      <span className="text-sm text-slate-400">{item.l}</span>
                      <span className="font-mono font-bold text-red-400">- R$ {Number(item.v).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
                    </div>
                  ))}
                  <div className="flex justify-between py-2 px-3 rounded-xl bg-red-500/10 border border-red-500/20 mt-1">
                    <span className="text-sm text-red-300 font-semibold">Total</span>
                    <span className="font-mono font-bold text-red-400">- R$ {totalDescontosFixos(config).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Botão salvar fixo quando editando */}
      {editando && (
        <div className="flex gap-3 pt-2">
          <Btn onClick={cancelar} v="secondary" cls="flex-1">Cancelar</Btn>
          <Btn onClick={salvar} v="success" cls="flex-1"><Ic n="check" size={16}/>Salvar Configurações</Btn>
        </div>
      )}
    </div>
  );
}

// ============================================================
// BACKUP
// ============================================================
function TelaBackup({ config, setConfig, registros, setRegistros, financeiro, setFinanceiro, ferias, setFerias, periodos, setPeriodos, dark }: {
  config: Config; setConfig: React.Dispatch<React.SetStateAction<Config>>;
  registros: Record<string,RegistroDia>; setRegistros: React.Dispatch<React.SetStateAction<Record<string,RegistroDia>>>;
  financeiro: {recebimentos:Recebimento[]}; setFinanceiro: React.Dispatch<React.SetStateAction<{recebimentos:Recebimento[]}>>;
  ferias: {historico:FeriasRegistro[]}; setFerias: React.Dispatch<React.SetStateAction<{historico:FeriasRegistro[]}>>;
  periodos: Periodo[]; setPeriodos: React.Dispatch<React.SetStateAction<Periodo[]>>;
  dark: boolean;
}) {
  const [alert, setAlert] = useState("");

  function exportar(){
    const blob=new Blob([JSON.stringify({config,registros,financeiro,ferias,periodos,em:new Date().toISOString()},null,2)],{type:"application/json"});
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`meuponto_${hojeStr()}.json`; a.click();
  }

  function importar(e: React.ChangeEvent<HTMLInputElement>){
    const f=e.target.files?.[0]; if(!f) return;
    const r=new FileReader();
    r.onload=ev=>{
      try{
        const d=JSON.parse(ev.target?.result as string);
        if(d.config) setConfig(d.config);
        if(d.registros) setRegistros(d.registros);
        if(d.financeiro) setFinanceiro(d.financeiro);
        if(d.ferias) setFerias(d.ferias);
        if(d.periodos) setPeriodos(d.periodos);
        setAlert("✅ Importado com sucesso!");
      } catch { setAlert("❌ Arquivo inválido."); }
      setTimeout(()=>setAlert(""),3000);
    };
    r.readAsText(f);
  }

  return (
    <div className="space-y-4 pb-6">
      <h2 className={`text-xl font-bold ${dark?"text-white":"text-slate-800"}`}>Backup</h2>
      <Card cls={`p-5 space-y-4 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <p className="text-sm text-slate-400">Exporte todos os seus dados em JSON e guarde em local seguro.</p>
        <Btn onClick={exportar} cls="w-full" sz="lg"><Ic n="download" size={16}/>Baixar Backup JSON</Btn>
      </Card>
      <Card cls={`p-5 space-y-4 border-slate-700/50 ${dark?"bg-slate-800/50":"bg-white border-slate-200"}`}>
        <p className="text-sm text-slate-400">Restaure a partir de um backup anterior.</p>
        <label className={`block w-full py-3 px-5 rounded-xl text-center text-sm font-semibold border-2 border-dashed cursor-pointer transition-all
          ${dark?"border-slate-600 text-slate-400 hover:border-blue-500 hover:text-blue-400":"border-slate-300 text-slate-500"}`}>
          <Ic n="upload" size={16} cls="inline mr-2"/>Selecionar JSON
          <input type="file" accept=".json" onChange={importar} className="hidden"/>
        </label>
        {alert && <p className={`text-sm text-center py-2 px-3 rounded-xl ${alert.includes("✅")?"bg-emerald-500/20 text-emerald-300":"bg-red-500/20 text-red-300"}`}>{alert}</p>}
      </Card>
      <Card cls={`p-4 border-red-500/20 ${dark?"bg-red-900/10":"bg-red-50"}`}>
        <div className="flex gap-2 items-start mb-4">
          <Ic n="lock" size={14} cls="text-red-400 mt-0.5"/>
          <p className="text-xs text-slate-400">Todos os dados ficam armazenados localmente no seu dispositivo. Nenhuma informação é enviada para servidores externos.</p>
        </div>
        <Btn
          v="danger"
          cls="w-full"
          sz="md"
          onClick={() => {
            const ok = window.confirm(
              "⚠️ ATENÇÃO\n\nEsta ação apagará TODOS os seus dados:\n• Registros de ponto\n• Configurações\n• Financeiro\n• Férias\n• Períodos\n\nEsta ação não pode ser desfeita!\n\nDeseja continuar?"
            );
            if (!ok) return;
            const ok2 = window.confirm("Tem certeza absoluta? Todos os dados serão perdidos permanentemente.");
            if (!ok2) return;
            localStorage.removeItem("mp_config_v2");
            localStorage.removeItem("mp_registros_v2");
            localStorage.removeItem("mp_financeiro_v2");
            localStorage.removeItem("mp_ferias_v2");
            localStorage.removeItem("mp_periodos_v2");
            window.location.reload();
          }}
        >
          <Ic n="trash" size={16}/> Apagar Todos os Dados
        </Btn>
      </Card>
    </div>
  );
}

// ============================================================
// APP PRINCIPAL
// ============================================================
export default function MeuPonto() {
  const { user, loading: authLoading, login, logout } = useAuth();
  const uid = user?.uid ?? null;

  const [config, setConfig, syncingConfig] = useFirestoreSync<Config>("config", DEFAULT_CONFIG, uid);
  const [registros, setRegistros, syncingReg] = useFirestoreSync<Record<string,RegistroDia>>("registros", {}, uid);
  const [financeiro, setFinanceiro] = useFirestoreSync<{recebimentos:Recebimento[]}>("financeiro", {recebimentos:[]}, uid);
  const [ferias, setFerias] = useFirestoreSync<{historico:FeriasRegistro[]}>("ferias", {historico:[]}, uid);
  const [periodos, setPeriodos] = useFirestoreSync<Periodo[]>("periodos", [], uid);
  const syncing = syncingConfig || syncingReg;

  const [dark, setDark] = useState(true);
  const [aba, setAba] = useState("ponto"); // tela principal
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filtroRelatorio, setFiltroRelatorio] = useState<{inicio:string; fim:string} | null>(null);

  useEffect(()=>{
    try{ const c=localStorage.getItem("mp_config_v2"); if(c) setDark(JSON.parse(c).darkMode!==false); } catch{}
  },[]);
  useEffect(()=>{ setConfig(p=>({...p,darkMode:dark})); },[dark]);

  // Resumo semanal — dispara toda sexta-feira via SW
  useEffect(()=>{
    const hoje = new Date();
    if (hoje.getDay() !== 5) return; // só sexta
    const chave = `mp_resumo_semanal_${hoje.toISOString().slice(0,10)}`;
    if (localStorage.getItem(chave)) return; // já enviou hoje
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(reg => {
      if (!reg.active) return;
      // Calcula saldo da semana atual
      const diasSem: string[] = [];
      for (let i=0; i<7; i++) {
        const d = new Date(hoje); d.setDate(hoje.getDate()-hoje.getDay()+i);
        diasSem.push(d.toISOString().slice(0,10));
      }
      try {
        const regs: Record<string,{batidas:(string|null)[]; ausencia:string}> = JSON.parse(localStorage.getItem("mp_registros_v2")||"{}");
        const cfg: Config = JSON.parse(localStorage.getItem("mp_config_v2")||"{}");
        let saldo=0, extras=0, faltas=0;
        diasSem.forEach(d=>{
          const r=regs[d]; if(!r) return;
          const s=calcSaldo(r.batidas as (string|null)[], cfg as Config, d);
          if(s!==null){saldo+=s; if(s>0) extras+=s;}
          if(r.ausencia==="falta") faltas++;
        });
        reg.active.postMessage({type:"RESUMO_SEMANAL", saldo, extras, faltas, nome: cfg.nome||""});
        localStorage.setItem(chave, "1");
      } catch {}
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // PWA: lê parâmetro de URL para abrir tela direta (shortcuts do manifest)
  useEffect(()=>{
    const params = new URLSearchParams(window.location.search);
    const tela = params.get("tela");
    if (tela && ["ponto","inicio","financeiro","relatorio","ferias","decimo","config","backup"].includes(tela)) {
      setAba(tela);
    }
  },[]);

  // Todas as abas possíveis (nav + drawer)
  const navItems = [
    {key:"inicio", icon:"home", label:"Início"},
    {key:"ponto", icon:"clock", label:"Ponto"},
    {key:"financeiro", icon:"dollar", label:"Financeiro"},
  ];

  const drawerItems = [
    {key:"relatorio", icon:"file", label:"Relatório"},
    {key:"ferias", icon:"beach", label:"Férias"},
    {key:"decimo", icon:"dollar", label:"13º Salário"},
    {key:"config", icon:"settings", label:"Configurações"},
    {key:"backup", icon:"download", label:"Backup"},
  ];

  // Label da aba atual para o header quando é uma tela do drawer
  const drawerLabel = drawerItems.find(d=>d.key===aba)?.label;

  function navegarPara(key: string) {
    setAba(key);
    setDrawerOpen(false);
  }

  function abrirRelatorioPeriodo(inicio: string, fim: string) {
    setFiltroRelatorio({inicio, fim});
    setAba("relatorio");
    setDrawerOpen(false);
  }

  // Tela de carregamento enquanto verifica auth
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="w-14 h-14 bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-blue-500/30">
            <Ic n="clock" size={28} cls="text-white"/>
          </div>
          <p className="text-slate-400 text-sm">Carregando...</p>
        </div>
      </div>
    );
  }

  // Tela de login
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
        <div className="w-full max-w-sm text-center">
          <div className="w-20 h-20 bg-gradient-to-br from-blue-500 to-blue-700 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-2xl shadow-blue-500/30">
            <Ic n="clock" size={36} cls="text-white"/>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">MeuPonto</h1>
          <p className="text-slate-400 text-sm mb-10">Controle de ponto para trabalhadores CLT</p>
          <button onClick={login}
            className="w-full flex items-center justify-center gap-3 py-4 px-6 bg-white rounded-2xl text-slate-800 font-semibold text-base hover:bg-slate-100 active:scale-95 transition-all shadow-lg">
            <svg width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/><path fill="none" d="M0 0h48v48H0z"/></svg>
            Entrar com Google
          </button>
          <p className="text-slate-600 text-xs mt-6">Seus dados ficam salvos na sua conta Google<br/>e sincronizados entre todos os dispositivos.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen transition-colors duration-300 ${dark?"bg-slate-900 text-white":"bg-slate-50 text-slate-900"}`}
      style={{fontFamily:"'Sora', system-ui, sans-serif"}}>

      {/* Fundo decorativo */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className={`absolute -top-32 -right-32 w-96 h-96 rounded-full blur-3xl opacity-10 ${dark?"bg-blue-600":"bg-blue-300"}`}/>
        <div className={`absolute -bottom-32 -left-32 w-80 h-80 rounded-full blur-3xl opacity-8 ${dark?"bg-indigo-800":"bg-indigo-200"}`}/>
      </div>

      {/* Header */}
      <header className={`sticky top-0 z-40 backdrop-blur-xl border-b ${dark?"bg-slate-900/80 border-slate-700/50":"bg-white/80 border-slate-200"}`}>
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* Botão voltar quando estiver em tela do drawer */}
            {drawerLabel && (
              <button onClick={()=>setAba("ponto")} className={`p-2 rounded-xl transition-colors mr-1 ${dark?"hover:bg-slate-700 text-slate-400":"hover:bg-slate-100 text-slate-500"}`}>
                <Ic n="chevLeft" size={18}/>
              </button>
            )}
            <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-blue-700 rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/30">
              <Ic n="clock" size={16} cls="text-white"/>
            </div>
            <span className="font-bold text-base tracking-tight">{drawerLabel || "MeuPonto"}</span>
          </div>
          <div className="flex items-center gap-2">
            {syncing && (
              <span className="text-xs text-slate-500 animate-pulse">↕</span>
            )}
            <button onClick={()=>setDark(!dark)} className={`p-2 rounded-xl transition-colors ${dark?"hover:bg-slate-700 text-slate-400":"hover:bg-slate-100 text-slate-500"}`}>
              <Ic n={dark?"sun":"moon"} size={18}/>
            </button>
            {user?.photoURL ? (
              <button onClick={()=>setDrawerOpen(true)}
                className="w-8 h-8 rounded-full overflow-hidden border-2 border-blue-500/40">
                <img src={user.photoURL} alt={user.displayName||"Usuário"} className="w-full h-full object-cover"/>
              </button>
            ) : (
              <button onClick={()=>setDrawerOpen(true)} className={`p-2 rounded-xl transition-colors ${dark?"hover:bg-slate-700 text-slate-400":"hover:bg-slate-100 text-slate-500"}`}>
                <Ic n="menu" size={20}/>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="max-w-lg mx-auto px-4 pt-5 pb-24 relative">
        {aba==="inicio" && <TelaInicio config={config} registros={registros} setRegistros={setRegistros} dark={dark} abrirRelatorioPeriodo={abrirRelatorioPeriodo}/>}
        {aba==="ponto" && <TelaPonto config={config} registros={registros} setRegistros={setRegistros} periodos={periodos} dark={dark}/>}
        {aba==="financeiro" && <TelaFinanceiro config={config} registros={registros} financeiro={financeiro} setFinanceiro={setFinanceiro} periodos={periodos} dark={dark}/>}
        {aba==="relatorio" && <TelaRelatorio config={config} registros={registros} setRegistros={setRegistros} periodos={periodos} setPeriodos={setPeriodos} financeiro={financeiro} dark={dark} filtroInicial={filtroRelatorio}/>}
        {aba==="ferias" && <TelaFerias config={config} ferias={ferias} setFerias={setFerias} financeiro={financeiro} dark={dark}/>}
        {aba==="decimo" && <TelaDecimoTerceiro config={config} financeiro={financeiro} setFinanceiro={setFinanceiro} dark={dark}/>}
        {aba==="config" && <TelaConfig config={config} setConfig={setConfig} dark={dark} setDark={setDark}/>}
        {aba==="backup" && <TelaBackup config={config} setConfig={setConfig} registros={registros} setRegistros={setRegistros} financeiro={financeiro} setFinanceiro={setFinanceiro} ferias={ferias} setFerias={setFerias} periodos={periodos} setPeriodos={setPeriodos} dark={dark}/>}
      </main>

      {/* Nav Bottom — só mostra quando estiver nas 3 abas principais */}
      {!drawerLabel && (
        <nav className={`fixed bottom-0 left-0 right-0 z-40 backdrop-blur-xl border-t ${dark?"bg-slate-900/90 border-slate-700/50":"bg-white/90 border-slate-200"}`}>
          <div className="max-w-lg mx-auto flex">
            {navItems.map(item=>(
              <button key={item.key} onClick={()=>navegarPara(item.key)}
                className={`flex-1 flex flex-col items-center gap-1 py-3 transition-all duration-200
                  ${aba===item.key?"text-blue-500":dark?"text-slate-500 hover:text-slate-300":"text-slate-400 hover:text-slate-600"}`}>
                <div className={`p-1.5 rounded-xl transition-all duration-200 ${aba===item.key?"bg-blue-500/15 scale-110":""}`}>
                  <Ic n={item.icon} size={20}/>
                </div>
                <span className="text-[10px] font-medium">{item.label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Drawer — apenas menu de navegação */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end" onClick={()=>setDrawerOpen(false)}>
          <div className={`w-64 h-full shadow-2xl flex flex-col ${dark?"bg-slate-800":"bg-white"}`}
            onClick={e=>e.stopPropagation()}>
            {/* Header drawer */}
            <div className={`px-4 py-4 border-b flex justify-between items-center ${dark?"border-slate-700":"border-slate-200"}`}>
              <span className={`font-bold ${dark?"text-white":"text-slate-800"}`}>Menu</span>
              <button onClick={()=>setDrawerOpen(false)}
                className={`p-2 rounded-xl ${dark?"hover:bg-slate-700 text-slate-400":"hover:bg-slate-100 text-slate-500"}`}>
                <Ic n="x" size={18}/>
              </button>
            </div>
            {/* Links do drawer — abrem como página completa */}
            <div className="flex-1 p-2 space-y-1">
              {drawerItems.map(item=>(
                <button key={item.key} onClick={()=>navegarPara(item.key)}
                  className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-left transition-all
                    ${aba===item.key
                      ?"bg-blue-600 text-white"
                      :dark?"hover:bg-slate-700/50 text-slate-300":"hover:bg-slate-100 text-slate-700"}`}>
                  <Ic n={item.icon} size={18} cls={aba===item.key?"text-white":"text-blue-400"}/>
                  <span className="font-medium">{item.label}</span>
                  <Ic n="chevRight" size={14} cls={`ml-auto ${aba===item.key?"text-white/60":"text-slate-500"}`}/>
                </button>
              ))}
            </div>
            {/* Rodapé do drawer */}
            <div className={`p-4 border-t space-y-3 ${dark?"border-slate-700":"border-slate-200"}`}>
              {/* Info do usuário */}
              {user && (
                <div className={`flex items-center gap-3 px-2 py-2 rounded-xl ${dark?"bg-slate-700/40":"bg-slate-50"}`}>
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="w-8 h-8 rounded-full flex-shrink-0"/>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0">
                      <span className="text-white text-xs font-bold">{user.displayName?.[0]||"U"}</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-medium truncate ${dark?"text-white":"text-slate-800"}`}>{user.displayName||"Usuário"}</p>
                    <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  </div>
                </div>
              )}
              {/* Toggle tema */}
              <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2">
                  <Ic n={dark?"moon":"sun"} size={16} cls={dark?"text-blue-400":"text-yellow-400"}/>
                  <span className={`text-sm font-medium ${dark?"text-slate-300":"text-slate-600"}`}>
                    {dark?"Tema escuro":"Tema claro"}
                  </span>
                </div>
                <Toggle value={dark} onChange={setDark}/>
              </div>
              {/* Sair */}
              <button onClick={()=>{ logout(); setDrawerOpen(false); }}
                className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-all
                  ${dark?"text-red-400 hover:bg-red-500/10":"text-red-500 hover:bg-red-50"}`}>
                <Ic n="logout" size={16}/>
                Sair da conta
              </button>
              <p className="text-xs text-slate-500 text-center">MeuPonto v2.0</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
