import type {
  Answers,
  Card,
  CoherenceFlag,
  CoherenceRule,
  ShowIfCondition,
  VisaSchema,
} from "./types";

const TOKEN =
  /\s*(?:(\()|(\))|(&&)|(\|\|)|(==|!=|>=|<=|>|<)|('(?:\\'|[^'])*')|(-?\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*))/y;

type Token =
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "and" }
  | { kind: "or" }
  | { kind: "cmp"; op: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "ident"; value: string };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    TOKEN.lastIndex = index;
    const match = TOKEN.exec(input);
    if (!match || match.index !== index) {
      throw new Error(`No se pudo leer la regla cerca de: ${input.slice(index)}`);
    }
    index = TOKEN.lastIndex;
    if (match[1]) tokens.push({ kind: "lparen" });
    else if (match[2]) tokens.push({ kind: "rparen" });
    else if (match[3]) tokens.push({ kind: "and" });
    else if (match[4]) tokens.push({ kind: "or" });
    else if (match[5]) tokens.push({ kind: "cmp", op: match[5] });
    else if (match[6]) tokens.push({ kind: "string", value: match[6].slice(1, -1) });
    else if (match[7]) tokens.push({ kind: "number", value: Number(match[7]) });
    else if (match[8]) tokens.push({ kind: "ident", value: match[8] });
  }
  return tokens;
}

function readAnswer(answers: Answers, key: string): string | number | boolean | null {
  if (!(key in answers)) return null;
  const value = answers[key];
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value)) && /^-?\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  return value ?? null;
}

function compare(left: unknown, op: string, right: unknown): boolean {
  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }
  switch (op) {
    case "==":
      return left === right || String(left) === String(right);
    case "!=":
      return !(left === right || String(left) === String(right));
    case ">":
      return Number(left) > Number(right);
    case ">=":
      return Number(left) >= Number(right);
    case "<":
      return Number(left) < Number(right);
    case "<=":
      return Number(left) <= Number(right);
    default:
      return false;
  }
}

class Parser {
  private i = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly answers: Answers,
  ) {}

  parse(): boolean {
    const value = this.parseOr();
    if (this.i !== this.tokens.length) {
      throw new Error("La regla tiene tokens de más");
    }
    return value;
  }

  private parseOr(): boolean {
    let left = this.parseAnd();
    while (this.peek()?.kind === "or") {
      this.i += 1;
      left = this.parseAnd() || left;
    }
    return left;
  }

  private parseAnd(): boolean {
    let left = this.parseCmp();
    while (this.peek()?.kind === "and") {
      this.i += 1;
      left = this.parseCmp() && left;
    }
    return left;
  }

  private parseCmp(): boolean {
    if (this.peek()?.kind === "lparen") {
      this.i += 1;
      const value = this.parseOr();
      if (this.peek()?.kind !== "rparen") throw new Error("Falta cerrar paréntesis");
      this.i += 1;
      return value;
    }

    const leftTok = this.next();
    const opTok = this.next();
    const rightTok = this.next();
    if (!leftTok || leftTok.kind !== "ident" || !opTok || opTok.kind !== "cmp" || !rightTok) {
      throw new Error("Comparación inválida en la regla");
    }
    const left = readAnswer(this.answers, leftTok.value);
    const right =
      rightTok.kind === "string" || rightTok.kind === "number"
        ? rightTok.value
        : rightTok.kind === "ident"
          ? readAnswer(this.answers, rightTok.value)
          : null;
    return compare(left, opTok.op, right);
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private next(): Token | undefined {
    const token = this.tokens[this.i];
    this.i += 1;
    return token;
  }
}

export function evaluateWhen(when: string, answers: Answers): boolean {
  return new Parser(tokenize(when), answers).parse();
}

export function cardIsVisible(card: Card, answers: Answers): boolean {
  if (!card.showIf) return true;
  return matchesShowIf(card.showIf, answers);
}

export function matchesShowIf(condition: ShowIfCondition, answers: Answers): boolean {
  const value = answers[condition.cardId];
  if (value === null || value === undefined || value === "") return false;
  if (condition.eq !== undefined) return value === condition.eq || String(value) === String(condition.eq);
  if (condition.in) return condition.in.some((item) => item === value || String(item) === String(value));
  return true;
}

export function visibleCards(schema: VisaSchema, answers: Answers): Card[] {
  return schema.cards.filter((card) => cardIsVisible(card, answers));
}

export function evaluateRules(schema: VisaSchema, answers: Answers): CoherenceFlag[] {
  return schema.rules
    .filter((rule) => evaluateWhen(rule.when, answers))
    .map((rule) => ruleToFlag(rule));
}

export function ruleToFlag(rule: CoherenceRule): CoherenceFlag {
  return {
    id: rule.id,
    applicationId: null,
    ruleId: rule.id,
    source: "regla",
    severity: rule.severity,
    axis: rule.axis,
    citation: rule.source,
    consulQuestionEs: rule.consulQuestionEs,
    resolvedAt: null,
  };
}

export function assertOfficialCitation(flag: CoherenceFlag): boolean {
  if (flag.source !== "ia") return true;
  return typeof flag.citation === "string" && flag.citation.trim().length > 0;
}
