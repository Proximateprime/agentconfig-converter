import type { ConvertOptions, Format, IR, InputFile, OutputFile, Warning } from './ir';
import { DEFAULT_OPTIONS } from './ir';
import { parseClaude } from './parsers/claude';
import { parseCodex } from './parsers/codex';
import { parseCursor } from './parsers/cursor';
import { emitClaude } from './emitters/claude';
import { emitCodex } from './emitters/codex';
import { emitCursor } from './emitters/cursor';

export interface ConvertResult {
  ir: IR;
  outputs: OutputFile[];
  warnings: Warning[];
}

export function convert(
  files: InputFile[],
  source: Format,
  target: Format,
  options: Partial<ConvertOptions> = {}
): ConvertResult {
  const opts: ConvertOptions = { ...DEFAULT_OPTIONS, ...options };
  const warnings: Warning[] = [];

  const ir = parseSource(files, source, opts, warnings);
  const allInputFiles = new Map(files.map((f) => [f.path, f.content]));
  const outputs = emitTarget(ir, target, opts, allInputFiles, warnings);

  return { ir, outputs, warnings };
}

function parseSource(files: InputFile[], source: Format, options: ConvertOptions, warnings: Warning[]): IR {
  switch (source) {
    case 'claude':
      return parseClaude(files, options, warnings);
    case 'codex':
      return parseCodex(files, options, warnings);
    case 'cursor':
      return parseCursor(files, options, warnings);
    default:
      throw new Error(`Unknown source format: ${source}`);
  }
}

function emitTarget(
  ir: IR,
  target: Format,
  options: ConvertOptions,
  allInputFiles: Map<string, string>,
  warnings: Warning[]
): OutputFile[] {
  switch (target) {
    case 'claude':
      return emitClaude(ir, options, allInputFiles, warnings);
    case 'codex':
      return emitCodex(ir, options, allInputFiles, warnings);
    case 'cursor':
      return emitCursor(ir, options, allInputFiles, warnings);
    default:
      throw new Error(`Unknown target format: ${target}`);
  }
}
