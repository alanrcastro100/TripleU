export type DiagnosticSeverity = "error" | "warning";

export interface ScriptDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
}

export interface CompiledScriptsResult {
  readonly ok: boolean;
  readonly bundleCode: string | null;
  readonly diagnostics: readonly ScriptDiagnostic[];
  readonly buildId: number;
}

export interface ScriptBuildBackend {
  compile(
    projectDir: string,
    scripts: Readonly<Record<string, { readonly key: string; readonly path: string }>>,
  ): Promise<CompiledScriptsResult>;
}

interface DeterminismRule {
  readonly code: string;
  readonly regex: RegExp;
  readonly message: string;
}

const DETERMINISM_RULES: readonly DeterminismRule[] = [
  {
    code: "TRIPLEU_DET_RANDOM",
    regex: /\bMath\.random\b/g,
    message: "Use ctx.rng() instead of Math.random() for deterministic simulation.",
  },
  {
    code: "TRIPLEU_DET_DATE_NOW",
    regex: /\bDate\.now\b/g,
    message: "Use ctx.time instead of Date.now() for deterministic simulation.",
  },
  {
    code: "TRIPLEU_DET_PERF_NOW",
    regex: /\bperformance\.now\b/g,
    message: "Use ctx.time / ctx.dt instead of performance.now().",
  },
  {
    code: "TRIPLEU_DET_UUID",
    regex: /\bcrypto\.randomUUID\b/g,
    message: "Avoid crypto.randomUUID() inside scripts; runtime assigns deterministic dyn_* IDs.",
  },
  {
    code: "TRIPLEU_DET_WINDOW",
    regex: /\bwindow\b/g,
    message: "DOM global `window` is forbidden inside user scripts.",
  },
  {
    code: "TRIPLEU_DET_DOCUMENT",
    regex: /\bdocument\b/g,
    message: "DOM global `document` is forbidden inside user scripts.",
  },
  {
    code: "TRIPLEU_DET_TIMEOUT",
    regex: /\bsetTimeout\b/g,
    message: "Use ctx.timers.afterTicks() instead of setTimeout().",
  },
  {
    code: "TRIPLEU_DET_INTERVAL",
    regex: /\bsetInterval\b/g,
    message: "Use ctx.timers.everyTicks() instead of setInterval().",
  },
];

export function checkScriptDeterminism(
  filePath: string,
  source: string,
): readonly ScriptDiagnostic[] {
  const diagnostics: ScriptDiagnostic[] = [];
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    // Strip single-line comments so commented docs don't trigger false positives
    const commentIdx = rawLine.indexOf("//");
    const codeLine = commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine;

    for (const rule of DETERMINISM_RULES) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(codeLine)) !== null) {
        diagnostics.push({
          file: filePath,
          line: i + 1,
          column: match.index + 1,
          severity: "error",
          code: rule.code,
          message: rule.message,
        });
      }
    }
  }

  return diagnostics;
}

const PASCAL_CASE_RE = /^[A-Z][A-Za-z0-9]*$/;

export function generateScriptTemplate(className: string): string {
  if (!PASCAL_CASE_RE.test(className)) {
    throw new RangeError(
      `Script className "${className}" must be a valid PascalCase identifier`,
    );
  }
  return `import { Script, type EntitySprite, type ScriptContext } from "@tripleu/runtime";

export default class ${className} extends Script<EntitySprite> {
  speed = 120;

  override onReady(ctx: ScriptContext): void {
    ctx.input.bind("left", ["ArrowLeft", "KeyA"]);
    ctx.input.bind("right", ["ArrowRight", "KeyD"]);
    ctx.input.bind("up", ["ArrowUp", "KeyW"]);
    ctx.input.bind("down", ["ArrowDown", "KeyS"]);
  }

  override onTick(dt: number, ctx: ScriptContext): void {
    const dx = ctx.input.axis("left", "right");
    const dy = ctx.input.axis("up", "down");
    this.node.transform.x += dx * this.speed * dt;
    this.node.transform.y += dy * this.speed * dt;
  }
}
`;
}
