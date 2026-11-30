import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import ts from 'typescript'

const configPath = ts.findConfigFile('.', ts.sys.fileExists)
if (!configPath) throw new Error('Run the build from the project directory.')
const read = ts.readConfigFile(configPath, ts.sys.readFile)
const settings = ts.parseJsonConfigFileContent(read.config ?? {}, ts.sys, '.')
const development = process.argv.includes('--dev')
const output = development ? '.dev-dist' : 'dist'
settings.options.outDir = output
const program = ts.createProgram(settings.fileNames, settings.options)
const diagnostics = [read.error, ...settings.errors, ...ts.getPreEmitDiagnostics(program)].filter(Boolean)
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getCanonicalFileName: (file) => file,
    getNewLine: () => '\n',
  }))
  process.exit(1)
}
if (program.emit().emitSkipped) throw new Error('TypeScript did not emit build output.')

let local = {}
try {
  local = parseEnv(readFileSync('.env.local', 'utf8'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const readOption = (key) => (process.env[key] ?? local[key] ?? '').trim()
const config = {
  apiKey: readOption('FIREBASE_WEB_API_KEY'),
  projectId: readOption('FIREBASE_PROJECT_ID'),
  appId: readOption('FIREBASE_APP_ID'),
  siteKey: readOption('FIREBASE_APPCHECK_SITE_KEY'),
  localDebug: development && readOption('FIREBASE_APPCHECK_DEBUG') === 'true',
}
mkdirSync(output, { recursive: true })
copyFileSync('index.html', output + '/index.html')
copyFileSync('src/style.css', output + '/style.css')
copyFileSync('public/mark.svg', output + '/mark.svg')
writeFileSync(output + '/config.js', 'globalThis.SIGNALBRIDGE_CONFIG = Object.freeze(' + JSON.stringify(config) + ');\n')
console.log('TypeScript checked and static app built in ' + output + '/.')
