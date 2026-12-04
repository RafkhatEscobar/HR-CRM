import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 or newer is required.');
const require=createRequire(import.meta.url),pkg=require('../package.json');
for(const name of Object.keys({...pkg.dependencies,...pkg.devDependencies})){let resolved;try{resolved=require.resolve(name+'/package.json');}catch{resolved=require.resolve(name);}if(!resolved.startsWith(path.join(root,'node_modules')+path.sep))throw Error('Missing local dependency: '+name);}
const port=process.env.PORT||'1223',host=process.env.HOST||'127.0.0.1';
if(!/^\d+$/.test(port)||Number(port)<1||Number(port)>65535)throw Error('Invalid PORT');
const basePath=process.env.NEXT_PUBLIC_HR_BASE_PATH||'/voronkahr';
if(basePath!=='/voronkahr'&&basePath!=='/hhvoronka')throw Error('NEXT_PUBLIC_HR_BASE_PATH must be /voronkahr or /hhvoronka.');
const development = process.env.HR_DEV === '1' || !existsSync(path.join(root, '.next', 'BUILD_ID'));
if(development&&process.env.HR_REQUIRE_PRODUCTION==='1')throw Error('Production build missing. Run bash start-linux.sh build first.');
if(!development){
  const build = JSON.parse(readFileSync(path.join(root,'.next','required-server-files.json'),'utf8'));
  if(build.config?.basePath!==basePath)throw Error(`Build basePath is ${build.config?.basePath||'(empty)'}, expected ${basePath}. Rebuild for this deployment.`);
}
const mode = development ? ['dev', '--webpack'] : ['start'];
console.log('Воронка HR: http://'+host+':'+port+basePath);
console.log(development ? 'Development mode. Changes reload automatically.' : 'Ready-to-run build. Keep this window open.');
const env={...process.env,NEXT_PUBLIC_HR_BASE_PATH:basePath,NEXT_TELEMETRY_DISABLED:'1'};
if (development && process.platform === 'win32') {
  env.NEXT_TEST_WASM = '1';
  env.NEXT_TEST_WASM_DIR = path.join(root, 'node_modules', '@next', 'swc-wasm-nodejs');
}
let child,stopping=false;
process.on('SIGINT',()=>{stopping=true;child?.kill('SIGINT');});
process.on('SIGTERM',()=>{stopping=true;child?.kill('SIGTERM');});
async function run(){return new Promise((resolve,reject)=>{let output='';child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),...mode,'-p',port,'-H',host],{cwd:root,env,stdio:['inherit','pipe','pipe']});child.stdout.on('data',data=>{process.stdout.write(data);output=(output+data).slice(-32000);});child.stderr.on('data',data=>{process.stderr.write(data);output=(output+data).slice(-32000);});child.on('error',reject);child.on('exit',(code,signal)=>resolve({code,signal,output}));});}
let result=await run();
if(!stopping&&result.code!==0&&result.output.includes('SecurityFatalError')&&result.output.includes('Retry the same command')){console.error('Next.js reported its existing dependency security advisory. Retrying once; dependencies are unchanged.');result=await run();}
process.exitCode=stopping?0:result.code??1;
