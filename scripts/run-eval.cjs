'use strict';

const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const repoRoot = path.resolve(__dirname, '..');
const engineDir = path.join(repoRoot, 'src', 'core', 'incident-intelligence');

const originalResolveFilename = Module._resolveFilename;
const originalTsExtension = require.extensions['.ts'];

require.extensions['.ts'] = function compileTs(mod, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      strict: true,
    },
  });
  return mod._compile(transpiled.outputText, filename);
};

Module._resolveFilename = function resolveTsFirst(request, parent, isMain, options) {
  if (
    parent &&
    parent.filename.startsWith(engineDir) &&
    (request.startsWith('./') || request.startsWith('../')) &&
    !path.extname(request)
  ) {
    const candidateTs = path.resolve(path.dirname(parent.filename), `${request}.ts`);
    if (fs.existsSync(candidateTs)) {
      return candidateTs;
    }
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

try {
  const {
    formatEvaluationSummary,
    runIncidentIntelligenceEvaluation,
  } = require(path.join(engineDir, 'evaluator.ts'));

  const result = runIncidentIntelligenceEvaluation();

  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatEvaluationSummary(result)}\n`);
  }
} finally {
  Module._resolveFilename = originalResolveFilename;
  require.extensions['.ts'] = originalTsExtension;
}
