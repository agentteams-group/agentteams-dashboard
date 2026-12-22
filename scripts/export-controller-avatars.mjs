// Run from Dashboard root with the Controller avatar assets directory as argument.
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
import sharp from 'sharp';
import fs from 'node:fs/promises';
const dest = resolve(process.argv[2]);
const {outputFiles} = buildSync({
  stdin:{contents:"export {readAvatarCatalog,readAvatarPreset} from './src/lib/avatar-storage';export {assistantPoses} from './scripts/preset-poses'",resolveDir:process.cwd()},
  platform:'node',bundle:true,write:false,packages:'external',format:'cjs'
});
const api = {};
new Function('exports','module','require',outputFiles[0].text)(api,api,createRequire(import.meta.url));
(async()=>{
 await fs.mkdir(join(dest,'poses'),{recursive:true});
 const overlays = await api.exports.assistantPoses(await sharp({create:{width:96,height:96,channels:4,background:'#00000000'}}).png().toBuffer());
 await fs.writeFile(join(dest,'gestures.png'),overlays);
 for(const kind of ['human','agent']){
   const catalog = await api.exports.readAvatarCatalog(kind);
   await fs.writeFile(join(dest,kind+'.json'),JSON.stringify(catalog,null,2)+'\n');
   for(const {id} of [...catalog.presets,...(kind==='agent'?[{id:'agentteams'}]:[])]){
     const png = await api.exports.readAvatarPreset(id);
     await fs.writeFile(join(dest,id+'.png'),png);
     if(kind==='agent') await fs.writeFile(join(dest,'poses',id+'.png'),await api.exports.assistantPoses(png));
   }
 }
 for(const name of ['README.md','LICENSE-lobe-icons.txt'])await fs.copyFile(join('public/avatars',name),join(dest,name));
})().catch(e=>{console.error(e);process.exitCode=1});
