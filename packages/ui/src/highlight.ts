/**
 * Syntax colours for code blocks, without a library: the few languages that turn up on our sites,
 * read with one regular expression each. It only needs to look right, so it knows words and
 * quotes, not grammar. Code it doesn't know is shown plain.
 */

export type TokenKind = "comment" | "string" | "number" | "keyword" | "constant" | "function" | "type" | "property" | "variable" | "decorator" | "inserted" | "deleted";
/** Plain text has no kind. */
export type CodeToken = readonly [text: string, kind?: TokenKind];

interface Language {
  label: string;
  /**
   * Tried in order at every place; the first that fits wins. None may match nothing, and one
   * that can fail after a long run has a limit ({1,80}), or strange code would take forever.
   */
  rules: ReadonlyArray<readonly [TokenKind | null, string]>;
}

const words = (list: string) => `\\b(?:${list.trim().split(/\s+/).join("|")})\\b`;

const DOUBLE = `"(?:\\\\.|[^"\\\\\\n])*"?`;
const SINGLE = `'(?:\\\\.|[^'\\\\\\n])*'?`;
const NUMBER = `\\b(?:0[xX][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)[a-zA-Z]?\\b`;
const HASH = `#[^\\n]*`;
const SLASHES = `//[^\\n]*`;
const BLOCK = `/\\*[\\s\\S]*?(?:\\*/|$)`;
const CALL = `\\b[A-Za-z_$][\\w$]*(?=\\()`;
const TYPE = `\\b[A-Z][\\w$]*\\b`;
/** Takes a whole word, so that no rule starts in the middle of one. */
const WORD: readonly [null, string] = [null, `[A-Za-z_$][\\w$]*`];

const PYTHON: Language = {
  label: "Python",
  rules: [
    ["comment", HASH],
    ["string", `\\b[rRbBfFuU]{0,2}(?:"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|${DOUBLE}|${SINGLE})`],
    ["string", `"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|${DOUBLE}|${SINGLE}`],
    ["decorator", `@[A-Za-z_][\\w.]*`],
    ["keyword", words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield")],
    ["constant", words("True False None self cls")],
    ["number", NUMBER],
    ["function", CALL],
    ["type", TYPE],
    WORD,
  ],
};

const script = (label: string, extra = ""): Language => ({
  label,
  rules: [
    ["comment", `${SLASHES}|${BLOCK}`],
    ["string", `\`(?:\\\\.|[^\`\\\\])*\`?|${DOUBLE}|${SINGLE}`],
    ["decorator", `@[A-Za-z_][\\w.]*`],
    [
      "keyword",
      words(
        `async await break case catch class const continue default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch throw try typeof var void while with yield ${extra}`,
      ),
    ],
    ["constant", words("true false null undefined NaN Infinity this")],
    ["number", NUMBER],
    ["function", CALL],
    ["type", TYPE],
    WORD,
  ],
});

const compiled = (label: string, keywords: string, constants = "true false null this super"): Language => ({
  label,
  rules: [
    ["comment", `${SLASHES}|${BLOCK}`],
    ["string", `"""[\\s\\S]*?(?:"""|$)|${DOUBLE}|${SINGLE}`],
    ["decorator", `@[A-Za-z_][\\w.]*|#\\[[^\\]\\n]*\\]`],
    ["keyword", words(keywords)],
    ["constant", words(constants)],
    ["number", NUMBER],
    ["function", CALL],
    ["type", TYPE],
    WORD,
  ],
});

const SHELL: Language = {
  label: "Shell",
  rules: [
    ["comment", `(?<![^\\s;])${HASH}`],
    ["string", `"(?:\\\\[\\s\\S]|[^"\\\\])*"?|'[^']*'?`],
    ["variable", `\\$(?:\\{[^}\\n]*\\}?|[A-Za-z_]\\w*|[\\d@#?*!$-])|\\b[A-Z_][A-Z0-9_]*(?==)`],
    ["keyword", words("if then else elif fi for while until do done case esac function in return export local set unset sudo")],
    ["function", `(?<=^|\\n|[|;&]\\s?)[ \\t]{0,80}[\\w./-]{1,200}(?=\\s|$)`],
    ["constant", `(?<=\\s)--?[A-Za-z][\\w-]*`],
    [null, `[\\w./:-]+`],
  ],
};

const YAML: Language = {
  label: "YAML",
  rules: [
    ["comment", `(?<=^|\\s)${HASH}`],
    ["property", `(?<=^|\\n|[{,]|- )[ \\t]{0,80}[\\w."'/-]{1,80}(?=[ \\t]{0,9}:(?:\\s|$))`],
    ["string", `${DOUBLE}|${SINGLE}`],
    ["constant", words("true false null yes no on off")],
    ["number", NUMBER],
    [null, `[\\w./-]+`],
  ],
};

const DEFINITIONS: ReadonlyArray<readonly [names: string, language: Language]> = [
  ["python py python3", PYTHON],
  ["javascript js jsx mjs cjs node", script("JavaScript")],
  ["typescript ts tsx", script("TypeScript", "abstract as declare enum implements interface keyof namespace private protected public readonly satisfies type")],
  ["bash sh shell zsh console", SHELL],
  ["powershell ps1 pwsh", { ...SHELL, label: "PowerShell" }],
  [
    "json json5 jsonc",
    {
      label: "JSON",
      rules: [
        ["comment", `${SLASHES}|${BLOCK}`],
        ["property", `${DOUBLE}(?=\\s*:)`],
        ["string", DOUBLE],
        ["constant", words("true false null")],
        ["number", `-?${NUMBER}`],
      ],
    },
  ],
  ["yaml yml", YAML],
  [
    "toml ini properties env dotenv",
    {
      label: "Config",
      rules: [
        ["comment", `(?<=^|\\s)[#;][^\\n]*`],
        ["type", `(?<=^|\\n)[ \\t]{0,80}\\[{1,2}[^[\\]\\n]{0,200}\\]{1,2}`],
        ["property", `(?<=^|\\n)[ \\t]{0,80}[\\w."-]{1,80}(?=[ \\t]{0,9}=)`],
        ["string", `${DOUBLE}|${SINGLE}`],
        ["constant", words("true false")],
        ["number", NUMBER],
        [null, `[\\w./-]+`],
      ],
    },
  ],
  [
    "java",
    compiled(
      "Java",
      "abstract assert boolean break byte case catch char class continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public record return sealed short static strictfp switch synchronized throw throws transient try var void volatile while yield",
    ),
  ],
  [
    "kotlin kt kts",
    compiled("Kotlin", "as break by catch class companion constructor continue data do else enum finally for fun if import in init interface internal is lateinit object open operator override package private protected public return sealed suspend throw try typealias val var when while"),
  ],
  ["groovy gradle", compiled("Groovy", "abstract as assert boolean break case catch class continue def default do double else enum extends final finally float for if implements import in instanceof int interface long new package private protected public return static switch throw throws try void while")],
  ["csharp cs c#", compiled("C#", "abstract as async await base bool break case catch class const continue decimal default delegate do double else enum event extern finally fixed float for foreach get if implicit in int interface internal is lock long namespace new out override params private protected public readonly record ref return sealed set static string struct switch throw try typeof uint using var virtual void while yield")],
  ["c cpp c++ h hpp", compiled("C++", "auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern float for friend if inline int long namespace new noexcept operator private protected public return short signed sizeof static struct switch template throw try typedef typename union unsigned using virtual void volatile while", "true false nullptr NULL this")],
  ["go golang", compiled("Go", "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var", "true false nil iota")],
  ["rust rs", compiled("Rust", "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return static struct trait type unsafe use where while", "true false self Self None Some Ok Err")],
  [
    "sql",
    {
      label: "SQL",
      rules: [
        ["comment", `--[^\\n]*|${BLOCK}`],
        ["string", SINGLE],
        ["keyword", words("select from where and or not in is null as on join left right inner outer full group order by having limit offset insert into values update set delete create table index view drop alter add column primary key foreign references unique default distinct union all case when then else end begin commit rollback")],
        ["number", NUMBER],
        ["function", CALL],
        WORD,
      ],
    },
  ],
  [
    "html xml svg",
    {
      label: "HTML",
      rules: [
        ["comment", `<!--[\\s\\S]*?(?:-->|$)`],
        ["keyword", `</?[A-Za-z][\\w:-]*|/?>`],
        ["property", `[\\w:@.-]{1,80}(?=\\s{0,9}=\\s{0,9}["'])`],
        ["string", `(?<==\\s?)(?:"[^"]*"?|'[^']*'?)`],
        [null, `[\\w]+`],
      ],
    },
  ],
  [
    "css scss",
    {
      label: "CSS",
      rules: [
        ["comment", BLOCK],
        ["string", `${DOUBLE}|${SINGLE}`],
        ["decorator", `@[\\w-]+`],
        ["variable", `--[\\w-]+|\\$[\\w-]+`],
        ["property", `[\\w-]{1,80}(?=\\s{0,9}:\\s)`],
        ["number", `#[\\da-fA-F]{3,8}\\b|-?\\d+(?:\\.\\d+)?(?:%|[a-z]+)?`],
        ["type", `\\.[A-Za-z_][\\w-]*`],
        [null, `[\\w-]+`],
      ],
    },
  ],
  [
    "diff patch",
    {
      label: "Diff",
      rules: [
        ["inserted", `(?<=^|\\n)\\+[^\\n]*`],
        ["deleted", `(?<=^|\\n)-[^\\n]*`],
        ["variable", `(?<=^|\\n)@@[^\\n]*`],
        [null, `[^\\n]+`],
      ],
    },
  ],
  ["text txt plain plaintext output", { label: "Text", rules: [] }],
];

const LANGUAGES = new Map(DEFINITIONS.flatMap(([names, language]) => names.split(" ").map((name) => [name, language] as const)));
const LABELS: Record<string, string> = { jsx: "JSX", tsx: "TSX", toml: "TOML", ini: "INI", env: ".env", dotenv: ".env", properties: "Properties", xml: "XML", svg: "SVG", scss: "SCSS", c: "C", h: "C", output: "Output", console: "Console" };
const readers = new Map<Language, RegExp>();

/** What to call a language: "py" is "Python". One we don't know goes by the name it was given. */
export function languageLabel(name: string): string {
  const key = name.toLowerCase();
  return LABELS[key] ?? LANGUAGES.get(key)?.label ?? name;
}

function reader(language: Language): RegExp {
  let regex = readers.get(language);
  if (!regex) {
    regex = new RegExp(language.rules.map(([, source]) => `(${source})`).join("|"), "g");
    readers.set(language, regex);
  }
  return regex;
}

/** Past this, colours cost more than they help. */
const LONGEST = 60_000;

/** The code in pieces, which together are exactly the code. */
export function highlight(code: string, name: string | undefined): CodeToken[] {
  const language = name ? LANGUAGES.get(name.toLowerCase()) : undefined;
  if (!language || language.rules.length === 0 || code.length > LONGEST) return [[code]];
  const tokens: CodeToken[] = [];
  let plain = "";
  let end = 0;
  for (const match of code.matchAll(reader(language))) {
    const kind = language.rules[match.slice(1).findIndex((group) => group !== undefined)][0];
    plain += code.slice(end, match.index);
    end = match.index + match[0].length;
    if (!kind) {
      plain += match[0];
      continue;
    }
    if (plain) tokens.push([plain]);
    plain = "";
    tokens.push([match[0], kind]);
  }
  plain += code.slice(end);
  if (plain) tokens.push([plain]);
  return tokens;
}
